"""สั่งกล้อง PTZ (TP-Link VIGI C540V) ผ่าน ONVIF: ไป preset, ดูตำแหน่ง, รอให้นิ่ง"""

import base64
import hashlib
import os
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from urllib.parse import unquote, urlparse
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape

import httpx

PORT = 2020
STILL_S = 0.6  # ตำแหน่งต้องไม่เปลี่ยนนานเท่านี้ถึงนับว่านิ่ง
POLL_S = 0.1
HTTP_TIMEOUT = httpx.Timeout(4.0, connect=2.0)

NS_PTZ = "http://www.onvif.org/ver20/ptz/wsdl"
NS_SCHEMA = "http://www.onvif.org/ver10/schema"


class PtzError(Exception):
    """ข้อความต้องไม่มีรหัสผ่าน"""


@dataclass(frozen=True)
class Preset:
    token: str
    name: str


def _env(user: str, password: str, body: str) -> str:
    nonce = os.urandom(16)
    created = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    digest = base64.b64encode(
        hashlib.sha1(nonce + created.encode() + password.encode()).digest()
    ).decode()
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">'
        '<s:Header><Security xmlns="http://docs.oasis-open.org/wss/2004/01/'
        'oasis-200401-wss-wssecurity-secext-1.0.xsd"><UsernameToken>'
        f"<Username>{escape(user)}</Username>"
        '<Password Type="http://docs.oasis-open.org/wss/2004/01/'
        f'oasis-200401-wss-username-token-profile-1.0#PasswordDigest">{digest}</Password>'
        f"<Nonce>{base64.b64encode(nonce).decode()}</Nonce>"
        '<Created xmlns="http://docs.oasis-open.org/wss/2004/01/'
        f'oasis-200401-wss-wssecurity-utility-1.0.xsd">{created}</Created>'
        f"</UsernameToken></Security></s:Header><s:Body>{body}</s:Body></s:Envelope>"
    )


class OnvifPtz:
    def __init__(
        self,
        host: str,
        user: str,
        password: str,
        port: int = PORT,
        profile: str = "profile_1",
        transport: httpx.BaseTransport | None = None,
        now: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ):
        self.host = host
        self.user = user
        self.port = port
        self.profile = profile
        self._password = password
        self._now = now
        self._sleep = sleep
        self._http = httpx.Client(transport=transport, timeout=HTTP_TIMEOUT)

    def close(self) -> None:
        self._http.close()

    def __repr__(self) -> str:
        return f"OnvifPtz({self.user}@{self.host}:{self.port})"

    def _call(self, op: str, inner: str = "") -> ET.Element:
        body = f'<tptz:{op} xmlns:tptz="{NS_PTZ}" xmlns:tt="{NS_SCHEMA}">{inner}</tptz:{op}>'
        url = f"http://{self.host}:{self.port}/onvif/service"
        try:
            res = self._http.post(
                url,
                content=_env(self.user, self._password, body).encode(),
                headers={"Content-Type": "application/soap+xml; charset=utf-8"},
            )
        except (httpx.HTTPError, httpx.InvalidURL) as e:
            raise PtzError(f"{op}: ต่อกล้องไม่ได้ ({type(e).__name__})") from None
        try:
            root = ET.fromstring(res.content)
        except ET.ParseError:
            raise PtzError(f"{op}: กล้องตอบไม่ใช่ XML (HTTP {res.status_code})") from None
        fault = root.find(".//{*}Fault")
        if fault is not None or res.status_code >= 400:
            text = fault.find(".//{*}Text") if fault is not None else None
            why = text.text if text is not None and text.text else f"HTTP {res.status_code}"
            raise PtzError(f"{op}: {why}")
        return root

    def presets(self) -> list[Preset]:
        root = self._call(
            "GetPresets", f"<tptz:ProfileToken>{escape(self.profile)}</tptz:ProfileToken>"
        )
        out = []
        for p in root.iter(f"{{{NS_PTZ}}}Preset"):
            name = p.find(f"{{{NS_SCHEMA}}}Name")
            out.append(Preset(p.get("token", ""), (name.text or "") if name is not None else ""))
        return out

    def goto(self, token: str) -> None:
        self._call(
            "GotoPreset",
            f"<tptz:ProfileToken>{escape(self.profile)}</tptz:ProfileToken>"
            f"<tptz:PresetToken>{escape(token)}</tptz:PresetToken>",
        )

    def set_preset(self, token: str | None, name: str) -> str:
        """ตั้ง preset จากตำแหน่งปัจจุบัน ถ้าไม่ส่ง token จะได้ token ใหม่"""
        inner = (
            f"<tptz:ProfileToken>{escape(self.profile)}</tptz:ProfileToken>"
            f"<tptz:PresetName>{escape(name)}</tptz:PresetName>"
        )
        if token is not None:
            inner += f"<tptz:PresetToken>{escape(token)}</tptz:PresetToken>"
        root = self._call("SetPreset", inner)
        got = root.find(f".//{{{NS_PTZ}}}PresetToken")
        if got is None or not got.text:
            raise PtzError("SetPreset: กล้องไม่ส่ง token กลับมา")
        return got.text

    def stop(self) -> None:
        self._call(
            "Stop",
            f"<tptz:ProfileToken>{escape(self.profile)}</tptz:ProfileToken>"
            "<tptz:PanTilt>true</tptz:PanTilt><tptz:Zoom>true</tptz:Zoom>",
        )

    def _status(self) -> ET.Element:
        root = self._call(
            "GetStatus", f"<tptz:ProfileToken>{escape(self.profile)}</tptz:ProfileToken>"
        )
        st = root.find(f".//{{{NS_PTZ}}}PTZStatus")
        if st is None:
            raise PtzError("GetStatus: ไม่มี PTZStatus")
        return st

    def is_idle(self) -> bool | None:
        """True/False จาก MoveStatus ของ PanTilt, None ถ้ากล้องไม่รายงาน"""
        move = self._status().find(f"{{{NS_SCHEMA}}}MoveStatus/{{{NS_SCHEMA}}}PanTilt")
        value = (move.text or "").strip().upper() if move is not None else ""
        if value == "IDLE":
            return True
        if value == "MOVING":
            return False
        return None

    def _position(self) -> tuple[str | None, str | None, str | None] | None:
        """None ถ้ากล้องไม่ส่งตำแหน่งมาเลย"""
        pos = self._status().find(f"{{{NS_SCHEMA}}}Position")
        if pos is None:
            return None
        pt = pos.find(f"{{{NS_SCHEMA}}}PanTilt")
        zoom = pos.find(f"{{{NS_SCHEMA}}}Zoom")
        got = (
            pt.get("x") if pt is not None else None,
            pt.get("y") if pt is not None else None,
            zoom.get("x") if zoom is not None else None,
        )
        return None if got == (None, None, None) else got

    def wait_settled(self, timeout_s: float, extra_s: float) -> bool:
        """รอจนตำแหน่ง (pan/tilt/zoom) ไม่เปลี่ยน STILL_S แล้วรอเพิ่ม extra_s

        Zoom MoveStatus ของกล้องรุ่นนี้เป็น UNKNOWN เสมอ จึงดูจากตำแหน่งแทน
        ไม่มีตำแหน่งหรืออ่านไม่ได้ถือว่ายังไม่นิ่ง และไม่เริ่ม poll ใหม่เมื่อหมดเวลา
        """
        start = self._now()
        last = None
        still_since = 0.0
        while self._now() - start < timeout_s:
            try:
                pos = self._position()
            except PtzError:
                pos = None
            now = self._now()
            if pos is None:
                last = None
            elif pos != last:
                last = pos
                still_since = now
            elif now - still_since >= STILL_S:
                self._sleep(extra_s)
                return True
            self._sleep(POLL_S)
        return False


def from_rtsp_url(url: str) -> OnvifPtz:
    u = urlparse(url)
    if not u.hostname or not u.username:
        raise PtzError("RTSP URL ไม่มี host หรือ user")
    return OnvifPtz(u.hostname, unquote(u.username), unquote(u.password or ""), port=PORT)
