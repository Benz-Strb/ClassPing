import base64
import hashlib
import re
from xml.etree import ElementTree as ET

import httpx
import pytest

from camera.board.onvif import OnvifPtz, Preset, PtzError, from_rtsp_url

PASSWORD = "s3cret-pw"
NS = (
    'xmlns:SOAP-ENV="http://www.w3.org/2003/05/soap-envelope" '
    'xmlns:tptz="http://www.onvif.org/ver20/ptz/wsdl" '
    'xmlns:tt="http://www.onvif.org/ver10/schema"'
)


def envelope(body: str) -> str:
    return f'<?xml version="1.0"?><SOAP-ENV:Envelope {NS}><SOAP-ENV:Body>{body}</SOAP-ENV:Body></SOAP-ENV:Envelope>'


PRESETS = envelope(
    "<tptz:GetPresetsResponse>"
    '<tptz:Preset token="1"><tt:Name>wide</tt:Name><tt:PTZPosition>'
    '<tt:PanTilt x="0.1" y="0.2"></tt:PanTilt></tt:PTZPosition></tptz:Preset>'
    '<tptz:Preset token="2"><tt:Name>back-zoom</tt:Name></tptz:Preset>'
    "</tptz:GetPresetsResponse>"
)
NO_PRESETS = envelope("<tptz:GetPresetsResponse></tptz:GetPresetsResponse>")
EMPTY_GOTO = envelope("<tptz:GotoPresetResponse></tptz:GotoPresetResponse>")


def status(pan="0.033301", tilt="0.791941", zoom="0.000000", move="IDLE") -> str:
    move_xml = f"<tt:PanTilt>{move}</tt:PanTilt>" if move else ""
    return envelope(
        "<tptz:GetStatusResponse><tptz:PTZStatus><tt:Position>"
        f'<tt:PanTilt space="http://www.onvif.org/ver10/tptz/PanTiltSpaces/PositionGenericSpace" '
        f'x="{pan}" y="{tilt}"></tt:PanTilt><tt:Zoom x="{zoom}"></tt:Zoom></tt:Position>'
        f"<tt:MoveStatus>{move_xml}<tt:Zoom>UNKNOWN</tt:Zoom></tt:MoveStatus>"
        "<tt:UtcTime>2026-11-26T04:15:08Z</tt:UtcTime></tptz:PTZStatus></tptz:GetStatusResponse>"
    )


FAULT = envelope(
    "<SOAP-ENV:Fault><SOAP-ENV:Code><SOAP-ENV:Value>SOAP-ENV:Sender</SOAP-ENV:Value>"
    "</SOAP-ENV:Code><SOAP-ENV:Reason><SOAP-ENV:Text>Sender not authorized</SOAP-ENV:Text>"
    "</SOAP-ENV:Reason></SOAP-ENV:Fault>"
)


def make(handler, **kw) -> tuple[OnvifPtz, list[httpx.Request]]:
    seen: list[httpx.Request] = []

    def wrapped(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        return handler(req)

    cam = OnvifPtz("10.0.0.5", "admin", PASSWORD, transport=httpx.MockTransport(wrapped), **kw)
    return cam, seen


def reply(xml: str, code: int = 200):
    return lambda req: httpx.Response(code, text=xml)


def test_presets_parsed():
    cam, seen = make(reply(PRESETS))
    assert cam.presets() == [Preset("1", "wide"), Preset("2", "back-zoom")]
    assert str(seen[0].url) == "http://10.0.0.5:2020/onvif/service"


def test_presets_empty():
    cam, _ = make(reply(NO_PRESETS))
    assert cam.presets() == []


def test_goto_sends_token_and_profile():
    cam, seen = make(reply(EMPTY_GOTO), profile="profile_9")
    cam.goto("2")
    body = ET.fromstring(seen[0].content)
    assert body.find(".//{*}GotoPreset/{*}ProfileToken").text == "profile_9"
    assert body.find(".//{*}GotoPreset/{*}PresetToken").text == "2"


def test_digest_header_has_no_plain_password():
    cam, seen = make(reply(EMPTY_GOTO))
    cam.goto("1")
    text = seen[0].content.decode()
    assert PASSWORD not in text
    root = ET.fromstring(text)
    nonce = root.find(".//{*}Nonce").text
    created = root.find(".//{*}Created").text
    digest = root.find(".//{*}Password").text
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", created)
    raw = base64.b64decode(nonce) + created.encode() + PASSWORD.encode()
    assert digest == base64.b64encode(hashlib.sha1(raw).digest()).decode()
    assert root.find(".//{*}Username").text == "admin"


def test_is_idle_reads_move_status():
    cam, _ = make(reply(status(move="IDLE")))
    assert cam.is_idle() is True
    cam, _ = make(reply(status(move="MOVING")))
    assert cam.is_idle() is False


@pytest.mark.parametrize("move", ["UNKNOWN", ""])
def test_is_idle_none_when_unsupported(move):
    cam, _ = make(reply(status(move=move)))
    assert cam.is_idle() is None


@pytest.mark.parametrize("code", [400, 500])
def test_soap_fault_raises_ptz_error_without_password(code):
    cam, _ = make(reply(FAULT, code))
    with pytest.raises(PtzError) as e:
        cam.goto("1")
    assert PASSWORD not in str(e.value)
    assert "Sender not authorized" in str(e.value)


def test_network_error_is_ptz_error():
    def boom(req):
        raise httpx.ConnectError("down")

    cam, _ = make(boom)
    with pytest.raises(PtzError):
        cam.presets()


def test_set_preset_returns_token_and_stop_sends():
    def handler(req):
        if b"SetPreset" in req.content:
            return httpx.Response(
                200,
                text=envelope(
                    "<tptz:SetPresetResponse><tptz:PresetToken>3</tptz:PresetToken></tptz:SetPresetResponse>"
                ),
            )
        return httpx.Response(200, text=envelope("<tptz:StopResponse></tptz:StopResponse>"))

    cam, seen = make(handler)
    assert cam.set_preset(None, "front") == "3"
    root = ET.fromstring(seen[0].content)
    assert root.find(".//{*}SetPreset/{*}PresetName").text == "front"
    assert root.find(".//{*}SetPreset/{*}PresetToken") is None
    cam.set_preset("3", "front")
    root = ET.fromstring(seen[1].content)
    assert root.find(".//{*}SetPreset/{*}PresetToken").text == "3"
    cam.stop()
    assert b"Stop" in seen[2].content


def test_from_rtsp_url_decodes_and_defaults_port():
    cam = from_rtsp_url("rtsp://admin:p%40ss@192.168.0.60:554/stream1")
    assert cam.host == "192.168.0.60"
    assert cam.user == "admin"
    assert cam.port == 2020
    assert "p@ss" not in repr(cam)
    assert cam._password == "p@ss"


def test_repr_hides_password():
    cam, _ = make(reply(NO_PRESETS))
    assert PASSWORD not in repr(cam)


class Clock:
    def __init__(self):
        self.t = 0.0

    def now(self) -> float:
        return self.t

    def sleep(self, s: float) -> None:
        self.t += s


def scripted(positions):
    """ตอบตำแหน่งตามลำดับ ตัวสุดท้ายค้างไว้"""
    it = iter(positions)
    last = [positions[-1]]

    def handler(req):
        p = next(it, last[0])
        return httpx.Response(200, text=status(*p))

    return handler


def test_wait_settled_returns_true_after_still_and_sleeps_extra():
    clock = Clock()
    moving = [("0.1", "0.1", "0.0"), ("0.2", "0.1", "0.0"), ("0.3", "0.1", "0.1")]
    cam, _ = make(scripted(moving), now=clock.now, sleep=clock.sleep)
    assert cam.wait_settled(5.0, 0.5) is True
    # ต้องนิ่งอย่างน้อย 0.6 วิ แล้วรอเพิ่ม 0.5
    assert clock.t >= 0.2 + 0.6 + 0.5
    assert clock.t < 3.0


def test_wait_settled_zoom_change_counts_as_moving():
    clock = Clock()
    # pan/tilt นิ่งแต่ zoom ยังเปลี่ยนตลอด -> ไม่นิ่ง
    changing = [("0.1", "0.1", f"{i / 100:.6f}") for i in range(100)]
    cam, _ = make(scripted(changing), now=clock.now, sleep=clock.sleep)
    assert cam.wait_settled(2.0, 0.0) is False


def test_wait_settled_timeout_returns_false():
    clock = Clock()
    changing = [(f"{i / 1000:.6f}", "0.1", "0.0") for i in range(1000)]
    cam, _ = make(scripted(changing), now=clock.now, sleep=clock.sleep)
    assert cam.wait_settled(1.0, 0.5) is False
    assert 1.0 <= clock.t < 1.5


def test_wait_settled_ignores_move_status():
    clock = Clock()
    cam, _ = make(reply(status(move="MOVING")), now=clock.now, sleep=clock.sleep)
    assert cam.wait_settled(5.0, 0.0) is True


def test_wait_settled_no_position_times_out():
    clock = Clock()
    xml = envelope(
        "<tptz:GetStatusResponse><tptz:PTZStatus></tptz:PTZStatus></tptz:GetStatusResponse>"
    )
    cam, _ = make(reply(xml), now=clock.now, sleep=clock.sleep)
    assert cam.wait_settled(2.0, 0.0) is False
    assert clock.t < 2.5


def test_wait_settled_all_none_position_is_not_settled():
    clock = Clock()
    xml = envelope(
        "<tptz:GetStatusResponse><tptz:PTZStatus><tt:Position></tt:Position>"
        "</tptz:PTZStatus></tptz:GetStatusResponse>"
    )
    cam, _ = make(reply(xml), now=clock.now, sleep=clock.sleep)
    assert cam.wait_settled(2.0, 0.0) is False


def test_wait_settled_errors_count_as_not_settled():
    clock = Clock()

    def boom(req):
        raise httpx.ConnectError("down")

    cam, seen = make(boom, now=clock.now, sleep=clock.sleep)
    assert cam.wait_settled(1.0, 0.0) is False
    assert 1.0 <= clock.t < 1.5
    assert len(seen) >= 5


def test_wait_settled_recovers_after_errors():
    clock = Clock()
    calls = []

    def handler(req):
        calls.append(1)
        if len(calls) < 3:
            raise httpx.ConnectError("down")
        return httpx.Response(200, text=status())

    cam, _ = make(handler, now=clock.now, sleep=clock.sleep)
    assert cam.wait_settled(5.0, 0.0) is True


def test_xml_is_escaped_in_token_and_name():
    cam, seen = make(
        reply(
            envelope(
                "<tptz:SetPresetResponse><tptz:PresetToken>x</tptz:PresetToken></tptz:SetPresetResponse>"
            )
        )
    )
    cam.set_preset("a&<b", "n&<m")
    text = seen[0].content.decode()
    assert "a&amp;&lt;b" in text and "n&amp;&lt;m" in text
    root = ET.fromstring(text)
    assert root.find(".//{*}PresetName").text == "n&<m"


def test_invalid_url_is_ptz_error():
    cam = OnvifPtz("bad host\n", "admin", PASSWORD)
    with pytest.raises(PtzError):
        cam.presets()
    cam.close()
