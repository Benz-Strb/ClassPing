import logging
import time
from datetime import UTC, datetime, timedelta

import pytest

from camera.api import ApiDown, BadToken, Session
from camera.door import Crossing
from camera.door_main import (
    DOOR_RETRY_MAX_S,
    FPS_LOG_SECONDS,
    DoorLoop,
    DoorSender,
    SessionPoller,
    parse_fps,
    parse_quad,
)
from camera.loop import POLL_SECONDS, RETRY_SECONDS

START = datetime(2026, 10, 23, 5, 0, tzinfo=UTC)


def session(minutes: int = 60) -> Session:
    return Session(
        id="s1", course="EXAMPLE101 test", ends_at=START + timedelta(minutes=minutes), fps=1
    )


class Clock:
    def __init__(self):
        self.now = START

    def __call__(self):
        return self.now

    def advance(self, seconds: float):
        self.now += timedelta(seconds=seconds)


class FakeApi:
    def __init__(self):
        self.current: Session | None = None
        self.down = False
        self.bad_token = False
        self.polls = 0

    def session(self):
        self.polls += 1
        if self.bad_token:
            raise BadToken("x")
        if self.down:
            raise ApiDown("ต่อไม่ได้")
        return self.current


class FakePoller:
    bad_token = False

    def __init__(self):
        self.current: Session | None = None

    def latest(self):
        return self.current


class FakeCamera:
    def __init__(self):
        self.opened = 0
        self.closed = 0
        self.frame = None

    def open(self):
        self.opened += 1

    def latest_raw(self):
        return self.frame

    def close(self):
        self.closed += 1


class FakeCounter:
    def __init__(self):
        self.fed = []
        self.result: list[Crossing] = []
        self.resets = 0

    def feed(self, frame):
        self.fed.append(frame)
        result, self.result = self.result, []
        return result

    def reset(self):
        self.resets += 1


class FakeSender:
    bad_token = False

    def __init__(self):
        self.submitted: list[Crossing] = []

    def submit(self, crossing):
        self.submitted.append(crossing)


def make(poller=None):
    clock, camera, counter, sender = Clock(), FakeCamera(), FakeCounter(), FakeSender()
    poller = poller or FakePoller()
    loop = DoorLoop(poller, camera, counter, sender, clock)
    return loop, clock, poller, camera, counter, sender


def test_opens_camera_with_session_and_closes_when_session_gone():
    loop, _, poller, camera, counter, _ = make()
    loop.tick()
    assert camera.opened == 0
    poller.current = session()
    loop.tick()
    assert camera.opened == 1
    loop.tick()
    assert camera.opened == 1
    poller.current = None
    loop.tick()
    assert (camera.closed, counter.resets) == (1, 1)


def test_camera_closes_at_ends_at_even_if_polling_fails():
    api = FakeApi()
    api.current = session(minutes=1)
    poller = SessionPoller(api)
    poller.poll_once()
    loop, clock, _, camera, counter, _ = make(poller)
    loop.tick()
    assert camera.opened == 1
    api.down = True
    poller.poll_once()
    clock.advance(61)
    loop.tick()
    assert (camera.closed, counter.resets) == (1, 1)
    loop.tick()
    assert camera.opened == 1  # ไม่เปิดซ้ำจากคาบที่หมดแล้ว


def test_keeps_counting_during_poll_outage_and_tick_never_polls():
    api = FakeApi()
    api.current = session()
    poller = SessionPoller(api)
    poller.poll_once()
    loop, _, _, camera, counter, _ = make(poller)
    api.down = True
    poller.poll_once()
    polls = api.polls
    camera.frame = object()
    loop.tick()
    camera.frame = object()
    loop.tick()
    assert len(counter.fed) == 2
    assert api.polls == polls


def test_feeds_each_new_frame_once_and_submits_crossings():
    loop, _, poller, camera, counter, sender = make()
    poller.current = session()
    loop.tick()
    assert counter.fed == []
    camera.frame = object()
    counter.result = [Crossing("out", [b"x"])]
    loop.tick()
    loop.tick()  # ภาพเดิม ไม่ประมวลผลซ้ำ
    assert counter.fed == [camera.frame]
    assert [c.direction for c in sender.submitted] == ["out"]
    assert sender.submitted[0].at == START  # เวลาที่เห็นข้ามเส้น ส่งช้าก็ยังถูก


def test_on_frame_called_after_feed():
    seen = []
    loop, _, poller, camera, _, _ = make()
    loop.on_frame = seen.append
    poller.current = session()
    camera.frame = object()
    loop.tick()
    assert seen == [camera.frame]


def test_bad_token_from_sender_or_poller_stops_the_loop():
    loop, _, poller, _, _, sender = make()
    poller.current = session()
    sender.bad_token = True
    with pytest.raises(BadToken):
        loop.tick()
    sender.bad_token = False
    poller.bad_token = True
    with pytest.raises(BadToken):
        loop.tick()


def test_camera_open_failure_retries_later():
    loop, clock, poller, camera, _, _ = make()
    real_open = camera.open

    def broken():
        raise RuntimeError("เปิดกล้องไม่ได้")

    camera.open = broken
    poller.current = session()
    assert loop.tick() == RETRY_SECONDS
    assert loop.session is None
    camera.open = real_open
    loop.tick()
    assert camera.opened == 0  # ยังไม่ถึงเวลาลองใหม่
    clock.advance(RETRY_SECONDS)
    loop.tick()
    assert camera.opened == 1


def test_logs_processed_fps_every_30_seconds(caplog):
    loop, clock, poller, camera, _, _ = make()
    poller.current = session()
    loop.tick()
    with caplog.at_level(logging.INFO, logger="camera"):
        for _ in range(10):
            camera.frame = object()
            loop.tick()
        assert "ภาพ/วินาที" not in caplog.text
        clock.advance(FPS_LOG_SECONDS)
        camera.frame = object()
        loop.tick()
    assert "ภาพ/วินาที" in caplog.text


def test_poller_keeps_last_session_when_api_is_down_and_flags_bad_token():
    api = FakeApi()
    api.current = session()
    poller = SessionPoller(api)
    assert poller.latest() is None
    poller.poll_once()
    assert poller.latest() == api.current
    api.down = True
    poller.poll_once()
    assert poller.latest() == api.current
    api.down = False
    api.current = None
    poller.poll_once()
    assert poller.latest() is None
    api.bad_token = True
    poller.poll_once()
    assert poller.bad_token


def test_poller_thread_polls_and_stops_cleanly():
    api = FakeApi()
    poller = SessionPoller(api)
    poller.start()
    for _ in range(100):
        if api.polls:
            break
        time.sleep(0.01)
    poller.stop()
    assert api.polls >= 1
    assert not poller._thread.is_alive()


class DoorApi:
    def __init__(self, *outcomes):
        self.outcomes = list(outcomes)
        self.calls = []
        self.ats = []
        self.ids = []

    def door(self, direction, images, at=None, crossing_id=None):
        self.calls.append((direction, images))
        self.ids.append(crossing_id)
        self.ats.append(at)
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def test_sender_409_is_not_an_error():
    api = DoorApi(None)
    DoorSender(api, sleep=lambda s: None).send(Crossing("out", [b"a"]))
    assert api.calls == [("out", [b"a"])]


def test_sender_keeps_retrying_with_backoff_until_sent():
    clock, waits = Clock(), []

    def sleep(seconds):
        waits.append(seconds)
        clock.advance(seconds)

    api = DoorApi(*[ApiDown("ล่ม")] * 6, "matched")
    DoorSender(api, sleep=sleep, now=clock).send(Crossing("out", [b"a"], at=START))
    assert len(api.calls) == 7
    assert waits == [2, 4, 8, 16, 30, 30]
    assert api.ats == [START] * 7
    # เลขเดิมทุกครั้งที่ส่งซ้ำ API จะได้ไม่จดซ้ำ
    assert api.ids[0] and len(set(api.ids)) == 1


def test_sender_drops_crossing_older_than_10_minutes():
    clock, waits = Clock(), []
    clock.advance(DOOR_RETRY_MAX_S - 1)

    def sleep(seconds):
        waits.append(seconds)
        clock.advance(seconds)

    api = DoorApi(*[ApiDown("ล่ม")] * 10)
    DoorSender(api, sleep=sleep, now=clock).send(Crossing("in", [], at=START))
    assert DOOR_RETRY_MAX_S == 600
    # รอบหน้าจะเลย 10 นาที API จะไม่ใช้เวลานี้แล้ว (ได้เวลาผิด) จึงทิ้งเลย ไม่รอ
    assert len(api.calls) == 1
    assert waits == []


def test_sender_stop_while_api_down_returns_quickly():
    api = DoorApi(*[ApiDown("ล่ม")] * 100)
    sender = DoorSender(api)
    sender.start()
    sender.submit(Crossing("out", [b"a"], at=START))
    time.sleep(0.05)
    started = time.monotonic()
    sender.stop()
    assert time.monotonic() - started < 1
    assert not sender._thread.is_alive()


def test_sender_retry_succeeds():
    api = DoorApi(ApiDown("ล่ม"), "matched")
    DoorSender(api, sleep=lambda s: None).send(Crossing("out", []))
    assert len(api.calls) == 2


def test_each_crossing_has_its_own_id():
    api = DoorApi("matched", "matched")
    sender = DoorSender(api, sleep=lambda s: None)
    # สองคนข้ามในเฟรมเดียวกัน เวลาเท่ากัน
    sender.send(Crossing("in", [], at=START))
    sender.send(Crossing("in", [], at=START))
    assert len(set(api.ids)) == 2


def test_poller_asks_again_right_when_session_ends():
    api, clock = FakeApi(), Clock()
    poller = SessionPoller(api, clock)
    poller.poll_once()
    assert poller.wait_seconds(True) == POLL_SECONDS
    api.current = session(minutes=1)
    poller.poll_once()
    assert poller.wait_seconds(True) == POLL_SECONDS
    clock.advance(50)
    assert poller.wait_seconds(True) == 10
    # นาฬิกาบอร์ดเร็วกว่าเซิร์ฟเวอร์ ไม่ถามรัว
    clock.advance(60)
    assert poller.wait_seconds(True) == 1
    assert poller.wait_seconds(False) == RETRY_SECONDS


def test_sender_bad_token_sets_flag():
    sender = DoorSender(DoorApi(BadToken("x")), sleep=lambda s: None)
    sender.send(Crossing("out", []))
    assert sender.bad_token


def test_threaded_sender_sends_queued_crossings():
    api = DoorApi("matched")
    sender = DoorSender(api, sleep=lambda s: None)
    sender.start()
    sender.submit(Crossing("out", [b"a"]))
    sender.stop()
    assert api.calls == [("out", [b"a"])]


def test_threaded_sender_survives_unexpected_error():
    api = DoorApi(RuntimeError("พัง"), "matched")
    sender = DoorSender(api, sleep=lambda s: None)
    sender.start()
    sender.submit(Crossing("out", [b"a"]))
    sender.submit(Crossing("in", []))
    sender.stop()
    assert [c[0] for c in api.calls] == ["out", "in"]


def test_parse_quad():
    assert parse_quad("0.1,0.2,0.9,0.2,0.9,0.8,0.1,0.8") == [
        (0.1, 0.2),
        (0.9, 0.2),
        (0.9, 0.8),
        (0.1, 0.8),
    ]


@pytest.mark.parametrize(
    "text",
    [
        "",
        "0.1,0.2",
        "a,b,c,d,e,f,g,h",
        "0,0,1,0,1,2,0,1",
        # ลำดับมุมไขว้ (โบว์ไท)
        "0.2,0.2,0.8,0.2,0.2,0.8,0.8,0.8",
        # ซ้ำจุด / แบนเป็นเส้น
        "0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5",
        "0.1,0.5,0.3,0.5,0.6,0.5,0.9,0.5",
    ],
)
def test_parse_quad_rejects_bad_values(text):
    with pytest.raises(ValueError, match="DOOR_QUAD"):
        parse_quad(text)


class FakeStreamer:
    def __init__(self):
        self.started: list[str] = []
        self.stops = 0
        self.ok = True
        self._running = False

    @property
    def alive(self):
        return self._running and self.ok

    @property
    def running(self):
        return self._running

    def start(self, url, fps, bitrate_kbps):
        self.started.append(url)
        self._running = True
        return True

    def stop(self):
        self.stops += 1
        self._running = False


def test_streams_video_while_session_has_stream_and_stops_after():
    from camera.api import Stream

    streamer = FakeStreamer()
    clock, camera, counter, sender = Clock(), FakeCamera(), FakeCounter(), FakeSender()
    poller = FakePoller()
    loop = DoorLoop(poller, camera, counter, sender, clock, streamer)
    stream = Stream(url="rtsp://media/cam/d1?token=t", fps=15, bitrate_kbps=1500)
    poller.current = Session(
        id="s1", course="X", ends_at=START + timedelta(minutes=60), fps=1, stream=stream
    )
    loop.tick()
    loop.tick()
    assert streamer.started == [stream.url]
    # ffmpeg ตาย ลองใหม่หลังรอ ไม่ใช่ทุกเฟรม
    streamer.ok = False
    loop.tick()
    assert len(streamer.started) == 1
    clock.advance(6)
    loop.tick()
    assert len(streamer.started) == 2
    poller.current = None
    loop.tick()
    assert streamer.stops >= 2 and not streamer.running


def test_no_stream_without_url_from_api():
    streamer = FakeStreamer()
    clock, camera, counter, sender = Clock(), FakeCamera(), FakeCounter(), FakeSender()
    poller = FakePoller()
    loop = DoorLoop(poller, camera, counter, sender, clock, streamer)
    poller.current = session()
    loop.tick()
    assert streamer.started == []


# ---- ปิดโปรแกรม (systemctl stop) ----


def test_stop_signal_raises_until_closing():
    from camera.loop import StopSignal

    stop = StopSignal()
    with pytest.raises(SystemExit):
        stop()
    assert stop.requested
    stop.closing = True
    stop()  # ระหว่างปิดไม่โยนซ้ำ


def test_run_loop_exits_when_sigterm_swallowed_by_npu():
    # rknnlite ครอบ inference ด้วย except: เปล่า SystemExit จาก SIGTERM หายไป
    # เหลือแค่ธง requested ลูปต้องดูธงเองแล้วออก ไม่วนต่อจน systemd ฆ่าทิ้ง
    from camera.door_main import run_loop
    from camera.loop import StopSignal

    stop = StopSignal()

    class SwallowingLoop:
        ticks = 0

        def tick(self) -> float:
            self.ticks += 1
            stop.requested = True  # SIGTERM มาระหว่าง inference แล้วถูกกลืน
            return 0

    loop = SwallowingLoop()
    run_loop(loop, stop, preview=False)
    assert loop.ticks == 1


def test_door_fps_defaults_to_30_and_rejects_bad_values():
    assert parse_fps("") == 30
    assert parse_fps("15") == 15
    for bad in ("0", "4", "31", "-15", "abc", "15.5"):
        with pytest.raises(ValueError):
            parse_fps(bad)


@pytest.mark.parametrize(("fps", "expected"), [(30, 1 / 30), (15, 1 / 15)])
def test_run_loop_waits_out_the_frame_interval(monkeypatch, fps, expected):
    from camera import door_main
    from camera.loop import StopSignal

    stop = StopSignal()
    waits = []
    monkeypatch.setattr(door_main.time, "monotonic", lambda: 100.0)

    class OneFrame:
        def tick(self) -> float:
            return 0

    def wait(seconds, preview):
        waits.append(seconds)
        stop.requested = True

    monkeypatch.setattr(door_main, "_wait", wait)
    door_main.run_loop(OneFrame(), stop, False, fps)
    assert waits == [pytest.approx(expected)]
