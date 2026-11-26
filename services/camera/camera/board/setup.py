"""คำสั่งตั้งโซนจากหน้าแอดมิน: บอร์ดอยู่หลัง NAT จึงถามงานจาก API เอง (GET /camera/commands)

ถามทุก 2 วิตอนแอดมินเปิดโหมดตั้งค่า ไม่งั้นทุก 5 วิ · ทำในวงหลักของบอร์ด ไม่มี thread แยก
- presets: รายชื่อ preset ของกล้อง (ONVIF GetPresets)
- goto: ไป preset แล้วรอนิ่ง
- snapshot: ไป preset รอนิ่ง อ่านภาพหนึ่งภาพ แล้วส่ง JPEG (นอกคาบเปิด RTSP เฉพาะตอนนี้แล้วปิด)
ระหว่างช่วงหมุนเช็คชื่อทำเฉพาะคำสั่งที่บังคับ (force) · ไม่ log URL/รหัสผ่านของกล้อง
"""

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Protocol

import cv2

from camera.api import ApiDown, BadToken
from camera.board.onvif import PtzError

log = logging.getLogger("camera")

POLL_FAST_S = 2.0
POLL_SLOW_S = 5.0  # นอกโหมดตั้งค่า: หน้าเว็บเปิดโหมดแล้วบอร์ดรู้ภายใน 5 วิ (เดิม 30 วิ รอนานเกิน)
# API รับภาพนิ่งไม่เกิน 2 MB เผื่อไว้ให้ต่ำกว่านั้น
MAX_SNAPSHOT_BYTES = 1_900_000
FRAME_POLL_S = 0.05
JPEG_QUALITIES = (85, 70, 55)
# ขีดจำกัดของ API (setup-commands.ts) ส่งเกินแล้ว API ตอบ 400 คำสั่งจะถูกส่งซ้ำจนหมดเวลา
MAX_ERROR_CHARS = 200
MAX_TOKEN_CHARS = 64
MAX_NAME_CHARS = 128
MAX_PRESETS = 300
# ต่อรอบถามทำไม่เกินเท่านี้ ที่เหลือ API ส่งให้ใหม่ การเช็คชื่อ/การหมุนจะได้ไม่ค้างนาน
MAX_BATCH_COMMANDS = 3
BATCH_BUDGET_S = 15.0


@dataclass(frozen=True)
class Command:
    id: str
    type: str  # presets | goto | snapshot
    preset: str | None
    force: bool


@dataclass(frozen=True)
class CommandPoll:
    setup: bool
    commands: tuple[Command, ...]


class Api(Protocol):
    def commands(self) -> CommandPoll: ...
    def command_result(self, command_id: str, result: dict) -> None: ...
    def command_snapshot(self, command_id: str, jpeg: bytes) -> None: ...


class Ptz(Protocol):
    def presets(self) -> list: ...
    def goto(self, token: str) -> None: ...
    def wait_settled(self, timeout_s: float, extra_s: float) -> bool: ...


class Source(Protocol):
    def open(self) -> None: ...
    def read_frame(self) -> Any | None: ...
    def close(self) -> None: ...


class PatrolView(Protocol):
    phase: str

    def camera_moved(self) -> None: ...


class CommandFailed(Exception):
    """ข้อความส่งกลับให้แอดมินเห็น ต้องไม่มี URL/รหัสผ่าน"""


def encode_jpeg(frame, max_bytes: int = MAX_SNAPSHOT_BYTES) -> bytes:
    """JPEG ไม่เกิน max_bytes: ลดคุณภาพก่อน แล้วค่อยย่อภาพลงครึ่งหนึ่ง"""
    image = frame
    while True:
        for quality in JPEG_QUALITIES:
            ok, buf = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
            if not ok:
                raise CommandFailed("แปลงภาพเป็น JPEG ไม่ได้")
            if len(buf) <= max_bytes:
                return buf.tobytes()
        h, w = image.shape[:2]
        if w < 64 or h < 64:
            raise CommandFailed("ภาพใหญ่เกินส่ง")
        image = cv2.resize(image, (w // 2, h // 2), interpolation=cv2.INTER_AREA)


def _why(error: Exception) -> str:
    # PtzError ไม่มีรหัสผ่าน (onvif.py) error อื่นอาจมี URL จึงบอกแค่ชนิด
    if isinstance(error, (PtzError, CommandFailed)):
        return str(error)
    return type(error).__name__


def _fit_presets(presets) -> list[dict]:
    """ให้ผ่านขีดจำกัดของ API: token ว่างหรือยาวเกินใช้อ้างถึงไม่ได้ จึงข้าม ชื่อตัดให้สั้นลง"""
    out = []
    for p in presets:
        token = str(p.token)
        if not token or len(token) > MAX_TOKEN_CHARS:
            log.warning("ข้าม preset ที่ token ว่างหรือยาวเกิน %d ตัว", MAX_TOKEN_CHARS)
            continue
        out.append({"token": token, "name": str(p.name)[:MAX_NAME_CHARS]})
    return out[:MAX_PRESETS]


class SetupRunner:
    def __init__(
        self,
        api: Api,
        ptz: Callable[[], Ptz],
        source: Source,
        clock: Callable[[], datetime],
        *,
        in_session: Callable[[], bool],
        patrol: Callable[[], PatrolView | None],
        stop: Callable[[], bool] = lambda: False,
        settle_timeout_s: float = 5.0,
        settle_extra_s: float = 0.5,
        frame_timeout_s: float = 8.0,
        sleep: Callable[[float], None] = time.sleep,
    ):
        self.api = api
        self.ptz = ptz
        self.source = source
        self.clock = clock
        self.in_session = in_session
        self.patrol = patrol
        self.stop = stop
        self.settle_timeout_s = settle_timeout_s
        self.settle_extra_s = settle_extra_s
        self.frame_timeout_s = frame_timeout_s
        self.sleep = sleep
        self.next_poll: datetime | None = None
        self._last_error: str | None = None

    def tick(self) -> float:
        """ถึงรอบก็ถามคำสั่งแล้วทำ คืนวินาทีจนถึงรอบถัดไป"""
        now = self.clock()
        if self.next_poll is not None and now < self.next_poll:
            return (self.next_poll - now).total_seconds()
        try:
            poll = self.api.commands()
        except BadToken:
            raise
        except Exception as error:  # noqa: BLE001 ถามคำสั่งไม่ได้ห้ามกระทบการเช็คชื่อ
            # API เก่าไม่มีช่องทางนี้ หรือเน็ตหลุด: log ครั้งเดียวจนกว่าจะหาย
            message = f"{type(error).__name__}: {error}"
            if message != self._last_error:
                log.warning(
                    "ถามคำสั่งตั้งโซนไม่ได้ (%s) ลองใหม่ทุก %g วิ", type(error).__name__, POLL_SLOW_S
                )
            self._last_error = message
            self.next_poll = now + timedelta(seconds=POLL_SLOW_S)
            return POLL_SLOW_S
        self._last_error = None
        started = self.clock()
        for done, command in enumerate(poll.commands):
            spent = (self.clock() - started).total_seconds()
            if self.stop() or done >= MAX_BATCH_COMMANDS or spent >= BATCH_BUDGET_S:
                break  # ไม่ตอบ API จะส่งให้ใหม่เองหลัง 60 วิ
            self._run(command)
        wait = POLL_FAST_S if poll.setup else POLL_SLOW_S
        self.next_poll = self.clock() + timedelta(seconds=wait)
        return wait

    def _run(self, command: Command) -> None:
        log.info("คำสั่งตั้งโซน %s %s", command.type, command.preset or "")
        jpeg: bytes | None = None
        try:
            if command.type == "presets":
                presets = self.ptz().presets()
                result = {
                    "ok": True,
                    "presets": _fit_presets(presets),
                }
            elif command.type in ("goto", "snapshot") and command.preset:
                patrol = self.patrol()
                if patrol is not None and patrol.phase == "patrol" and not command.force:
                    result = {"ok": False, "error": "PATROL_ACTIVE"}
                else:
                    self._move(command.preset, patrol)
                    if command.type == "snapshot":
                        jpeg = encode_jpeg(self._grab())
                    result = {"ok": True}
            else:
                result = {"ok": False, "error": f"ไม่รู้จักคำสั่ง {command.type}"}
        except (PtzError, CommandFailed) as error:
            result = {"ok": False, "error": _why(error)}
        except Exception as error:  # noqa: BLE001 คำสั่งพังห้ามทำให้วงหลักตาย
            result = {"ok": False, "error": f"ใช้กล้องหมุนไม่ได้ ({_why(error)})"}
        if not result["ok"]:
            result["error"] = str(result["error"])[:MAX_ERROR_CHARS]
            log.warning("คำสั่งตั้งโซน %s ไม่สำเร็จ: %s", command.type, result["error"])
        try:
            if jpeg is not None:
                self.api.command_snapshot(command.id, jpeg)
            else:
                self.api.command_result(command.id, result)
        except ApiDown as error:
            log.warning("ส่งผลคำสั่งตั้งโซนไม่ได้ (%s) API จะส่งคำสั่งให้ใหม่", type(error).__name__)

    def _move(self, preset: str, patrol: PatrolView | None) -> None:
        try:
            ptz = self.ptz()
        except PtzError:
            raise
        except Exception as error:  # noqa: BLE001 สร้าง ONVIF ไม่ได้ (URL ผิด ฯลฯ)
            raise CommandFailed(f"ใช้กล้องหมุนไม่ได้ ({_why(error)})") from None
        if patrol is not None:
            # สั่งก่อน goto: ถ้า goto พังกลางทาง กล้องอาจขยับไปแล้ว Patrol ต้องไปจุดของตัวเองใหม่
            patrol.camera_moved()
        ptz.goto(preset)
        if not ptz.wait_settled(self.settle_timeout_s, self.settle_extra_s):
            log.warning("กล้องยังไม่นิ่งใน %g วิ (preset %s)", self.settle_timeout_s, preset)

    def _grab(self):
        """ภาพหนึ่งภาพหลังกล้องนิ่ง ในคาบใช้กล้องที่เปิดอยู่ นอกคาบเปิดแล้วปิดทันที"""
        opened = not self.in_session()
        try:
            if opened:
                self.source.open()
            else:
                self.source.read_frame()  # ทิ้งภาพที่ค้างจากตอนกล้องยังหมุน
            deadline = self.clock() + timedelta(seconds=self.frame_timeout_s)
            while self.clock() < deadline and not self.stop():
                frame = self.source.read_frame()
                if frame is not None:
                    return frame
                self.sleep(FRAME_POLL_S)
            raise CommandFailed(f"ไม่ได้ภาพจากกล้องใน {self.frame_timeout_s:g} วิ")
        finally:
            # กำลังปิดโปรแกรม: ไม่รอปิดที่นี่ (close รอ thread ได้ถึง 10 วิ)
            # main ปิดกล้องตัวเดียวกันให้แบบจำกัดเวลา (camera.close)
            if opened and not self.stop():
                self.source.close()
