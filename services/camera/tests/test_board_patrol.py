import itertools
import logging
import threading
from datetime import UTC, datetime, timedelta

import pytest

from camera.api import Session
from camera.board.onvif import PtzError
from camera.board.patrol import Patrol, PatrolSettings
from camera.board.zones import FaceResult, Rect, Zone, ZoomPreset
from camera.board_api import FrameResults, Posted

T0 = datetime(2026, 11, 26, 2, 0, tzinfo=UTC)
SETTLE_S = 1.9  # วัดจากกล้องจริง (Task 0) ภาพนิ่งราว 1.9 วิหลัง GotoPreset
ANALYZE_S = 0.2

ZONES = (
    Zone(
        "ซ้าย",
        "1",
        (
            ZoomPreset("หลังซ้าย", "2", Rect(0, 0, 0.5, 0.5)),
            ZoomPreset("หลังขวา", "3", Rect(0.5, 0, 1, 0.5)),
        ),
    ),
    Zone("ขวา", "4", (ZoomPreset("หลัง", "5", Rect(0, 0, 1, 0.5)),)),
)

SETTLED = FaceResult("match", True, "live")
REVIEW = FaceResult("review", False, "live")
UNKNOWN = FaceResult("unknown", False, "unchecked")


# 80 px ใหญ่กว่าเกณฑ์ liveness (50) และ decideOnly (60) หน้าปกติจึงไม่ติดป้าย
def face(cx: float, cy: float, size: float = 80) -> dict:
    half = size / 2
    return {"bbox": [cx - half, cy - half, cx + half, cy + half], "liveness": 0.9}


class Clock:
    def __init__(self, start: datetime = T0):
        self.t = start

    def __call__(self) -> datetime:
        return self.t

    def advance(self, seconds: float) -> None:
        assert seconds >= 0
        self.t += timedelta(seconds=seconds)


class FakePtz:
    def __init__(self, clock: Clock, log: list):
        self.clock = clock
        self.log = log
        self.at: str | None = None
        self.moving = False
        self.settles = True
        self.fail: set[str] = set()  # preset ที่สั่งแล้วพัง (ครั้งเดียวต่อ preset)
        self.on_goto = None

    def goto(self, token: str) -> None:
        self.log.append(("goto", token, self.clock()))
        if token in self.fail:
            self.fail.discard(token)
            raise PtzError("GotoPreset: ต่อกล้องไม่ได้ (ConnectError)")
        if self.on_goto:
            self.on_goto(token)
        self.at = token
        self.moving = True

    def wait_settled(self, timeout_s: float, extra_s: float) -> bool:
        assert self.moving
        self.clock.advance(SETTLE_S)
        self.moving = False
        self.log.append(("settled", self.at, self.clock()))
        return self.settles


class FakeCamera:
    def __init__(self, ptz: FakePtz, faces_at: dict[str, list[dict]]):
        self.ptz = ptz
        self.faces_at = faces_at

    def read(self) -> dict | None:
        assert not self.ptz.moving, "อ่านภาพระหว่างกล้องหมุน"
        self.ptz.log.append(("read", self.ptz.at, self.ptz.clock()))
        self.ptz.clock.advance(ANALYZE_S)
        faces = [dict(f) for f in self.faces_at.get(self.ptz.at, [])]
        return {"width": 1000, "height": 1000, "skippedSmall": 0, "faces": faces}

    def skip(self) -> None:
        self.ptz.log.append(("skip", self.ptz.at, self.ptz.clock()))


class FakeApi:
    def __init__(self, clock: Clock, log: list, results_at: dict[str, list[FaceResult] | None]):
        self.clock = clock
        self.log = log
        self.results_at = results_at
        self.posts: list[dict] = []
        self.visits: dict[int, list[str]] = {}  # โพสต์ครั้งที่ n (นับจาก 1) ได้ visit นี้กลับ
        self.asked: list[str] = []
        self.busy = False

    def post(self, result: dict) -> Posted:
        self.posts.append({**result, "at": self.clock()})
        self.log.append(("post", result["preset"], self.clock()))
        visit = self.visits.get(len(self.posts), [])
        return Posted(
            "busy" if self.busy else "queued",
            result["frameId"],
            result["faces"],
            result["width"],
            result["height"],
            visit,
        )

    def results(self, frame_id: str) -> FrameResults:
        self.asked.append(frame_id)
        post = next(p for p in self.posts if p["frameId"] == frame_id)
        found = self.results_at.get(post["preset"], [])
        return FrameResults(None if found is None else list(found), [])


def session(
    checkin_until: datetime | None = None,
    rest: str | None = "9",
    zones=ZONES,
    door_until: datetime | None = None,
) -> Session:
    return Session(
        id="s1",
        course="CS101",
        ends_at=T0 + timedelta(hours=3),
        fps=1,
        checkin_until=checkin_until,
        zones=zones,
        rest_preset=rest,
        door_until=door_until,
    )


def build(faces_at=None, results_at=None, checkin_until=None, settings=None, **kw):
    clock = Clock()
    log: list = []
    ptz = FakePtz(clock, log)
    camera = FakeCamera(ptz, faces_at or {})
    api = FakeApi(clock, log, results_at or {})
    patrol = Patrol(
        ptz,
        camera,
        api,
        clock,
        settings or PatrolSettings(liveness_min_px=50),
        session(checkin_until, **kw),
    )
    return patrol, clock, ptz, camera, api, log


def run(patrol: Patrol, clock: Clock, until, max_steps: int = 200_000) -> None:
    for _ in range(max_steps):
        if until():
            return
        clock.advance(patrol.step())
    raise AssertionError("ไม่ถึงเงื่อนไขภายในจำนวนรอบที่กำหนด")


def gotos(log: list) -> list[str]:
    return [e[1] for e in log if e[0] == "goto"]


def test_depth_first_zooms_only_uncertain_rects():
    patrol, clock, *_, api, log = build(
        # โซนซ้าย: กรอบ 2 มีหน้ารอตรวจ กรอบ 3 มีแต่หน้าที่มั่นใจแล้ว · โซนขวา: มั่นใจหมด
        faces_at={"1": [face(250, 250), face(750, 250)], "4": [face(500, 250)]},
        results_at={"1": [REVIEW, SETTLED], "4": [SETTLED]},
    )
    run(patrol, clock, lambda: len(gotos(log)) >= 7)
    assert gotos(log)[:7] == ["1", "2", "4", "1", "2", "4", "1"]
    # ทุกจุดวิเคราะห์อย่างน้อย 3 เฟรม และทุกเฟรมมี frameId กับ preset
    per_stop: list[list[str]] = []
    for e in log:
        if e[0] == "goto":
            per_stop.append([])
        elif e[0] == "post":
            per_stop[-1].append(e[1])
    assert all(len(posts) >= 3 for posts in per_stop[:6])
    assert all(p["frameId"] and p["preset"] for p in api.posts)
    assert len({p["frameId"] for p in api.posts}) == len(api.posts)


def test_settled_faces_skip_zoom():
    patrol, clock, *_, log = build(
        faces_at={"1": [face(250, 250), face(750, 250)], "4": [face(500, 250)]},
        results_at={"1": [SETTLED, SETTLED], "4": [SETTLED]},
    )
    run(patrol, clock, lambda: len(gotos(log)) >= 4)
    assert gotos(log)[:4] == ["1", "4", "1", "4"]


def test_unsettled_match_in_rect_is_zoomed():
    # คนที่ "มา" แล้วแต่ยังมีรอบนอกห้องเปิด (settled false) ต้องซูมดูให้ปิดรอบ
    patrol, clock, *_, log = build(
        faces_at={"1": [face(750, 250)]},
        results_at={"1": [FaceResult("match", False, "live")]},
    )
    run(patrol, clock, lambda: len(gotos(log)) >= 3)
    assert gotos(log)[:3] == ["1", "3", "4"]


def test_small_faces_in_rect_marked_decide_only():
    patrol, clock, *_, api, log = build(
        faces_at={
            "1": [face(250, 250, 40), face(300, 300, 80), face(250, 800, 40)],
            "2": [face(500, 500, 40)],
        },
        results_at={"1": [SETTLED, REVIEW, SETTLED]},
    )
    run(patrol, clock, lambda: "4" in gotos(log))
    wide = [p for p in api.posts if p["preset"] == "1"]
    zoom = [p for p in api.posts if p["preset"] == "2"]
    assert wide and zoom
    for p in wide:
        assert [f["decideOnly"] for f in p["faces"]] == [True, False, False]
        assert [f["smallFace"] for f in p["faces"]] == [True, False, True]
    for p in zoom:
        # มุมซูมไม่มี decideOnly แต่ยังบอกว่าหน้าเล็กเกินตรวจ liveness
        assert [(f["decideOnly"], f["smallFace"]) for f in p["faces"]] == [(False, True)]


def test_no_frames_sent_while_moving():
    patrol, clock, *_, log = build(
        faces_at={"1": [face(250, 250)], "4": [face(500, 250)]},
        results_at={"1": [REVIEW], "4": [SETTLED]},
    )
    run(patrol, clock, lambda: len(gotos(log)) >= 5)
    moving = False
    skipped = True
    for e in log:
        if e[0] == "goto":
            moving, skipped = True, False
        elif e[0] == "settled":
            moving = False
        elif e[0] == "skip":
            assert not moving
            skipped = True
        elif e[0] in ("read", "post"):
            assert not moving, f"{e[0]} ระหว่างหมุน"
            # ภาพแรกหลังนิ่งต้องเป็นภาพที่มาหลังกล้องนิ่ง (ทิ้งภาพค้างก่อน)
            assert skipped


def test_not_settled_in_time_still_analyses(caplog):
    patrol, clock, ptz, *_, api, _log = build(faces_at={"1": [face(250, 250)]})
    ptz.settles = False
    with caplog.at_level(logging.WARNING, logger="camera"):
        run(patrol, clock, lambda: len(api.posts) >= 3)
    assert {p["preset"] for p in api.posts} == {"1"}
    assert any("นิ่ง" in r.getMessage() for r in caplog.records)


def test_missing_results_after_3s_moves_on():
    patrol, clock, *_, api, log = build(
        faces_at={"1": [face(250, 250)], "4": [face(500, 250)]},
        results_at={"1": None, "4": [SETTLED]},
    )
    run(patrol, clock, lambda: "4" in gotos(log))
    assert gotos(log)[:2] == ["1", "4"]  # ไม่รู้ผล = ไม่ซูม
    wide = [p for p in api.posts if p["preset"] == "1"]
    last = wide[-1]
    # ถามเฉพาะผลของ frameId สุดท้ายของจุด
    assert set(api.asked) == {last["frameId"]}
    goto_4 = next(e[2] for e in log if e[0] == "goto" and e[1] == "4")
    waited = (goto_4 - last["at"]).total_seconds()
    assert 3 <= waited < 3.6


def test_unknown_repeat_stops_after_3_cycles_until_change():
    faces_at = {"1": [face(250, 250)]}
    results_at = {"1": [UNKNOWN]}
    patrol, clock, ptz, *_, log = build(faces_at=faces_at, results_at=results_at)
    seen = {"1": 0}

    def on_goto(token):
        if token != "1":
            return
        seen["1"] += 1
        if seen["1"] == 6:  # รอบที่ 6 มีคนนั่งเพิ่มในกรอบเดิม
            faces_at["1"] = [face(250, 250), face(150, 150)]
            results_at["1"] = [UNKNOWN, UNKNOWN]

    ptz.on_goto = on_goto
    run(patrol, clock, lambda: len(gotos(log)) >= 16)
    assert gotos(log)[:16] == (
        ["1", "2", "4"] * 3  # ซูม 3 รอบ
        + ["1", "4"] * 2  # รอบ 4-5 เลิกซูม (อาจารย์/คนนอกรายชื่อ)
        + ["1", "2", "4"]  # จำนวนหน้าเปลี่ยน ซูมใหม่
    )


def test_unknown_repeat_resets_when_another_uncertain_kind_appears():
    faces_at = {"1": [face(250, 250)]}
    results_at = {"1": [UNKNOWN]}
    patrol, clock, ptz, *_, log = build(faces_at=faces_at, results_at=results_at)
    seen = {"1": 0}

    def on_goto(token):
        if token == "1":
            seen["1"] += 1
            if seen["1"] == 5:
                results_at["1"] = [REVIEW]

    ptz.on_goto = on_goto
    run(patrol, clock, lambda: len(gotos(log)) >= 14)
    assert gotos(log)[:14] == ["1", "2", "4"] * 3 + ["1", "4"] + ["1", "2", "4"]


def test_after_checkin_until_goes_rest_and_stays():
    until = T0 + timedelta(seconds=60)
    patrol, clock, *_, api, log = build(
        faces_at={"1": [face(250, 250)], "9": [face(500, 500)]},
        results_at={"1": [REVIEW]},
        checkin_until=until,
    )
    run(patrol, clock, lambda: clock() >= T0 + timedelta(seconds=300))
    after = [e[1] for e in log if e[0] == "goto" and e[2] >= until]
    assert after == ["9"]  # ไป preset พักครั้งเดียวแล้วอยู่ตรงนั้น
    assert patrol.phase == "rest"
    rest = [p["at"] for p in api.posts if p["preset"] == "9"]
    gaps = [(b - a).total_seconds() for a, b in itertools.pairwise(rest)]
    assert len(rest) > 150
    assert all(0.9 <= g <= 1.3 for g in gaps)  # ราว 1 ภาพ/วิ


def test_visit_goes_to_zone_then_back_to_rest():
    patrol, clock, *_, api, log = build(
        faces_at={"9": [face(500, 500)], "5": [face(500, 300)]},
        checkin_until=T0,  # เลยเกณฑ์ขาดแล้ว
    )
    # โพสต์ที่ 3 ที่ preset พักได้ visit: โซนซูมของคนที่ยังนอกห้อง + preset ที่ไม่มีในโซน
    api.visits[3] = ["5", "77"]
    run(patrol, clock, lambda: clock() >= T0 + timedelta(seconds=40))
    assert gotos(log) == ["9", "5", "9"]
    presets = [p["preset"] for p in api.posts]
    first_5 = presets.index("5")
    assert presets[:first_5] == ["9"] * 3
    visited = presets[first_5:]
    back = visited.index("9")
    assert back >= 3  # วิเคราะห์ที่จุดเยี่ยมอย่างน้อย 3 เฟรม
    assert set(visited[back:]) == {"9"}


def test_visit_during_patrol_is_ignored():
    patrol, clock, *_, api, log = build(
        faces_at={"1": [face(250, 250)]}, results_at={"1": [SETTLED]}
    )
    api.visits = {n: ["5"] for n in range(1, 50)}
    run(patrol, clock, lambda: len(gotos(log)) >= 4)
    assert gotos(log)[:4] == ["1", "4", "1", "4"]


def test_ptz_error_keeps_analyzing_current_view(caplog):
    patrol, clock, ptz, *_, _api, log = build(
        faces_at={"1": [face(250, 250)], "4": [face(500, 250)]},
        results_at={"1": [SETTLED], "4": [SETTLED]},
    )
    ptz.fail = {"4"}
    with caplog.at_level(logging.WARNING, logger="camera"):
        run(patrol, clock, lambda: gotos(log).count("4") >= 2)
    assert gotos(log)[:3] == ["1", "4", "4"]  # รอบถัดไปลองสั่งใหม่
    i_fail = next(i for i, e in enumerate(log) if e[0] == "goto" and e[1] == "4")
    i_retry = next(i for i, e in enumerate(log) if i > i_fail and e[0] == "goto")
    between = [e for e in log[i_fail + 1 : i_retry] if e[0] == "post"]
    # ยังเช็คชื่อมุมปัจจุบันต่อ แต่ไม่รู้มุมแล้ว (กล้องอาจขยับไปบ้าง) จึงไม่ติด preset เดิม
    assert [e[1] for e in between] == [None]
    messages = " ".join(r.getMessage() for r in caplog.records)
    assert "preset 4" in messages
    assert "http" not in messages


def test_ptz_error_at_start_sends_unknown_preset():
    patrol, clock, ptz, *_, api, _log = build(faces_at={None: [face(250, 250)]})
    ptz.fail = {"1"}
    run(patrol, clock, lambda: len(api.posts) >= 1)
    assert api.posts[0]["preset"] is None


def test_close_returns_to_rest_preset():
    patrol, clock, _ptz, *_, log = build(
        faces_at={"1": [face(250, 250)]}, results_at={"1": [REVIEW]}
    )
    run(patrol, clock, lambda: "2" in gotos(log))
    patrol.close()
    assert gotos(log)[-1] == "9"


def test_close_never_raises():
    patrol, _clock, ptz, *_, log = build()
    ptz.fail = {"9"}
    patrol.close()  # ไม่ raise
    assert gotos(log) == ["9"]

    release = threading.Event()
    hung, *_ = build(settings=PatrolSettings(close_timeout_s=0.01))

    def hang(token):
        release.wait(5)

    hung.ptz = type("Hung", (), {"goto": staticmethod(hang)})()
    hung.close()  # กล้องไม่ตอบ ก็ต้องกลับมาภายในเวลาที่ตั้ง
    release.set()


def test_ptz_error_drops_stale_preset_and_decide_only():
    # หน้าเล็กในกรอบซูมของโซน 1: ปกติติด decideOnly แต่หลังสั่งกล้องพังไม่รู้มุม ต้องไม่ติด
    patrol, clock, ptz, *_, api, log = build(
        faces_at={"1": [face(250, 250, 50)]}, results_at={"1": [SETTLED]}
    )
    ptz.fail = {"4"}
    run(patrol, clock, lambda: gotos(log).count("4") >= 2)
    i_fail = next(i for i, p in enumerate(api.posts) if p["preset"] is None)
    assert api.posts[i_fail - 1]["preset"] == "1"
    assert api.posts[i_fail - 1]["faces"][0]["decideOnly"] is True
    assert api.posts[i_fail]["faces"][0]["decideOnly"] is False


def test_rest_preset_null_falls_back_to_first_zone_wide():
    patrol, clock, *_, api, log = build(
        faces_at={"1": [face(500, 800)], "5": [face(500, 300)]}, checkin_until=T0, rest=None
    )
    api.visits[3] = ["5"]
    run(patrol, clock, lambda: clock() >= T0 + timedelta(seconds=30))
    # พักที่มุมกว้างโซนแรก เยี่ยมแล้วกลับมาที่เดิม
    assert gotos(log) == ["1", "5", "1"]
    assert api.posts[-1]["preset"] == "1"
    patrol.close()
    assert gotos(log)[-1] == "1"


def test_close_without_rest_preset_goes_to_first_zone():
    patrol, clock, *_, log = build(
        faces_at={"1": [face(250, 250)]}, results_at={"1": [REVIEW]}, rest=None
    )
    run(patrol, clock, lambda: "2" in gotos(log))
    patrol.close()
    assert gotos(log)[-1] == "1"


def test_far_face_in_rect_sent_decide_only_and_triggers_zoom():
    # 30 px ต่ำกว่าเกณฑ์บันทึก (40) แต่อยู่ในกรอบ 2: ส่งไปตัดสินซูมอย่างเดียว
    # 30 px นอกทุกกรอบ: ไม่ส่ง
    patrol, clock, *_, api, log = build(
        faces_at={"1": [face(250, 250, 30), face(250, 800, 30), face(600, 800)]},
        results_at={"1": [UNKNOWN, SETTLED]},
    )
    run(patrol, clock, lambda: "4" in gotos(log))
    assert gotos(log)[:3] == ["1", "2", "4"]
    wide = [p for p in api.posts if p["preset"] == "1"]
    for p in wide:
        assert [f["bbox"][0] for f in p["faces"]] == [235, 560]
        assert [f["decideOnly"] for f in p["faces"]] == [True, False]
        assert p["skippedSmall"] == 1


def test_far_face_not_sent_on_zoom_rest_or_visit_views():
    patrol, clock, *_, api, log = build(
        faces_at={"1": [face(250, 250, 30)], "2": [face(500, 500, 30), face(300, 300)]},
        results_at={"1": [REVIEW]},
    )
    run(patrol, clock, lambda: "4" in gotos(log))
    zoom = [p for p in api.posts if p["preset"] == "2"]
    assert zoom
    assert all(len(p["faces"]) == 1 and p["faces"][0]["bbox"][0] == 260 for p in zoom)

    patrol, clock, *_, api, log = build(
        faces_at={"9": [face(250, 250, 30)], "1": [face(250, 250, 30)]}, checkin_until=T0
    )
    api.visits[2] = ["1"]  # เยี่ยมมุมกว้างโซน 1 ก็ไม่เก็บหน้าไกล
    run(patrol, clock, lambda: clock() >= T0 + timedelta(seconds=20))
    assert "1" in gotos(log)
    assert all(p["faces"] == [] for p in api.posts)


def test_absent_null_patrols_whole_session():
    patrol, clock, *_, api, log = build(
        faces_at={"1": [face(250, 250)], "4": [face(500, 250)]},
        results_at={"1": [SETTLED], "4": [SETTLED]},
        checkin_until=None,
    )
    api.visits = {n: ["9"] for n in range(1, 10_000)}
    end = T0 + timedelta(hours=1)
    run(patrol, clock, lambda: clock() >= end)
    assert "9" not in gotos(log)
    assert patrol.phase == "patrol"
    late = [e for e in log if e[0] == "goto" and e[2] >= end - timedelta(seconds=30)]
    assert late  # ยังหมุนอยู่ตอนท้ายคาบ


def test_patrol_needs_zones():
    clock = Clock()
    log: list = []
    ptz = FakePtz(clock, log)
    with pytest.raises(ValueError):
        Patrol(
            ptz,
            FakeCamera(ptz, {}),
            FakeApi(clock, log, {}),
            clock,
            PatrolSettings(),
            session(zones=()),
        )


def test_settings_from_env(monkeypatch):
    monkeypatch.setenv("SETTLE_EXTRA_S", "0.8")
    monkeypatch.setenv("DWELL_MAX_S", "6")
    monkeypatch.setenv("DECIDE_ONLY_MAX_PX", "72")
    s = PatrolSettings.from_env(liveness_min_px=40)
    assert (s.settle_extra_s, s.dwell_max_s, s.decide_only_max_px) == (0.8, 6.0, 72)
    assert (s.dwell_min_frames, s.result_wait_s, s.unknown_repeat_max) == (3, 3.0, 3)
    assert s.liveness_min_px == 40
    assert (s.record_min_px, s.detect_min_px) == (40, 24)
    monkeypatch.setenv("DETECT_MIN_FACE_PX", "36")
    monkeypatch.setenv("PATROL_DETECT_MIN_PX", "20")
    s = PatrolSettings.from_env()
    assert (s.record_min_px, s.detect_min_px) == (36, 20)
    monkeypatch.delenv("SETTLE_EXTRA_S")
    monkeypatch.delenv("DWELL_MAX_S")
    monkeypatch.delenv("DECIDE_ONLY_MAX_PX")
    s = PatrolSettings.from_env()
    assert (s.settle_extra_s, s.dwell_max_s, s.decide_only_max_px) == (0.5, 8.0, 60)


def test_rest_and_visit_views_get_no_decide_only():
    # 50 px อยู่ในกรอบซูมของโซน 1 และ 2 แต่เป็นมุมพัก/มุมเยี่ยม: คนสาย/คนกลับเข้าห้องต้องบันทึกได้ตามปกติ
    patrol, clock, *_, api, log = build(
        faces_at={"1": [face(250, 250, 50)], "4": [face(500, 250, 50)]},
        checkin_until=T0,
        rest=None,  # พักที่มุมกว้างโซน 1
    )
    api.visits[3] = ["4"]  # เยี่ยมมุมกว้างโซน 2
    run(patrol, clock, lambda: clock() >= T0 + timedelta(seconds=30))
    assert gotos(log) == ["1", "4", "1"]
    assert {p["preset"] for p in api.posts} == {"1", "4"}
    for p in api.posts:
        assert len(p["faces"]) == 1  # ไม่ตัดทิ้ง (ใหญ่กว่าเกณฑ์บันทึก 40)
        assert p["faces"][0]["decideOnly"] is False


# ---- ช่วงเฝ้าประตูก่อนเวลาสาย (door_until) ----


def test_door_until_stays_at_rest_preset_then_patrols():
    door = T0 + timedelta(seconds=60)
    patrol, clock, *_, api, log = build(
        faces_at={"9": [face(500, 500)], "1": [face(250, 250)]},
        results_at={"1": [SETTLED]},
        door_until=door,
    )
    assert patrol.phase == "door"
    run(patrol, clock, lambda: clock() >= door - timedelta(seconds=1))
    assert gotos(log) == ["9"]
    assert patrol.phase == "door"
    rest = [p["at"] for p in api.posts if p["preset"] == "9"]
    # ไม่เว้น 1 วิแบบช่วงพัก: วิเคราะห์ถี่ที่สุดที่ทำได้
    assert len(rest) > 100
    run(patrol, clock, lambda: len(gotos(log)) >= 3)
    assert gotos(log)[:3] == ["9", "1", "4"]
    assert patrol.phase == "patrol"


def test_door_until_after_checkin_until_skips_patrol():
    patrol, clock, *_, log = build(
        faces_at={"9": [face(500, 500)]},
        door_until=T0 + timedelta(seconds=120),
        checkin_until=T0 + timedelta(seconds=60),
    )
    run(patrol, clock, lambda: clock() >= T0 + timedelta(seconds=300))
    assert gotos(log) == ["9"]
    assert patrol.phase == "rest"


def test_started_after_door_until_patrols():
    patrol, clock, *_, log = build(
        faces_at={"1": [face(250, 250)]}, results_at={"1": [SETTLED]}, door_until=T0
    )
    assert patrol.phase == "patrol"
    run(patrol, clock, lambda: len(gotos(log)) >= 1)
    assert gotos(log)[0] == "1"


def test_visit_during_door_returns_to_door():
    patrol, clock, *_, api, log = build(
        faces_at={"9": [face(500, 500)], "5": [face(500, 300)]},
        door_until=T0 + timedelta(seconds=300),
    )
    api.visits[3] = ["5"]
    run(patrol, clock, lambda: clock() >= T0 + timedelta(seconds=40))
    assert gotos(log) == ["9", "5", "9"]
    assert patrol.phase == "door"


def test_door_backs_off_when_api_busy():
    patrol, clock, *_, api, _log = build(
        faces_at={"9": [face(500, 500)]}, door_until=T0 + timedelta(seconds=300)
    )
    api.busy = True
    run(patrol, clock, lambda: clock() >= T0 + timedelta(seconds=30))
    gaps = [(b["at"] - a["at"]).total_seconds() for a, b in itertools.pairwise(api.posts)]
    assert gaps and min(gaps[1:]) >= 0.5  # API ยุ่ง เว้น BUSY_S ไม่ยิงรัว
