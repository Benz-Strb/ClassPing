import logging
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import ClassVar

import pytest

from camera import board_main
from camera.api import BadToken, Session, Stream
from camera.board.analyze import AnalyzerSettings
from camera.board.onvif import PtzError
from camera.board.patrol import PatrolSettings
from camera.board.zones import FaceResult, Rect, Zone, ZoomPreset
from camera.board_api import FrameResults, Posted

PASSWORD = "p@ss:word/1"
RTSP = f"rtsp://admin:{PASSWORD}@192.168.1.64:554/Streaming/Channels/101"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in (
        "CAMERA_TOKEN",
        "RTSP_URL",
        "API_URL",
        "MODEL_DIR",
        "ALLOW_PLAIN_HTTP",
        "SETTLE_EXTRA_S",
        "DWELL_MAX_S",
        "DECIDE_ONLY_MAX_PX",
        "PATROL_DETECT_MIN_PX",
        "DETECT_MIN_FACE_PX",
        "LIVENESS_MIN_FACE_PX",
    ):
        monkeypatch.delenv(name, raising=False)


def test_no_token_exits_config(monkeypatch, caplog):
    monkeypatch.setenv("RTSP_URL", RTSP)
    with caplog.at_level(logging.ERROR, logger="camera"):
        assert board_main.main() == board_main.EXIT_CONFIG
    assert "CAMERA_TOKEN" in caplog.text


def test_no_rtsp_url_exits_config(monkeypatch, caplog):
    monkeypatch.setenv("CAMERA_TOKEN", "tok")
    with caplog.at_level(logging.ERROR, logger="camera"):
        assert board_main.main() == board_main.EXIT_CONFIG
    assert "RTSP_URL" in caplog.text


class FakeRunner:
    has_liveness = True
    closed = False

    def __init__(self, model_dir):
        self.model_dir = model_dir

    def close(self):
        FakeRunner.closed = True


class FakeSource:
    def __init__(self, url):
        pass

    def latest_raw(self):
        return None

    def close(self):
        pass


class FakeStreamer:
    kwargs: ClassVar[dict] = {}

    def __init__(self, **kwargs):
        FakeStreamer.kwargs = kwargs

    def stop(self):
        pass


class FakeLoop:
    session = None
    sent = 0

    def __init__(self, *args, **kwargs):
        pass

    def close_patrol(self):
        pass

    def tick(self):
        raise BadToken("token ไม่ถูกต้อง")


def test_startup_logs_without_secrets_and_cleans_up(monkeypatch, caplog, tmp_path):
    monkeypatch.setenv("CAMERA_TOKEN", "secret-token-123")
    monkeypatch.setenv("RTSP_URL", RTSP)
    monkeypatch.setenv("MODEL_DIR", str(tmp_path))
    FakeRunner.closed = False
    monkeypatch.setattr(board_main, "RknnRunner", FakeRunner)
    monkeypatch.setattr(board_main, "RtspCamera", FakeSource)
    monkeypatch.setattr(board_main, "Streamer", FakeStreamer)
    monkeypatch.setattr(board_main, "BoardLoop", FakeLoop)
    with caplog.at_level(logging.INFO, logger="camera"):
        assert board_main.main() == board_main.EXIT_CONFIG
    assert str(tmp_path) in caplog.text
    assert "liveness เปิด" in caplog.text
    assert "192.168.1.64" in caplog.text
    assert PASSWORD not in caplog.text
    assert "secret-token-123" not in caplog.text
    assert FakeStreamer.kwargs["mirror"] is False
    assert FakeStreamer.kwargs["source"].__func__ is FakeSource.latest_raw
    assert FakeRunner.closed


def test_no_liveness_model_is_logged(monkeypatch, caplog):
    monkeypatch.setenv("CAMERA_TOKEN", "tok")
    monkeypatch.setenv("RTSP_URL", RTSP)
    FakeRunner.has_liveness = False
    monkeypatch.setattr(board_main, "RknnRunner", FakeRunner)
    monkeypatch.setattr(board_main, "RtspCamera", FakeSource)
    monkeypatch.setattr(board_main, "Streamer", FakeStreamer)
    monkeypatch.setattr(board_main, "BoardLoop", FakeLoop)
    try:
        with caplog.at_level(logging.INFO, logger="camera"):
            board_main.main()
    finally:
        FakeRunner.has_liveness = True
    assert "liveness ปิด" in caplog.text


def test_model_load_failure_exits_1(monkeypatch, caplog):
    monkeypatch.setenv("CAMERA_TOKEN", "tok")
    monkeypatch.setenv("RTSP_URL", RTSP)

    def boom(model_dir):
        raise FileNotFoundError("ไม่พบโมเดล x")

    monkeypatch.setattr(board_main, "RknnRunner", boom)
    with caplog.at_level(logging.ERROR, logger="camera"):
        assert board_main.main() == 1
    assert "ไม่พบโมเดล" in caplog.text


def patch_all(monkeypatch):
    monkeypatch.setenv("CAMERA_TOKEN", "tok")
    monkeypatch.setenv("RTSP_URL", RTSP)
    monkeypatch.setattr(board_main, "RknnRunner", FakeRunner)
    monkeypatch.setattr(board_main, "RtspCamera", FakeSource)
    monkeypatch.setattr(board_main, "Streamer", FakeStreamer)
    monkeypatch.setattr(board_main, "BoardLoop", FakeLoop)


def test_plain_http_to_lan_is_refused(monkeypatch, caplog):
    patch_all(monkeypatch)
    monkeypatch.setenv("API_URL", "http://192.168.1.10:3001")
    FakeRunner.closed = False
    with caplog.at_level(logging.INFO, logger="camera"):
        assert board_main.main() == board_main.EXIT_CONFIG
    assert "https://" in caplog.text
    assert "รอคาบ" not in caplog.text


@pytest.mark.parametrize(
    "url", ["http://127.0.0.1:3001", "http://localhost:3001", "http://[::1]:3001"]
)
def test_plain_http_to_loopback_is_allowed(monkeypatch, caplog, url):
    patch_all(monkeypatch)
    monkeypatch.setenv("API_URL", url)
    with caplog.at_level(logging.INFO, logger="camera"):
        board_main.main()
    assert "รอคาบ" in caplog.text
    assert "ALLOW_PLAIN_HTTP" not in caplog.text


def test_plain_http_override_warns(monkeypatch, caplog):
    patch_all(monkeypatch)
    monkeypatch.setenv("API_URL", "http://192.168.1.10:3001")
    monkeypatch.setenv("ALLOW_PLAIN_HTTP", "1")
    with caplog.at_level(logging.INFO, logger="camera"):
        board_main.main()
    assert "รอคาบ" in caplog.text
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert any("ALLOW_PLAIN_HTTP" in r.getMessage() for r in warnings)


def test_https_is_allowed(monkeypatch, caplog):
    patch_all(monkeypatch)
    monkeypatch.setenv("API_URL", "https://api.example.com")
    with caplog.at_level(logging.INFO, logger="camera"):
        board_main.main()
    assert "รอคาบ" in caplog.text


# ---- กล้องหมุนเป็นโซน (แผน 11) ----

T0 = datetime(2026, 11, 26, 2, 0, tzinfo=UTC)
ZONES = (
    Zone("ซ้าย", "1", (ZoomPreset("หลัง", "2", Rect(0, 0, 1, 0.5)),)),
    Zone("ขวา", "4"),
)


class Clock:
    def __init__(self):
        self.t = T0

    def __call__(self):
        return self.t

    def advance(self, seconds):
        self.t += timedelta(seconds=seconds)


def zone_session(
    sid="s1",
    zones=ZONES,
    checkin_until=None,
    stream=False,
    rest="9",
    ends_in_h=3,
    door_until=None,
) -> Session:
    return Session(
        id=sid,
        course="CS101",
        ends_at=T0 + timedelta(hours=ends_in_h),
        fps=2,
        stream=Stream(url="rtsp://media/cam", fps=10, bitrate_kbps=800) if stream else None,
        checkin_until=checkin_until,
        zones=zones,
        rest_preset=rest,
        door_until=door_until,
    )


class ZoneApi:
    """BoardApi ปลอม: send = แบบเดิม (แผน 10), post/results = ตอนหมุน"""

    def __init__(self, current):
        self.current = current
        self.sends = 0
        self.posts: list[dict] = []
        self.status = "queued"
        self.results_for: dict[str | None, list] = {}

    def session(self):
        return self.current

    def send(self, payload):
        self.sends += 1
        return "queued"

    def post(self, result):
        self.posts.append(result)
        return Posted(
            self.status, result["frameId"], result["faces"], result["width"], result["height"], []
        )

    def results(self, frame_id):
        post = next(p for p in self.posts if p["frameId"] == frame_id)
        found = self.results_for.get(post["preset"])
        return FrameResults(None if found is None else list(found), [])


class ZoneCam:
    def __init__(self):
        self.opened = 0
        self.closed = 0
        self.faces: list[dict] = []

    def open(self):
        self.opened += 1

    def close(self):
        self.closed += 1

    def read(self):
        return {"width": 1000, "height": 1000, "skippedSmall": 0, "faces": list(self.faces)}

    def skip(self):
        pass


class ZonePtz:
    def __init__(self):
        self.gotos: list[str] = []

    def goto(self, token):
        self.gotos.append(token)

    def wait_settled(self, timeout_s, extra_s):
        return True


class ZoneAnalyzer:
    def __init__(self, min_face_px=40):
        self.min_face_px = min_face_px
        self.liveness_min_face_px = 40

    def set_min_face_px(self, px):
        self.min_face_px = px


class ZoneStreamer:
    def __init__(self):
        self.starts = 0

    @property
    def alive(self):
        return self.starts > 0

    @property
    def running(self):
        return self.starts > 0

    def start(self, url, fps, bitrate_kbps):
        self.starts += 1
        return True

    def stop(self):
        pass


def zone_loop(current, ptz_factory=None):
    clock = Clock()
    api = ZoneApi(current)
    cam = ZoneCam()
    ptz = ZonePtz()
    made: list = []

    def factory():
        made.append(1)
        return ptz

    analyzer = ZoneAnalyzer()
    streamer = ZoneStreamer()
    loop = board_main.BoardLoop(
        api,
        cam,
        clock,
        streamer,
        analyzer=analyzer,
        settings=PatrolSettings(close_timeout_s=1),
        ptz_factory=ptz_factory or factory,
    )
    return loop, clock, api, cam, ptz, analyzer, streamer, made


def spin(loop, clock, steps=60, until=None):
    for _ in range(steps):
        if until is not None and until():
            return
        clock.advance(loop.tick())
    if until is not None:
        raise AssertionError("ไม่ถึงเงื่อนไข")


def test_board_uses_patrol_when_zones_configured():
    loop, clock, api, cam, ptz, analyzer, _s, made = zone_loop(zone_session())
    spin(loop, clock, until=lambda: "4" in ptz.gotos)
    assert loop.patrol is not None
    assert ptz.gotos[0] == "1"  # อยู่ในช่วงหมุน เริ่มที่โซนแรก
    assert made == [1]  # สร้าง ONVIF ครั้งเดียว ตอนมีโซน
    assert api.sends == 0  # ไม่ใช้การส่งแบบมุมเดียว
    assert api.posts and all(p["frameId"] and p["preset"] in {"1", "4"} for p in api.posts)
    # ตอนหมุนตรวจหน้าเล็กลงถึง PATROL_DETECT_MIN_PX
    assert analyzer.min_face_px == 24
    assert cam.opened == 1
    assert loop.sent == len(api.posts)


def test_board_without_zones_behaves_as_plan10():
    loop, _clock, api, _cam, ptz, analyzer, _s, made = zone_loop(zone_session(zones=()))
    waits = [loop.tick() for _ in range(5)]
    assert waits == [0.5] * 5  # ตาม fps เดิม (2 ภาพ/วิ, ส่งเสร็จทันที)
    assert api.sends == 5
    assert api.posts == []
    assert made == []  # ไม่แตะ ONVIF เลย
    assert ptz.gotos == []
    assert loop.patrol is None
    assert analyzer.min_face_px == 40  # CameraLoop ไม่กรองหน้าเล็ก เกณฑ์ต้องคงเดิม


def test_no_streamer_when_session_has_no_stream():
    loop, clock, _api, _cam, _ptz, _a, streamer, _m = zone_loop(zone_session(stream=False))
    spin(loop, clock, steps=30)
    assert streamer.starts == 0
    loop, clock, _api, _cam, _ptz, _a, streamer, _m = zone_loop(zone_session(stream=True))
    spin(loop, clock, steps=5)
    assert streamer.starts == 1  # ห้องไม่มีกล้องภาพรวม: ยังส่งวิดีโอเหมือนเดิม


def test_session_end_while_zoomed_returns_to_rest():
    loop, clock, api, cam, ptz, analyzer, _s, _m = zone_loop(zone_session(ends_in_h=1))
    cam.faces = [{"bbox": [400, 100, 480, 180], "liveness": 0.9}]  # อยู่ในกรอบซูม 2
    api.results_for = {"1": [FaceResult("review", False, "live")]}
    spin(loop, clock, until=lambda: ptz.gotos[-1:] == ["2"])  # กำลังซูมอยู่
    clock.t = T0 + timedelta(hours=1)  # คาบจบระหว่างซูม
    api.current = None
    loop.tick()
    assert ptz.gotos[-1] == "9"
    assert loop.patrol is None
    assert cam.closed == 1
    assert analyzer.min_face_px == 40


def test_session_ended_by_api_returns_to_rest_and_repolls():
    loop, clock, api, cam, ptz, _a, _s, _m = zone_loop(zone_session())
    spin(loop, clock, until=lambda: len(api.posts) >= 2)
    api.status = "no_session"
    api.current = None
    spin(loop, clock, until=lambda: loop.patrol is None)
    assert ptz.gotos[-1] == "9"
    assert cam.closed == 1
    assert loop.session is None


@pytest.mark.parametrize(
    "change",
    [
        {"sid": "s2"},
        {"checkin_until": T0 + timedelta(minutes=30)},
        # อาจารย์แก้เกณฑ์สายกลางคาบ (เวลาสายใหม่ผ่านไปแล้ว เริ่มหมุนเลย)
        {"door_until": T0 - timedelta(minutes=1)},
        {"zones": ZONES[1:]},
    ],
)
def test_session_change_closes_and_builds_new_patrol(change):
    loop, clock, api, cam, ptz, _a, _s, made = zone_loop(zone_session())
    spin(loop, clock, until=lambda: len(api.posts) >= 3)
    first = loop.patrol
    api.current = zone_session(**change)
    clock.advance(31)  # ถึงรอบถามคาบ
    before = len(ptz.gotos)
    spin(loop, clock, until=lambda: loop.patrol is not first and len(ptz.gotos) >= before + 2)
    # ตัวเก่ากลับ preset พักก่อน แล้วตัวใหม่เริ่มที่โซนแรกของคาบใหม่
    assert ptz.gotos[before:] == ["9", api.current.zones[0].wide_preset]
    assert made == [1]  # ใช้ ONVIF ตัวเดิม
    assert cam.opened == 1  # กล้องเปิดค้างไว้


def test_zones_removed_mid_session_falls_back_to_plan10():
    loop, clock, api, _cam, ptz, analyzer, _s, _m = zone_loop(zone_session())
    spin(loop, clock, until=lambda: len(api.posts) >= 3)
    api.current = zone_session(zones=())
    clock.advance(31)
    loop.tick()
    assert loop.patrol is None
    assert ptz.gotos[-1] == "9"
    assert analyzer.min_face_px == 40
    sends = api.sends
    spin(loop, clock, steps=3)
    assert api.sends > sends


def test_restart_after_checkin_until_goes_to_rest_first():
    # บอร์ดเริ่มใหม่ตอนกล้องค้างมุมซูม และเลยเกณฑ์ขาดแล้ว: ขยับแรกต้องเป็น preset พัก
    loop, clock, api, _c, ptz, _a, _s, _m = zone_loop(
        zone_session(checkin_until=T0 - timedelta(minutes=1))
    )
    spin(loop, clock, until=lambda: len(api.posts) >= 3)
    assert ptz.gotos == ["9"]
    assert loop.patrol.phase == "rest"


def test_onvif_setup_failure_falls_back_to_plan10(caplog):
    def broken():
        raise ValueError(f"bad url rtsp://admin:{PASSWORD}@cam")

    loop, clock, api, _c, _ptz, analyzer, _s, _m = zone_loop(zone_session(), ptz_factory=broken)
    with caplog.at_level(logging.INFO, logger="camera"):
        spin(loop, clock, steps=5)
    assert loop.patrol is None
    assert api.sends == 5
    assert analyzer.min_face_px == 40
    assert "ValueError" in caplog.text
    assert PASSWORD not in caplog.text

    def ptz_error():
        raise PtzError("RTSP URL ไม่มี host หรือ user")

    loop, clock, api, *_ = zone_loop(zone_session(), ptz_factory=ptz_error)
    with caplog.at_level(logging.INFO, logger="camera"):
        spin(loop, clock, steps=3)
    assert api.sends == 3
    assert "ไม่มี host" in caplog.text


def test_close_patrol_goes_to_rest_and_is_safe_without_patrol():
    loop, clock, api, _c, ptz, analyzer, _s, _m = zone_loop(zone_session())
    loop.close_patrol()  # ยังไม่มีคาบ ไม่ทำอะไร
    assert ptz.gotos == []
    spin(loop, clock, until=lambda: len(api.posts) >= 1)
    loop.close_patrol()
    assert ptz.gotos[-1] == "9"
    assert loop.patrol is None
    assert analyzer.min_face_px == 40


def test_patrol_liveness_min_only_when_model_on(monkeypatch):
    analyzer = AnalyzerSettings(min_face_px=40, liveness_min_face_px=48)
    on = board_main.patrol_settings(True, analyzer)
    off = board_main.patrol_settings(False, analyzer)
    assert on.liveness_min_px == 48
    assert off.liveness_min_px is None
    assert on.close_timeout_s == board_main.PATROL_CLOSE_SECONDS


def test_patrol_env_defaults_and_documented(monkeypatch):
    s = board_main.patrol_settings(True, AnalyzerSettings())
    assert (s.settle_extra_s, s.dwell_max_s, s.decide_only_max_px, s.detect_min_px) == (
        0.5,
        8.0,
        60,
        24,
    )
    monkeypatch.setenv("SETTLE_EXTRA_S", "0.7")
    monkeypatch.setenv("DWELL_MAX_S", "5")
    monkeypatch.setenv("DECIDE_ONLY_MAX_PX", "64")
    monkeypatch.setenv("PATROL_DETECT_MIN_PX", "28")
    s = board_main.patrol_settings(True, AnalyzerSettings())
    assert (s.settle_extra_s, s.dwell_max_s, s.decide_only_max_px, s.detect_min_px) == (
        0.7,
        5.0,
        64,
        28,
    )
    example = (Path(__file__).parents[1] / "board" / "board.env.example").read_text()
    for line in (
        "SETTLE_EXTRA_S=0.5",
        "DWELL_MAX_S=8",
        "DECIDE_ONLY_MAX_PX=60",
        "PATROL_DETECT_MIN_PX=24",
    ):
        assert line in example


def test_main_builds_onvif_lazily(monkeypatch):
    built: list = []
    captured: dict = {}

    class CaptureLoop(FakeLoop):
        def __init__(self, *args, **kwargs):
            captured.update(kwargs)

    patch_all(monkeypatch)
    monkeypatch.setattr(board_main, "BoardLoop", CaptureLoop)
    monkeypatch.setattr(board_main, "ptz_from_rtsp", lambda url: built.append(url) or "ptz")
    board_main.main()
    assert built == []  # ไม่มีคาบ/โซน ไม่แตะ ONVIF
    assert captured["ptz_factory"]() == "ptz"
    assert built == [RTSP]
    assert captured["settings"].liveness_min_px == 40


def test_shutdown_budget_fits_systemd_timeout():
    # ทุกขั้นตอนปิดค้างพร้อมกันยังต้องจบก่อน TimeoutStopSec โดยเหลือเผื่อ
    # กลับ preset พักทำขนานกับการปิดวิดีโอ/กล้อง/NPU จึงนับแค่ตัวที่นานกว่า
    unit = (Path(__file__).parents[1] / "board" / "classping-camera.service").read_text()
    limit = int(next(x for x in unit.splitlines() if x.startswith("TimeoutStopSec=")).split("=")[1])
    serial = (
        board_main.STREAMER_STOP_SECONDS
        + board_main.CAMERA_CLOSE_SECONDS
        + board_main.RUNNER_CLOSE_SECONDS
    )
    assert max(serial, board_main.PATROL_CLOSE_SECONDS) <= limit - 3
