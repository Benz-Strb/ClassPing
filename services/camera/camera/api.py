from dataclasses import dataclass
from datetime import datetime

import httpx

from camera.board.zones import Zone, parse_zones

TIMEOUT_SECONDS = 10
# กล้องประตูให้ API ตรวจหน้าได้สูงสุด 3 รูป รูปละไม่เกิน 10 วิ เผื่อเวลาอัปโหลดและบันทึก
DOOR_TIMEOUT_SECONDS = 60


class BadToken(Exception):
    """token กล้องผิด รันต่อไปก็ไม่มีประโยชน์"""


class ApiDown(Exception):
    """ต่อ API ไม่ได้หรือ API มีปัญหา รอแล้วลองใหม่"""


@dataclass(frozen=True)
class Stream:
    """ที่ส่งวิดีโอดูสด/อัดเก็บ url มี token ส่งวิดีโออายุสั้นจาก API ห้าม log ตรง ๆ"""

    url: str
    fps: int
    bitrate_kbps: int


@dataclass(frozen=True)
class Session:
    id: str
    course: str
    ends_at: datetime
    fps: float
    stream: Stream | None = None
    # False = กล้องภาพรวม ส่งแค่วิดีโอ ไม่ส่งภาพเช็คชื่อ (API เก่าไม่มีฟิลด์นี้ = เช็คชื่อ)
    checkin: bool = True
    # บอร์ดหมุนโซน: หมุนถึง checkin_until (None = ทั้งคาบ) แล้วพักที่ rest_preset
    # API เก่าหรือกล้องที่ไม่ได้ตั้งโซน = ไม่มีโซน
    checkin_until: datetime | None = None
    zones: tuple[Zone, ...] = ()
    rest_preset: str | None = None
    # ก่อนเวลานี้ (เวลาสาย) อยู่ที่ rest_preset (ประตู) ไม่หมุน None = ไม่มีช่วงนี้
    door_until: datetime | None = None


class CameraApi:
    def __init__(self, base_url: str, token: str, transport: httpx.BaseTransport | None = None):
        self._client = httpx.Client(
            base_url=base_url.rstrip("/"),
            headers={"X-Camera-Token": token},
            timeout=TIMEOUT_SECONDS,
            transport=transport,
        )

    def session(self) -> Session | None:
        data = self._request("GET", "/camera/session").json()["data"]
        current = data["session"]
        if current is None:
            return None
        stream = data.get("stream")
        return Session(
            id=current["id"],
            course=f"{current['courseCode']} {current['courseName']}".strip(),
            ends_at=datetime.fromisoformat(current["endsAt"]),
            fps=float(data["fps"]),
            stream=Stream(
                url=stream["url"],
                fps=int(stream["fps"]),
                bitrate_kbps=int(stream["bitrateKbps"]),
            )
            if stream
            else None,
            checkin=bool(data.get("checkin", True)),
            checkin_until=datetime.fromisoformat(data["checkinUntil"])
            if data.get("checkinUntil")
            else None,
            zones=parse_zones(data.get("zones")),
            rest_preset=data.get("restPreset") or None,
            door_until=datetime.fromisoformat(data["doorUntil"]) if data.get("doorUntil") else None,
        )

    def send(self, frame: bytes) -> str:
        """คืน queued, busy (คิวเต็ม ข้ามภาพนี้) หรือ no_session (คาบจบแล้ว)"""
        res = self._request(
            "POST", "/camera/frames", files={"image": ("frame.jpg", frame, "image/jpeg")}
        )
        return {409: "no_session", 429: "busy"}.get(res.status_code, "queued")

    def door(
        self,
        direction: str,
        images: list[bytes],
        at: datetime | None = None,
        crossing_id: str | None = None,
    ) -> str | None:
        """ส่งการข้ามเส้นที่ประตู คืนผลรอบนอกห้อง (trip) หรือ None ถ้าไม่มีคาบ/ทิศเข้า

        at = เวลาที่เห็นข้ามเส้น API ใช้แทนเวลาที่ได้รับ (ส่งช้าเพราะเน็ตหลุดได้ไม่เกิน 10 นาที)
        crossing_id = เลขเดิมทุกครั้งที่ส่งซ้ำ API จะได้ไม่จดซ้ำ
        """
        data = {"direction": direction}
        if at is not None:
            data["at"] = at.isoformat()
        if crossing_id is not None:
            data["crossingId"] = crossing_id
        res = self._request(
            "POST",
            "/camera/door",
            data=data,
            files=[("images", ("crop.jpg", image, "image/jpeg")) for image in images],
            timeout=DOOR_TIMEOUT_SECONDS,
        )
        if res.status_code == 409:
            return None
        if res.status_code == 429:
            raise ApiDown("API ตอบว่ายุ่งอยู่")
        return res.json()["data"]["trip"]

    def _request(self, method: str, path: str, **kwargs) -> httpx.Response:
        try:
            res = self._client.request(method, path, **kwargs)
        except httpx.HTTPError as error:
            raise ApiDown(f"ต่อ API ไม่ได้: {error}") from None
        if res.status_code == 401:
            raise BadToken("token กล้องไม่ถูกต้อง")
        if res.status_code >= 500:
            raise ApiDown(f"API ตอบ {res.status_code}")
        if res.status_code >= 400 and res.status_code not in (409, 429):
            raise ApiDown(f"API ตอบ {res.status_code}: {res.text[:200]}")
        return res
