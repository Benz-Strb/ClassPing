import logging
from datetime import UTC, datetime, timedelta

import cv2
import numpy as np
import pytest

from camera import board_main
from camera.api import ApiDown, BadToken, Session
from camera.board.onvif import Preset, PtzError
from camera.board.patrol import PatrolSettings
from camera.board.setup import (
    POLL_FAST_S,
    POLL_SLOW_S,
    Command,
    CommandPoll,
    SetupRunner,
    encode_jpeg,
)
from camera.board.zones import Zone

T0 = datetime(2026, 11, 26, 3, 0, tzinfo=UTC)
PASSWORD = "p@ss:word/1"


class Clock:
    def __init__(self):
        self.t = T0

    def __call__(self):
        return self.t

    def advance(self, seconds):
        self.t += timedelta(seconds=seconds)


class SetupApi:
    def __init__(self):
        self.setup = False
        self.queue: list[Command] = []
        self.polls = 0
        self.results: list[tuple[str, dict]] = []
        self.snapshots: list[tuple[str, bytes]] = []
        self.log: list[str] = []
        self.down = False

    def commands(self):
        self.polls += 1
        self.log.append("poll")
        if self.down:
            raise ApiDown(f"ต่อ API ไม่ได้ rtsp://admin:{PASSWORD}@cam")
        out, self.queue = tuple(self.queue), []
        return CommandPoll(self.setup, out)

    def command_result(self, command_id, result):
        self.log.append(f"result {command_id}")
        self.results.append((command_id, result))

    def command_snapshot(self, command_id, jpeg):
        self.log.append(f"snapshot {command_id}")
        self.snapshots.append((command_id, jpeg))


class Ptz:
    def __init__(self, log):
        self.log = log
        self.fail = False

    def presets(self):
        return [Preset("1", "หน้า"), Preset("2", "หลัง")]

    def goto(self, token):
        if self.fail:
            raise PtzError("GotoPreset: กล้องไม่ตอบ")
        self.log.append(f"goto {token}")

    def wait_settled(self, timeout_s, extra_s):
        self.log.append("settled")
        return True


class Source:
    """RtspCamera ปลอม: เปิดแล้วมีภาพใหม่ทุกครั้งที่อ่าน"""

    def __init__(self, log):
        self.log = log
        self.opened = 0
        self.closed = 0
        self.is_open = False
        self.frame = np.full((48, 64, 3), 120, np.uint8)
        self.give_frames = True

    def open(self):
        self.opened += 1
        self.is_open = True
        self.log.append("open")

    def close(self):
        self.closed += 1
        self.is_open = False
        self.log.append("close")

    def read_frame(self):
        if not self.is_open or not self.give_frames:
            return None
        self.log.append("read")
        return self.frame


class FakePatrol:
    def __init__(self, phase="patrol"):
        self.phase = phase
        self.moved = 0

    def camera_moved(self):
        self.moved += 1


def runner(in_session=False, patrol=None, stop=lambda: False, ptz_factory=None):
    clock = Clock()
    log: list[str] = []
    api = SetupApi()
    api.log = log
    ptz = Ptz(log)
    source = Source(log)
    state = {"in_session": in_session, "patrol": patrol}
    run = SetupRunner(
        api,
        ptz_factory or (lambda: ptz),
        source,
        clock,
        in_session=lambda: state["in_session"],
        patrol=lambda: state["patrol"],
        stop=stop,
        frame_timeout_s=1.0,
        sleep=lambda s: clock.advance(s),
    )
    return run, clock, api, ptz, source, log, state


def test_setup_polls_fast_only_in_setup():
    run, clock, api, *_ = runner()
    assert run.tick() == POLL_SLOW_S  # ไม่ได้เปิดโหมดตั้งค่า ถามทุก POLL_SLOW_S วิ
    assert api.polls == 1
    clock.advance(POLL_SLOW_S / 2)
    assert run.tick() == pytest.approx(POLL_SLOW_S / 2)  # ยังไม่ถึงรอบ ไม่ถาม
    assert api.polls == 1
    api.setup = True
    clock.advance(POLL_SLOW_S / 2)
    assert run.tick() == POLL_FAST_S
    clock.advance(POLL_FAST_S)
    assert run.tick() == POLL_FAST_S
    assert api.polls == 3
    api.setup = False
    clock.advance(POLL_FAST_S)
    assert run.tick() == POLL_SLOW_S
    assert api.polls == 4


def test_board_loop_folds_command_poll_into_its_cadence():
    """ไม่มีคาบ: วงหลักรอถามคาบ 30 วิ แต่ถ้าโหมดตั้งค่าเปิดต้องตื่นมาถามคำสั่งทุก 2 วิ"""
    clock = Clock()
    log: list[str] = []

    class Api(SetupApi):
        def session(self):
            return None

    api = Api()
    source = Source(log)
    loop = board_main.BoardLoop(
        api,
        source,
        clock,
        None,
        analyzer=type("A", (), {"min_face_px": 40, "set_min_face_px": lambda self, px: None})(),
        settings=PatrolSettings(close_timeout_s=1),
        ptz_factory=lambda: Ptz(log),
        source=source,
    )
    assert loop.tick() == POLL_SLOW_S
    api.setup = True
    clock.advance(POLL_SLOW_S)
    waits = [loop.tick()]
    for _ in range(3):
        clock.advance(waits[-1])
        waits.append(loop.tick())
    assert waits == [POLL_FAST_S] * 4
    assert api.polls == 5
    assert source.opened == 0  # ถามคำสั่งเฉย ๆ ไม่เปิด RTSP


def test_presets_command_reports_camera_presets():
    run, _clock, api, _ptz, source, _log, _ = runner()
    api.queue = [Command("c1", "presets", None, False)]
    run.tick()
    assert api.results == [
        (
            "c1",
            {"ok": True, "presets": [{"token": "1", "name": "หน้า"}, {"token": "2", "name": "หลัง"}]},
        )
    ]
    assert source.opened == 0


def test_snapshot_goes_to_preset_then_uploads():
    run, _clock, api, _ptz, _source, log, _ = runner()
    api.queue = [Command("c1", "snapshot", "2", False)]
    run.tick()
    assert api.results == []
    assert [cid for cid, _ in api.snapshots] == ["c1"]
    jpeg = api.snapshots[0][1]
    assert jpeg[:3] == b"\xff\xd8\xff"
    assert cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR).shape == (48, 64, 3)
    # ไป preset -> รอนิ่ง -> เปิดกล้อง -> อ่านภาพ -> ปิด -> ส่ง
    assert log[log.index("goto 2") :] == [
        "goto 2",
        "settled",
        "open",
        "read",
        "close",
        "snapshot c1",
    ]


def test_outside_session_opens_rtsp_only_for_snapshot():
    run, clock, api, _ptz, source, _log, _ = runner(in_session=False)
    api.setup = True
    api.queue = [Command("p", "presets", None, False), Command("g", "goto", "1", False)]
    run.tick()
    assert source.opened == 0
    assert [cid for cid, _ in api.results] == ["p", "g"]
    clock.advance(POLL_FAST_S)
    api.queue = [Command("s", "snapshot", "1", False)]
    run.tick()
    assert (source.opened, source.closed) == (1, 1)
    assert not source.is_open

    # ไม่มีภาพมาในเวลาที่กำหนด: ปิดกล้องแล้วตอบว่าไม่ได้ภาพ
    source.give_frames = False
    clock.advance(POLL_FAST_S)
    api.queue = [Command("s2", "snapshot", "1", False)]
    run.tick()
    assert (source.opened, source.closed) == (2, 2)
    assert api.results[-1][0] == "s2"
    assert api.results[-1][1]["ok"] is False


def test_inside_session_reuses_open_camera():
    run, _clock, api, _ptz, source, _log, _ = runner(in_session=True, patrol=FakePatrol("rest"))
    source.is_open = True  # วงหลักเปิดไว้แล้ว
    api.queue = [Command("s", "snapshot", "1", False)]
    run.tick()
    assert (source.opened, source.closed) == (0, 0)
    assert source.is_open
    assert len(api.snapshots) == 1


def test_patrol_runs_only_forced_moves_and_marks_patrol_stale():
    patrol = FakePatrol("patrol")
    run, clock, api, _ptz, source, log, _ = runner(in_session=True, patrol=patrol)
    source.is_open = True
    api.queue = [
        Command("g", "goto", "1", False),
        Command("s", "snapshot", "1", False),
        Command("p", "presets", None, False),
    ]
    run.tick()
    assert [r for r in api.results if r[0] in "gs"] == [
        ("g", {"ok": False, "error": "PATROL_ACTIVE"}),
        ("s", {"ok": False, "error": "PATROL_ACTIVE"}),
    ]
    assert api.results[-1][0] == "p" and api.results[-1][1]["ok"] is True  # ถาม preset ไม่ขยับกล้อง
    assert not any(x.startswith("goto") for x in log)
    assert patrol.moved == 0

    clock.advance(POLL_SLOW_S)
    api.queue = [Command("g2", "goto", "2", True), Command("s2", "snapshot", "1", True)]
    run.tick()
    assert ("g2", {"ok": True}) in api.results
    assert [cid for cid, _ in api.snapshots] == ["s2"]
    assert patrol.moved == 2  # Patrol ต้องสั่งไปจุดของตัวเองใหม่


def test_rest_phase_runs_unforced_but_marks_patrol_stale():
    patrol = FakePatrol("rest")
    run, _clock, api, *_ = runner(in_session=True, patrol=patrol)
    api.queue = [Command("g", "goto", "1", False)]
    run.tick()
    assert api.results == [("g", {"ok": True})]
    assert patrol.moved == 1


def test_ptz_errors_reported_without_secrets(caplog):
    def broken():
        raise ValueError(f"bad url rtsp://admin:{PASSWORD}@cam")

    run, _clock, api, *_ = runner(ptz_factory=broken)
    api.queue = [Command("g", "goto", "1", False)]
    with caplog.at_level(logging.INFO, logger="camera"):
        run.tick()
    assert api.results == [("g", {"ok": False, "error": "ใช้กล้องหมุนไม่ได้ (ValueError)"})]
    assert PASSWORD not in caplog.text
    assert PASSWORD not in str(api.results)

    run, _clock, api, ptz, *_ = runner()
    ptz.fail = True
    api.queue = [Command("g", "goto", "1", False)]
    run.tick()
    assert api.results == [("g", {"ok": False, "error": "GotoPreset: กล้องไม่ตอบ"})]


def test_api_down_while_polling_does_not_raise_or_leak(caplog):
    run, clock, api, *_ = runner()
    api.down = True
    with caplog.at_level(logging.INFO, logger="camera"):
        assert run.tick() == POLL_SLOW_S
        clock.advance(POLL_SLOW_S)
        run.tick()
    assert PASSWORD not in caplog.text
    # log ครั้งเดียว ไม่ log ซ้ำทุก 30 วิ
    assert sum("ถามคำสั่ง" in r.getMessage() for r in caplog.records) == 1


def test_bad_token_propagates():
    run, _clock, api, *_ = runner()

    def bad():
        raise BadToken("token กล้องไม่ถูกต้อง")

    api.commands = bad
    with pytest.raises(BadToken):
        run.tick()


def test_stop_requested_skips_remaining_commands_and_leaves_close_to_main():
    stop = {"now": False}
    run, _clock, api, _ptz, source, log, _ = runner(stop=lambda: stop["now"])
    source.give_frames = False

    real_read = source.read_frame

    def read_then_stop():
        stop["now"] = True
        return real_read()

    source.read_frame = read_then_stop
    api.queue = [Command("s", "snapshot", "1", False), Command("g", "goto", "2", False)]
    run.tick()
    # ไม่ปิดเองตอนกำลังปิดโปรแกรม main เรียก camera.close() (RtspCamera ตัวเดียวกัน) แบบจำกัดเวลา
    assert (source.opened, source.closed) == (1, 0)
    assert "goto 2" not in log  # คำสั่งที่เหลือไม่ทำ (API จะส่งใหม่เอง)
    assert all(cid != "g" for cid, _ in api.results)


def test_encode_jpeg_fits_limit():
    rng = np.random.default_rng(0)
    noisy = rng.integers(0, 255, (720, 1280, 3), dtype=np.uint8)
    jpeg = encode_jpeg(noisy, max_bytes=200_000)
    assert jpeg[:3] == b"\xff\xd8\xff"
    assert len(jpeg) <= 200_000


def test_board_loop_patrol_gets_moved_by_forced_goto():
    """ต่อจริงกับ Patrol: goto ที่บังคับระหว่างหมุน -> จุดถัดไปของ Patrol ต้องสั่งกล้องไปใหม่"""
    from camera.board.patrol import Patrol
    from camera.board_api import Posted

    log: list[str] = []
    ptz = Ptz(log)

    class Cam:
        def read(self):
            return {"width": 100, "height": 100, "skippedSmall": 0, "faces": []}

        def skip(self):
            pass

    class Api:
        def post(self, result):
            return Posted("queued", result["frameId"], [], 100, 100, [])

    session = Session(
        id="s1",
        course="CS",
        ends_at=T0 + timedelta(hours=1),
        fps=1,
        zones=(Zone("ก", "1"), Zone("ข", "4")),
        rest_preset="9",
    )
    clock = Clock()
    patrol = Patrol(ptz, Cam(), Api(), clock, PatrolSettings(), session)
    clock.advance(patrol.step())
    assert log == ["goto 1", "settled"]
    patrol.camera_moved()
    clock.advance(patrol.step())
    assert log[2:4] == ["goto 1", "settled"]  # ไปจุดเดิมใหม่ ไม่เชื่อว่ายังอยู่ที่ 1


def test_unexpected_poll_error_does_not_stop_the_loop(caplog):
    run, _clock, api, *_ = runner()

    def broken():
        raise KeyError("data")

    api.commands = broken
    with caplog.at_level(logging.INFO, logger="camera"):
        assert run.tick() == POLL_SLOW_S
    assert "KeyError" in caplog.text


def test_results_fit_api_limits():
    run, _clock, api, ptz, *_ = runner()

    def long_fail(token):
        raise PtzError("GotoPreset: " + "x" * 500)

    ptz.goto = long_fail
    ptz.presets = lambda: (
        [Preset("", "ว่าง"), Preset("t" * 65, "ยาว"), Preset("1", "n" * 200)]
        + [Preset(str(i), "p") for i in range(2, 400)]
    )
    api.queue = [Command("g", "goto", "1", False), Command("p", "presets", None, False)]
    run.tick()
    error = dict(api.results)["g"]["error"]
    assert error.startswith("GotoPreset: ") and len(error) == 200
    presets = dict(api.results)["p"]["presets"]
    assert len(presets) == 300
    assert presets[0] == {"token": "1", "name": "n" * 128}
    assert all(0 < len(p["token"]) <= 64 for p in presets)


def test_batch_stops_after_3_commands_or_15_seconds():
    run, clock, api, ptz, *_ = runner()
    api.setup = True
    api.queue = [Command(f"g{i}", "goto", str(i), False) for i in range(5)]
    run.tick()
    assert [cid for cid, _ in api.results] == ["g0", "g1", "g2"]  # ที่เหลือ API ส่งให้ใหม่

    # คำสั่งช้า (ภาพนิ่งรอภาพ) เกิน 15 วิ หยุดก่อนครบ 3
    slow = ptz.wait_settled

    def slow_settle(timeout_s, extra_s):
        clock.advance(8)
        return slow(timeout_s, extra_s)

    ptz.wait_settled = slow_settle
    clock.advance(POLL_FAST_S)
    api.results.clear()
    api.queue = [Command(f"s{i}", "goto", str(i), True) for i in range(3)]
    run.tick()
    assert [cid for cid, _ in api.results] == ["s0", "s1"]
