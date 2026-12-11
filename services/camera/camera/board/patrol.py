"""หมุนกล้อง PTZ เช็คชื่อทีละโซน: มุมกว้าง -> ซูมเฉพาะกรอบที่ยังมีหน้าไม่มั่นใจ -> โซนถัดไป

ก่อนเวลาสาย (door_until) อยู่ที่ preset พัก (ประตู) วิเคราะห์ต่อเนื่อง แล้วค่อยหมุน
หลังเกณฑ์ขาด (checkin_until) ไปพักที่ preset พัก วิเคราะห์ราว 1 ภาพ/วิ และไปดูโซนที่ API ขอ (visit)
step() ทำทีละขั้นแล้วคืนวินาทีที่ควรรอ ไม่ sleep เอง (ยกเว้นตอนรอกล้องนิ่งใน ptz.wait_settled)
"""

import logging
import os
import threading
import uuid
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Protocol

from camera.api import ApiDown, Session
from camera.board.analyze import face_size
from camera.board.onvif import PtzError
from camera.board.zones import (
    FaceResult,
    Zone,
    faces_in_rect,
    is_uncertain,
    mark_flags,
)
from camera.board_api import FrameResults, Posted
from camera.loop import RETRY_SECONDS

log = logging.getLogger("camera")

# ยังไม่มีภาพใหม่ / รอผลรายหน้า / API ยุ่ง ถามใหม่หลังจากนี้
FRAME_POLL_S = 0.05
RESULT_POLL_S = 0.25
BUSY_S = 0.5


class Ptz(Protocol):
    def goto(self, token: str) -> None: ...
    def wait_settled(self, timeout_s: float, extra_s: float) -> bool: ...


class Camera(Protocol):
    def read(self) -> dict | None: ...
    def skip(self) -> None: ...


class Api(Protocol):
    def post(self, result: dict) -> Posted: ...
    def results(self, frame_id: str) -> FrameResults: ...


@dataclass(frozen=True)
class PatrolSettings:
    # รอเพิ่มหลังตำแหน่งนิ่ง (Task 0: ตำแหน่งนิ่ง ~1.45 วิ ภาพนิ่ง ~1.9 วิ)
    settle_extra_s: float = 0.5
    settle_timeout_s: float = 5.0
    dwell_min_frames: int = 3
    dwell_max_s: float = 8.0
    result_wait_s: float = 3.0
    decide_only_max_px: int = 60
    unknown_repeat_max: int = 3
    rest_interval_s: float = 1.0
    # เกณฑ์หน้าเล็กเกินตรวจ liveness ของตัววิเคราะห์ None = ปิด liveness (ไม่ติดป้าย smallFace)
    liveness_min_px: int | None = None
    close_timeout_s: float = 3.0
    # หน้าเล็กกว่านี้ไม่บันทึก (เกณฑ์เดิมของตัววิเคราะห์ DETECT_MIN_FACE_PX)
    record_min_px: int = 40
    # ตอนหมุน ตัววิเคราะห์ตรวจหน้าเล็กลงถึงเท่านี้ หน้าไกลในกรอบซูมจะได้ใช้ตัดสินซูม (Task 7 ตั้งให้)
    detect_min_px: int = 24

    @classmethod
    def from_env(cls, liveness_min_px: int | None = None) -> "PatrolSettings":
        def read(name: str, default, cast):
            return cast(os.environ.get(name, "").strip() or default)

        return cls(
            settle_extra_s=read("SETTLE_EXTRA_S", cls.settle_extra_s, float),
            settle_timeout_s=read("PATROL_SETTLE_TIMEOUT_S", cls.settle_timeout_s, float),
            dwell_min_frames=read("PATROL_DWELL_MIN_FRAMES", cls.dwell_min_frames, int),
            dwell_max_s=read("DWELL_MAX_S", cls.dwell_max_s, float),
            result_wait_s=read("PATROL_RESULT_WAIT_S", cls.result_wait_s, float),
            decide_only_max_px=read("DECIDE_ONLY_MAX_PX", cls.decide_only_max_px, int),
            unknown_repeat_max=read("PATROL_UNKNOWN_REPEAT_MAX", cls.unknown_repeat_max, int),
            liveness_min_px=liveness_min_px,
            record_min_px=read("DETECT_MIN_FACE_PX", cls.record_min_px, int),
            detect_min_px=read("PATROL_DETECT_MIN_PX", cls.detect_min_px, int),
        )


@dataclass
class _Stop:
    """จุดหนึ่งที่กล้องไปหยุด kind: wide (มุมกว้างโซน) zoom visit rest"""

    kind: str
    preset: str | None
    # โซนของภาพนี้ เฉพาะมุมกว้างตอนหมุน (ใช้ติด decideOnly และตัดสินซูม)
    # มุมพัก/มุมเยี่ยมไม่มีโซน: คนสาย/คนกลับเข้าห้องหน้าเล็กต้องบันทึกได้ตามปกติ
    zone: Zone | None = None
    settled_at: datetime | None = None
    frames: int = 0
    last: Posted | None = None
    wait_until: datetime | None = None


@dataclass
class _Repeat:
    """กรอบซูมที่ไม่มั่นใจเพราะ unknown อย่างเดียว ติดกันกี่รอบ ด้วยจำนวนหน้าเท่าไร"""

    cycles: int
    faces: int


@dataclass
class _Visits:
    queue: deque = field(default_factory=deque)

    def add(self, presets: list[str], known: set[str]) -> None:
        for preset in presets:
            if preset not in known:
                log.warning("API ขอให้ไปดู preset %s ที่ไม่มีในโซน ข้าม", preset)
            elif preset not in self.queue:
                self.queue.append(preset)


class Patrol:
    def __init__(
        self,
        ptz: Ptz,
        camera: Camera,
        api: Api,
        clock: Callable[[], datetime],
        settings: PatrolSettings,
        session: Session,
    ):
        if not session.zones:
            raise ValueError("ไม่มีโซน ใช้การส่งภาพมุมเดียวแบบเดิมแทนการหมุน")
        self.ptz = ptz
        self.camera = camera
        self.api = api
        self.clock = clock
        self.settings = settings
        self.zones = session.zones
        # ยังไม่ได้ตั้ง preset พัก ใช้มุมกว้างของโซนแรก กล้องต้องกลับที่พักได้เสมอ
        self.rest_preset = session.rest_preset or session.zones[0].wide_preset
        self.checkin_until = session.checkin_until
        self.door_until = session.door_until
        # ช่วงเฝ้าประตู: ใช้กลไกช่วงพัก (phase door/visit) แต่ไม่เว้นระยะระหว่างภาพ
        self._door = self.door_until is not None and clock() < self.door_until
        self.phase = "door" if self._door else "patrol"
        # API ตอบว่าคาบจบแล้ว (409) ให้คนเรียกเลิกใช้ตัวนี้
        self.ended = False
        self.sent = 0
        self._wide = {z.wide_preset: z for z in self.zones}
        self._known = set(self._wide) | {p.preset for z in self.zones for p in z.zooms}
        self._next_zone = 0
        self._plan: deque[_Stop] = deque()
        self._stop: _Stop | None = None
        self._at: str | None = None  # preset ที่กล้องอยู่ (None = ไม่รู้ / กำลังหมุน)
        self._repeats: dict[str, _Repeat] = {}
        self._visits = _Visits()

    # ---- ขั้นหลัก ----

    def step(self) -> float:
        if self.ended:
            return RETRY_SECONDS
        now = self.clock()
        if self._door and now >= self.door_until:
            log.info("เลยเวลาสาย เลิกเฝ้าประตู เริ่มหมุนเช็คชื่อ")
            self._door = False
            self.phase = "patrol"
            self._plan.clear()
            self._stop = None
            self._visits.queue.clear()
        if self.phase == "patrol" and self.checkin_until is not None and now >= self.checkin_until:
            log.info("เลยเกณฑ์ขาดแล้ว เลิกหมุน ไปพักที่ preset %s", self.rest_preset)
            self.phase = "rest"
            self._plan.clear()
            self._stop = None
        try:
            if self.phase == "patrol":
                return self._patrol_step()
            return self._rest_step()
        except ApiDown as error:
            log.warning("%s ลองใหม่ใน %d วิ", error, RETRY_SECONDS)
            return RETRY_SECONDS

    def close(self) -> None:
        """กลับ preset พัก (จบคาบ/ปิดโปรแกรม) รอไม่เกิน close_timeout_s และไม่ raise"""
        preset = self.rest_preset

        def run() -> None:
            try:
                self.ptz.goto(preset)
            except PtzError as error:
                log.warning("กลับ preset พัก %s ไม่ได้: %s", preset, error)
            except Exception as error:  # noqa: BLE001 ปิดโปรแกรมต้องไปต่อได้เสมอ
                log.warning("กลับ preset พัก %s ไม่ได้ (%s)", preset, type(error).__name__)

        thread = threading.Thread(target=run, name="กลับ preset พัก", daemon=True)
        thread.start()
        thread.join(self.settings.close_timeout_s)
        if thread.is_alive():
            log.warning("กล้องไม่ตอบตอนกลับ preset พัก ข้ามไป")

    def camera_moved(self) -> None:
        """หน้าตั้งค่าสั่งกล้องไปที่อื่น: มุมที่จำไว้ใช้ไม่ได้ จุดที่ค้างอยู่ต้องสั่งกล้องไปใหม่"""
        self._at = None
        stop = self._stop
        if stop is not None:
            self._stop = _Stop(stop.kind, stop.preset, stop.zone)

    # ---- ช่วงหมุนวน ----

    def _patrol_step(self) -> float:
        if self._stop is None:
            self._stop = self._plan.popleft() if self._plan else self._next_wide()
        return self._run_stop(self._stop)

    def _next_wide(self) -> _Stop:
        zone = self.zones[self._next_zone % len(self.zones)]
        self._next_zone += 1
        return _Stop("wide", zone.wide_preset, zone)

    def _run_stop(self, stop: _Stop) -> float:
        """ไป preset -> รอนิ่ง -> วิเคราะห์ >= dwell_min_frames หรือครบ dwell_max_s -> (wide) รอผล"""
        if stop.settled_at is None:
            if not self._move(stop.preset):
                return self._analyse_here()
            stop.settled_at = self.clock()

        if stop.wait_until is None:
            elapsed = (self.clock() - stop.settled_at).total_seconds()
            if stop.frames < self.settings.dwell_min_frames and elapsed < self.settings.dwell_max_s:
                posted = self._analyse(stop.preset, stop.zone, far=stop.kind == "wide")
                if posted is None:
                    return FRAME_POLL_S
                if posted.status == "queued":
                    stop.frames += 1
                    stop.last = posted
                return BUSY_S if posted.status == "busy" else 0
            if stop.kind != "wide" or stop.last is None or not stop.zone.zooms:
                self._finish(stop, None)
                return 0
            stop.wait_until = self.clock() + timedelta(seconds=self.settings.result_wait_s)

        got = self.api.results(stop.last.frame_id)
        if got.results is not None:
            self._finish(stop, got.results)
            return 0
        if self.clock() >= stop.wait_until:
            log.info(
                "ไม่ได้ผลรายหน้าของ preset %s ใน %g วิ ไม่ซูม", stop.preset, self.settings.result_wait_s
            )
            self._finish(stop, None)
            return 0
        return RESULT_POLL_S

    def _finish(self, stop: _Stop, results: list[FaceResult] | None) -> None:
        self._stop = None
        if stop.kind == "wide" and results is not None and stop.last is not None:
            zooms = self._zooms_needed(stop.zone, stop.last, results)
            # depth-first: ซูมของโซนนี้ก่อนไปโซนถัดไป
            self._plan.extendleft(reversed([_Stop("zoom", p) for p in zooms]))

    def _zooms_needed(self, zone: Zone, posted: Posted, results: list[FaceResult]) -> list[str]:
        if len(results) != len(posted.faces):
            log.warning("ผลรายหน้า %d หน้า ไม่ตรงกับที่ส่ง %d หน้า ไม่ซูม", len(results), len(posted.faces))
            return []
        out = []
        for zoom in zone.zooms:
            inside = faces_in_rect(posted.faces, zoom.rect, posted.width, posted.height)
            unsure = [
                i
                for i in inside
                if is_uncertain(results[i], posted.faces[i].get("smallFace", False))
            ]
            if not unsure:
                self._repeats.pop(zoom.preset, None)
                continue
            if all(results[i].kind == "unknown" for i in unsure):
                # คนนอกรายชื่อ/อาจารย์นั่งที่เดิม ซูมไม่เกิน N รอบจนจำนวนหน้าในกรอบเปลี่ยน
                prev = self._repeats.get(zoom.preset)
                cycles = prev.cycles + 1 if prev and prev.faces == len(inside) else 1
                self._repeats[zoom.preset] = _Repeat(cycles, len(inside))
                if cycles > self.settings.unknown_repeat_max:
                    if cycles == self.settings.unknown_repeat_max + 1:
                        log.info("กรอบ %s มีแต่หน้าที่ไม่รู้จักซ้ำ เลิกซูมจนกว่าจะมีหน้าเปลี่ยน", zoom.name)
                    continue
            else:
                self._repeats.pop(zoom.preset, None)
            out.append(zoom.preset)
        return out

    # ---- หลังเกณฑ์ขาด ----

    def _rest_step(self) -> float:
        if self._stop is None:
            if self._visits.queue:
                preset = self._visits.queue.popleft()
                self.phase = "visit"
                self._stop = _Stop("visit", preset)
            else:
                self.phase = "door" if self._door else "rest"
                self._stop = _Stop("rest", self.rest_preset)
        stop = self._stop
        if stop.kind == "visit":
            return self._run_stop(stop)

        if stop.settled_at is None:
            if not self._move(stop.preset):
                return self._analyse_here()
            stop.settled_at = self.clock()
        started = self.clock()
        posted = self._analyse(stop.preset, stop.zone)
        if posted is None:
            return FRAME_POLL_S
        if self._visits.queue:
            self._stop = None  # ไปดูโซนที่ขอ แล้วกลับมาพักใหม่
        if self._door:
            return BUSY_S if posted.status == "busy" else 0
        spent = (self.clock() - started).total_seconds()
        return max(self.settings.rest_interval_s - spent, 0)

    # ---- สั่งกล้องและวิเคราะห์ ----

    def _move(self, preset: str | None) -> bool:
        """ไป preset แล้วรอนิ่ง False = สั่งไม่ได้ (กล้องยังอยู่ที่เดิม)"""
        if preset is None or preset == self._at:
            return True
        try:
            self.ptz.goto(preset)
        except PtzError as error:
            # ข้อความ PtzError ไม่มีรหัสผ่าน และไม่ log ที่อยู่กล้อง
            log.warning("สั่งกล้องไป preset %s ไม่ได้: %s วิเคราะห์มุมเดิมต่อ", preset, error)
            # กล้องอาจขยับไปบ้างแล้ว ไม่รู้มุม: ไม่ติด preset และไม่ติด decideOnly ของโซนเดิม
            self._at = None
            return False
        self._at = None
        # ระหว่างหมุนไม่อ่านภาพและไม่ส่งอะไรเลย
        if not self.ptz.wait_settled(self.settings.settle_timeout_s, self.settings.settle_extra_s):
            log.warning(
                "กล้องยังไม่นิ่งใน %g วิ (preset %s) วิเคราะห์ต่อ",
                self.settings.settle_timeout_s,
                preset,
            )
        self._at = preset
        self.camera.skip()
        return True

    def _analyse_here(self) -> float:
        """สั่งกล้องไม่ได้: เช็คชื่อมุมที่อยู่ต่อ แล้วลองสั่งใหม่ในขั้นถัดไป"""
        started = self.clock()
        self._analyse(self._at, None)
        spent = (self.clock() - started).total_seconds()
        return max(self.settings.rest_interval_s - spent, 0)

    def _keep_faces(self, result: dict, zone: Zone | None, far: bool) -> dict:
        """ตัดหน้าที่เล็กกว่า record_min_px ทิ้งก่อนส่ง (ผลรายหน้าจะได้ตรงกับหน้าที่ส่งจริง)

        far = มุมกว้างของโซนตอนหมุน: หน้าเล็กที่อยู่ในกรอบซูมเก็บไว้ (ติด decideOnly เสมอ)
        มุมอื่น (ซูม/พัก/เยี่ยม) ตัดเหมือนเกณฑ์เดิมของตัววิเคราะห์ การบันทึกจึงเหมือนเดิม
        """
        faces = result["faces"]
        small = [
            i for i, f in enumerate(faces) if face_size(f["bbox"]) < self.settings.record_min_px
        ]
        if not small:
            return result
        in_zoom: set[int] = set()
        if far and zone is not None:
            for zoom in zone.zooms:
                in_zoom.update(faces_in_rect(faces, zoom.rect, result["width"], result["height"]))
        drop = {i for i in small if i not in in_zoom}
        kept = [f for i, f in enumerate(faces) if i not in drop]
        return {**result, "faces": kept, "skippedSmall": result.get("skippedSmall", 0) + len(drop)}

    def _analyse(self, preset: str | None, zone: Zone | None, far: bool = False) -> Posted | None:
        result = self.camera.read()
        if result is None:
            return None
        flagged = mark_flags(
            self._keep_faces(result, zone, far),
            zone,
            self.settings.decide_only_max_px,
            self.settings.liveness_min_px,
        )
        # หน้าไกลที่เก็บไว้เพราะอยู่ในกรอบซูม ใช้ตัดสินซูมอย่างเดียว ห้ามบันทึก
        flagged["faces"] = [
            {**f, "decideOnly": True} if face_size(f["bbox"]) < self.settings.record_min_px else f
            for f in flagged["faces"]
        ]
        result = flagged
        result["frameId"] = str(uuid.uuid4())
        result["preset"] = preset
        posted = self.api.post(result)
        if posted.status == "queued":
            self.sent += 1
        elif posted.status == "no_session":
            self.ended = True
        # ช่วงหมุนวนเยี่ยมทุกโซนอยู่แล้ว ทำตาม visit เฉพาะหลังเกณฑ์ขาด
        if self.phase != "patrol" and posted.visit:
            self._visits.add(posted.visit, self._known)
        return posted
