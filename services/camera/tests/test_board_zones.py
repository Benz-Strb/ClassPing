import pytest

from camera.board.zones import (
    FaceResult,
    Rect,
    Zone,
    ZoomPreset,
    faces_in_rect,
    is_uncertain,
    mark_flags,
    parse_zones,
)

ZONE = Zone(
    "ซ้าย",
    "1",
    (
        ZoomPreset("หลังซ้าย", "2", Rect(0, 0, 0.5, 0.5)),
        ZoomPreset("หลังขวา", "3", Rect(0.5, 0, 1, 0.5)),
    ),
)


def face(cx: float, cy: float, size: float = 30) -> dict:
    half = size / 2
    return {"bbox": [cx - half, cy - half, cx + half, cy + half], "liveness": None}


def result(*faces: dict) -> dict:
    return {"width": 1000, "height": 800, "skippedSmall": 0, "faces": list(faces)}


def test_faces_in_rect_uses_face_centre():
    faces = [face(100, 100), face(490, 390, 40), face(510, 100, 60), face(100, 700)]
    # กรอบ (0,0)-(0.5,0.5) ของภาพ 1000x800 = (0,0)-(500,400) หน้าที่ 3 ล้นเข้ามาแต่จุดกลางอยู่นอก
    assert faces_in_rect(faces, Rect(0, 0, 0.5, 0.5), 1000, 800) == [0, 1]


def test_small_faces_in_rect_marked_decide_only():
    marked = mark_flags(
        result(face(100, 100, 40), face(200, 100, 80), face(100, 700, 40)),
        ZONE,
        decide_only_max_px=60,
        liveness_min_px=50,
    )
    flags = [(f["decideOnly"], f["smallFace"]) for f in marked["faces"]]
    # เล็กในกรอบ = decideOnly · ใหญ่พอ หรืออยู่นอกทุกกรอบ = บันทึกปกติ
    assert flags == [(True, True), (False, False), (False, True)]


def test_mark_flags_does_not_touch_input():
    original = result(face(100, 100, 40))
    mark_flags(original, ZONE, decide_only_max_px=60, liveness_min_px=50)
    assert "decideOnly" not in original["faces"][0]


def test_zoom_view_gets_no_decide_only():
    marked = mark_flags(result(face(100, 100, 40)), None, decide_only_max_px=60, liveness_min_px=50)
    assert marked["faces"][0]["decideOnly"] is False
    assert marked["faces"][0]["smallFace"] is True


def test_liveness_off_never_small_face():
    # ปิดโมเดล liveness: ไม่ได้ตรวจเพราะปิด ไม่ใช่เพราะหน้าเล็ก
    marked = mark_flags(result(face(100, 100, 20)), ZONE, decide_only_max_px=60)
    assert marked["faces"][0]["smallFace"] is False


@pytest.mark.parametrize(
    ("kind", "settled", "liveness", "small", "expected"),
    [
        ("match", True, "live", False, False),
        ("match", True, "unchecked", False, False),  # liveness ไม่ได้ตรวจอย่างเดียวไม่นับ
        ("match", False, "live", False, True),  # ยังมีรอบนอกห้อง/ยังไม่มีแถวมา
        ("review", False, "live", False, True),
        ("unknown", False, "unchecked", False, True),
        ("match", True, "spoof", False, True),
        ("match", True, "live", True, True),  # บอร์ดติดป้ายหน้าเล็กเกินตรวจ liveness
    ],
)
def test_is_uncertain(kind, settled, liveness, small, expected):
    assert is_uncertain(FaceResult(kind, settled, liveness), small) is expected


def test_parse_zones_from_api():
    zones = parse_zones(
        [
            {
                "name": "ซ้าย",
                "widePreset": "1",
                "zooms": [
                    {"name": "หลัง", "preset": "2", "rect": {"x1": 0, "y1": 0, "x2": 0.5, "y2": 1}}
                ],
            },
            {"name": "ขวา", "widePreset": "3", "zooms": []},
        ]
    )
    assert zones == (
        Zone("ซ้าย", "1", (ZoomPreset("หลัง", "2", Rect(0, 0, 0.5, 1)),)),
        Zone("ขวา", "3", ()),
    )
    assert parse_zones(None) == ()
