"""โซนของกล้องหมุน: กรอบซูมบนภาพมุมกว้าง ป้ายต่อหน้า และการตัดสินว่าหน้าไหนยังไม่มั่นใจ"""

from dataclasses import dataclass

from camera.board.analyze import face_size


@dataclass(frozen=True)
class Rect:
    """สัดส่วน 0-1 บนภาพมุมกว้างของโซน"""

    x1: float
    y1: float
    x2: float
    y2: float


@dataclass(frozen=True)
class ZoomPreset:
    name: str
    preset: str
    rect: Rect


@dataclass(frozen=True)
class Zone:
    name: str
    wide_preset: str
    zooms: tuple[ZoomPreset, ...] = ()


@dataclass(frozen=True)
class FaceResult:
    """ผลรายหน้าที่ API ตอบกลับ (GET /camera/results) ตามลำดับหน้าที่ส่งไป"""

    kind: str  # match | review | unknown
    settled: bool  # มีแถวมา/สายแล้ว และไม่มีรอบนอกห้องเปิด
    liveness: str  # live | spoof | unchecked


def parse_zones(raw: list | None) -> tuple[Zone, ...]:
    """แปลงโซนจาก GET /camera/session (API เก่าไม่มีฟิลด์นี้ = ไม่มีโซน)"""
    return tuple(
        Zone(
            name=z["name"],
            wide_preset=z["widePreset"],
            zooms=tuple(
                ZoomPreset(
                    name=p["name"],
                    preset=p["preset"],
                    rect=Rect(
                        float(p["rect"]["x1"]),
                        float(p["rect"]["y1"]),
                        float(p["rect"]["x2"]),
                        float(p["rect"]["y2"]),
                    ),
                )
                for p in z.get("zooms") or []
            ),
        )
        for z in raw or []
    )


def faces_in_rect(faces: list[dict], rect: Rect, frame_w: float, frame_h: float) -> list[int]:
    """ลำดับของหน้าที่จุดกลางกรอบหน้าอยู่ในกรอบซูม"""
    out = []
    for i, f in enumerate(faces):
        x1, y1, x2, y2 = f["bbox"]
        cx, cy = (x1 + x2) / 2 / frame_w, (y1 + y2) / 2 / frame_h
        if rect.x1 <= cx <= rect.x2 and rect.y1 <= cy <= rect.y2:
            out.append(i)
    return out


def mark_flags(
    result: dict,
    zone: Zone | None,
    decide_only_max_px: float,
    liveness_min_px: float | None = None,
) -> dict:
    """ใส่ป้าย decideOnly / smallFace ให้ทุกหน้า คืน result ใหม่ (ไม่แก้ของเดิม)

    zone = โซนของภาพมุมกว้างนี้ (None = มุมซูมหรือไม่รู้มุม ไม่มี decideOnly)
    decideOnly: หน้าอยู่ในกรอบซูมของโซนและเล็กกว่า decide_only_max_px ใช้ตัดสินซูมอย่างเดียว
    smallFace: หน้าเล็กกว่าเกณฑ์ตรวจ liveness ของตัววิเคราะห์ (liveness_min_px None = ปิด liveness
    ไม่นับว่าหน้าเล็ก)
    """
    faces = result["faces"]
    in_zoom: set[int] = set()
    if zone is not None:
        for zoom in zone.zooms:
            in_zoom.update(faces_in_rect(faces, zoom.rect, result["width"], result["height"]))
    marked = []
    for i, f in enumerate(faces):
        size = face_size(f["bbox"])
        marked.append(
            {
                **f,
                "decideOnly": i in in_zoom and size < decide_only_max_px,
                "smallFace": liveness_min_px is not None and size < liveness_min_px,
            }
        )
    return {**result, "faces": marked}


def is_uncertain(result: FaceResult, small_face: bool) -> bool:
    """หน้าที่ยังไม่มั่นใจ ต้องซูมดู · liveness ไม่ได้ตรวจ (ปิดโมเดล) อย่างเดียวไม่นับ"""
    if result.kind != "match" or result.liveness == "spoof" or small_face:
        return True
    return not result.settled
