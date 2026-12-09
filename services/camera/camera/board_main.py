"""โปรแกรมกล้องหน้าห้องบนบอร์ด Radxa ROCK 5B+: ดึงภาพจากกล้อง CCTV (RTSP) วิเคราะห์หน้าบน NPU
แล้วส่งผลให้ API รันเป็น service ด้วย classping-camera.service (ดู board/install.sh)

คาบที่ห้องตั้งโซนไว้ กล้องหมุนเช็คชื่อทีละโซน (Patrol) ไม่มีโซนส่งภาพมุมเดียวแบบเดิม (แผน 10)
"""

import ipaddress
import logging
import os
import signal
import sys
import threading
import time
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Protocol
from urllib.parse import urlsplit

from camera.api import BadToken, Session
from camera.board.analyze import AnalyzerSettings, FaceAnalyzer
from camera.board.onvif import PtzError
from camera.board.onvif import from_rtsp_url as ptz_from_rtsp
from camera.board.patrol import Patrol, PatrolSettings, Ptz
from camera.board.rknn_runner import RknnRunner
from camera.board.setup import SetupRunner
from camera.board_api import BoardApi
from camera.loop import RETRY_SECONDS, CameraLoop
from camera.rtsp import AnalyzingCamera, RtspCamera, mask_url
from camera.stream import Streamer

log = logging.getLogger("camera")

# ค่าตั้งผิด/token ผิด (EX_CONFIG) systemd ไม่เริ่มใหม่ให้ (RestartPreventExitStatus=78)
# เริ่มใหม่ก็พังซ้ำ แถมโหลดโมเดล NPU ใหม่ทุก 5 วิ
EXIT_CONFIG = 78

# ตอนปิด แต่ละขั้นรอได้ไม่เกินเท่านี้ ค้างก็ข้ามไป (systemd ให้เวลาทั้งหมด 20 วิ ดู TimeoutStopSec)
STREAMER_STOP_SECONDS = 10
CAMERA_CLOSE_SECONDS = 3
RUNNER_CLOSE_SECONDS = 3
# สั่งกล้องกลับ preset พัก ทำพร้อมกับขั้นอื่น รวมแล้วไม่เกิน 10 + 3 + 3 = 16 วิ
PATROL_CLOSE_SECONDS = 3


class StopSignal:
    """ตัวรับ SIGTERM: จำไว้ว่าถูกสั่งปิด แล้วโยน SystemExit(0) ให้หลุดจากที่ทำอยู่

    rknnlite ครอบ inference ด้วย except: เปล่า SystemExit ที่โยนตอน NPU ทำงานจึงถูกกลืนหาย
    ลูปหลักต้องดูธง requested เองด้วย ไม่งั้นโปรแกรมทำงานต่อจน systemd ฆ่าทิ้ง
    ระหว่างปิด (closing) ไม่โยนซ้ำ ไม่ให้การปิดกล้อง/NPU ขาดกลางทาง
    """

    def __init__(self) -> None:
        self.requested = False
        self.closing = False

    def __call__(self, *_) -> None:
        self.requested = True
        if not self.closing:
            raise SystemExit(0)


def bounded(log: logging.Logger, name: str, fn, seconds: float) -> None:
    """เรียก fn ใน thread แยก รอไม่เกิน seconds ค้างก็ปล่อยไว้ (daemon ไม่กันโปรแกรมออก)"""

    def run() -> None:
        try:
            fn()
        except Exception:  # ปิดไม่สำเร็จก็ต้องปิดตัวอื่นต่อ
            log.exception("%s ไม่สำเร็จ", name)

    thread = threading.Thread(target=run, name=name, daemon=True)
    thread.start()
    thread.join(seconds)
    if thread.is_alive():
        log.warning("%s ไม่เสร็จใน %g วิ ข้ามไป", name, seconds)


class Analyzer(Protocol):
    min_face_px: int

    def set_min_face_px(self, px: int) -> None: ...


def patrol_settings(has_liveness: bool, analyzer: AnalyzerSettings) -> PatrolSettings:
    """ค่าการหมุนจาก env · ติดป้าย smallFace เฉพาะเมื่อเปิดโมเดล liveness (ปิดอยู่ = ไม่นับหน้าเล็ก)"""
    settings = PatrolSettings.from_env(
        liveness_min_px=analyzer.liveness_min_face_px if has_liveness else None
    )
    return replace(settings, close_timeout_s=PATROL_CLOSE_SECONDS)


def _patrol_key(session: Session | None) -> tuple | None:
    """สิ่งที่ถ้าเปลี่ยนต้องเริ่มหมุนใหม่ None = ไม่หมุน (ไม่มีคาบ/ไม่มีโซน/ไม่เช็คชื่อ)"""
    if session is None or not session.checkin or not session.zones:
        return None
    return (
        session.id,
        session.zones,
        session.checkin_until,
        session.door_until,
        session.rest_preset,
    )


class BoardLoop(CameraLoop):
    """CameraLoop ของบอร์ด: คาบที่มีโซนให้ Patrol หมุนกล้องและส่งภาพแทนการส่งมุมเดียว

    ถามคาบ เปิด/ปิดกล้อง และวิดีโอใช้ของ CameraLoop เหมือนเดิม
    คาบจบ/เปลี่ยนคาบ/โซนหรือเวลาเลิกหมุนเปลี่ยน -> กลับ preset พัก แล้วเริ่ม Patrol ใหม่ (ถ้ายังมีโซน)
    """

    def __init__(
        self,
        api,
        camera,
        now: Callable[[], datetime],
        streamer=None,
        *,
        analyzer: Analyzer,
        settings: PatrolSettings,
        ptz_factory: Callable[[], Ptz],
        source=None,
        stop: Callable[[], bool] = lambda: False,
    ):
        super().__init__(api, camera, now, streamer)
        self.analyzer = analyzer
        self.settings = settings
        self.ptz_factory = ptz_factory
        # เกณฑ์เดิม (DETECT_MIN_FACE_PX) ใช้ตอนไม่หมุน CameraLoop ไม่กรองหน้าเล็กเอง
        self.record_min_px = analyzer.min_face_px
        self.patrol: Patrol | None = None
        self._key: tuple | None = None
        self._ptz: Ptz | None = None
        self._patrol_sent = 0
        # คำสั่งตั้งโซนจากหน้าแอดมิน ถามในวงเดียวกันนี้ (source = RtspCamera ไว้ถ่ายภาพนิ่ง)
        self.setup: SetupRunner | None = None
        if source is not None:
            self.setup = SetupRunner(
                api,
                self._get_ptz,
                source,
                now,
                in_session=lambda: self.session is not None,
                patrol=lambda: self.patrol,
                stop=stop,
                settle_timeout_s=settings.settle_timeout_s,
                settle_extra_s=settings.settle_extra_s,
            )

    def tick(self) -> float:
        wait = super().tick()
        if self.setup is None:
            return wait
        # ไม่มีคาบ วงหลักรอถามคาบ 30 วิ แต่โหมดตั้งค่าต้องถามคำสั่งทุก 2 วิ
        return min(wait, self.setup.tick())

    def _get_ptz(self) -> Ptz:
        if self._ptz is None:
            self._ptz = self.ptz_factory()
        return self._ptz

    def _switch(self, session: Session | None):
        key = _patrol_key(session)
        if key != self._key:
            self.close_patrol()
        super()._switch(session)
        if key != self._key:
            self._key = key
            if session is not None and key is not None:
                self._start_patrol(session)

    def _start_patrol(self, session: Session) -> None:
        try:
            patrol = Patrol(
                self._get_ptz(), self.camera, self.api, self.now, self.settings, session
            )
        except Exception as error:  # noqa: BLE001 กล้องหมุนใช้ไม่ได้ก็ยังเช็คชื่อมุมเดียวได้
            # ข้อความ PtzError ไม่มีรหัสผ่าน error อื่นอาจมี URL จึง log แค่ชนิด
            why = str(error) if isinstance(error, PtzError) else type(error).__name__
            log.warning("ใช้กล้องหมุนไม่ได้ (%s) เช็คชื่อมุมเดียวแบบเดิม", why)
            return
        self.patrol = patrol
        self._patrol_sent = 0
        self.analyzer.set_min_face_px(self.settings.detect_min_px)
        log.info(
            "หมุนเช็คชื่อ %d โซน ถึง %s แล้วพักที่ preset %s",
            len(session.zones),
            session.checkin_until.astimezone() if session.checkin_until else "จบคาบ",
            patrol.rest_preset,
        )

    def close_patrol(self) -> None:
        """เลิกหมุนแล้วกลับ preset พัก (รอไม่เกิน close_timeout_s) ไม่ raise"""
        patrol = self.patrol
        if patrol is not None:
            try:
                patrol.close()
            except Exception:
                log.exception("กลับ preset พักไม่สำเร็จ")
        # ถูกตัดกลาง close (SIGTERM) ยังไม่ล้าง ตอนปิดโปรแกรมจะสั่งกลับพักอีกรอบ
        self.patrol = None
        self.analyzer.set_min_face_px(self.record_min_px)

    def _send_frame(self, interval: float) -> float:
        patrol = self.patrol
        if patrol is None:
            return super()._send_frame(interval)
        wait = patrol.step()
        self.sent += patrol.sent - self._patrol_sent
        self._patrol_sent = patrol.sent
        if patrol.ended:
            # API ตอบว่าคาบจบแล้ว เหมือน no_session ของ CameraLoop
            self._switch(None)
            self.next_poll = None
            return 0
        return wait


def is_loopback(host: str | None) -> bool:
    if not host:
        return False
    if host.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    log = logging.getLogger("camera")
    # ไม่ต้อง log ทุกภาพที่ส่ง
    logging.getLogger("httpx").setLevel(logging.WARNING)
    # Ctrl+C และ systemctl stop ปิดกล้องกับ NPU ก่อนออกเสมอ
    signal.signal(signal.SIGINT, signal.default_int_handler)
    stop = StopSignal()
    signal.signal(signal.SIGTERM, stop)

    token = os.environ.get("CAMERA_TOKEN", "").strip()
    if not token:
        log.error("ยังไม่ได้ตั้ง CAMERA_TOKEN ใน board.env (สร้างด้วย npm run db:seed:camera)")
        return EXIT_CONFIG
    rtsp_url = os.environ.get("RTSP_URL", "").strip()
    if not rtsp_url:
        log.error("ยังไม่ได้ตั้ง RTSP_URL ใน board.env (ที่อยู่สตรีมของกล้อง CCTV)")
        return EXIT_CONFIG
    api_url = os.environ.get("API_URL", "").strip() or "http://127.0.0.1:3001"
    # token กับภาพหน้าห้ามวิ่งบน http ธรรมดาข้ามเครือข่าย
    parts = urlsplit(api_url)
    if parts.scheme == "http" and not is_loopback(parts.hostname):
        if os.environ.get("ALLOW_PLAIN_HTTP", "").strip() != "1":
            log.error(
                "API_URL เป็น http:// ที่ไม่ใช่เครื่องตัวเอง ใช้ https:// (เฉพาะตอนพัฒนาตั้ง ALLOW_PLAIN_HTTP=1)"
            )
            return EXIT_CONFIG
        log.warning("ALLOW_PLAIN_HTTP=1: ส่ง token และภาพหน้าผ่าน http ไม่เข้ารหัส ใช้เฉพาะตอนพัฒนา")
    model_dir = Path(
        os.environ.get("MODEL_DIR", "").strip() or "~/workspace/classping-models"
    ).expanduser()
    max_width = int(os.environ.get("FRAME_MAX_WIDTH", "").strip() or 1280)

    try:
        runner = RknnRunner(model_dir)
    except Exception as error:  # noqa: BLE001 ไม่มีโมเดล/NPU ใช้ไม่ได้ ให้ systemd เริ่มใหม่
        if stop.requested:
            # ถูกสั่งปิดระหว่างโหลด rknnlite กลืน SystemExit แล้วรายงานว่าโหลดไม่สำเร็จ
            return 0
        log.error("โหลดโมเดลจาก %s ไม่สำเร็จ: %s", model_dir, error)
        return 1
    # ไม่ log รหัสผ่านของกล้อง กับ token
    log.info(
        "โมเดลจาก %s · liveness %s · กล้อง %s",
        model_dir,
        "เปิด" if runner.has_liveness else "ปิด (ไม่มี live_fp16.rknn)",
        mask_url(rtsp_url),
    )

    source = RtspCamera(rtsp_url)
    analyzer_settings = AnalyzerSettings.from_env()
    analyzer = FaceAnalyzer(runner, analyzer_settings)
    camera = AnalyzingCamera(source, analyzer, lambda: datetime.now(UTC))
    # กล้อง CCTV ไม่ใช่เว็บแคม ภาพไม่กลับซ้ายขวา วิดีโอใช้ภาพดิบชุดเดียวกับที่วิเคราะห์
    # สร้างไว้เสมอ แต่เริ่มส่งเฉพาะคาบที่ API ให้ stream (ห้องที่มีกล้องภาพรวม กล้องนี้ไม่ได้ stream)
    streamer = Streamer(source=source.latest_raw, max_width=max_width, mirror=False)
    loop = BoardLoop(
        BoardApi(api_url, token),
        camera,
        lambda: datetime.now(UTC),
        streamer,
        analyzer=analyzer,
        settings=patrol_settings(runner.has_liveness, analyzer_settings),
        # ONVIF ใช้ user/pass จาก RTSP_URL สร้างเมื่อมีคาบที่มีโซนเท่านั้น
        ptz_factory=lambda: ptz_from_rtsp(rtsp_url),
        # ภาพนิ่งตอนตั้งโซน นอกคาบเปิด RTSP เฉพาะตอนถ่าย ตอนปิดโปรแกรม camera.close() ปิดให้
        source=source,
        stop=lambda: stop.requested,
    )

    log.info("รอคาบจาก %s", api_url)
    try:
        while not stop.requested:
            try:
                wait = loop.tick()
            except BadToken:
                raise
            except Exception:
                if stop.requested:
                    # SystemExit ถูกกลืนกลาง inference แล้วพังต่อ ไม่ใช่ error จริง
                    break
                # error ที่ไม่ได้คาดไว้ ไม่ให้โปรแกรมตายกลางคาบ
                log.exception("เกิดข้อผิดพลาด ลองใหม่ใน %d วิ", RETRY_SECONDS)
                wait = RETRY_SECONDS
            if stop.requested:
                break
            time.sleep(wait)
        return 0
    except BadToken as error:
        if stop.requested:
            return 0
        log.error("%s", error)
        return EXIT_CONFIG
    except KeyboardInterrupt:
        return 0
    except SystemExit:
        if stop.requested:
            return 0
        raise
    finally:
        stop.closing = True
        if loop.session is not None:
            log.info("ปิดโปรแกรม ส่งไป %d ภาพ", loop.sent)
        # กล้องหมุนกลับ preset พักเสมอ (เริ่มใหม่แล้วไม่ค้างมุมซูม) ทำขนานกับขั้นอื่น
        began = time.monotonic()
        resting = threading.Thread(target=loop.close_patrol, name="กลับ preset พัก", daemon=True)
        resting.start()
        # ทุกขั้นมีเวลาจำกัด กล้องหรือ ffmpeg ค้างก็ยังออกได้ ไม่ต้องรอ systemd ฆ่า
        bounded(log, "หยุดวิดีโอ", streamer.stop, STREAMER_STOP_SECONDS)
        bounded(log, "ปิดกล้อง", camera.close, CAMERA_CLOSE_SECONDS)
        bounded(log, "คืน NPU", runner.close, RUNNER_CLOSE_SECONDS)
        resting.join(max(PATROL_CLOSE_SECONDS - (time.monotonic() - began), 0) + 0.1)


if __name__ == "__main__":
    sys.exit(main())
