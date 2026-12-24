from datetime import UTC, datetime

import httpx
import pytest

from camera.api import ApiDown, BadToken, CameraApi, Stream


def api_with(handler) -> CameraApi:
    return CameraApi("http://api.test", "tok", transport=httpx.MockTransport(handler))


def test_session_sends_token_and_parses():
    def handler(request: httpx.Request):
        assert request.headers["X-Camera-Token"] == "tok"
        assert request.url.path == "/camera/session"
        return httpx.Response(
            200,
            json={
                "data": {
                    "session": {
                        "id": "s1",
                        "courseCode": "EXAMPLE101",
                        "courseName": "test",
                        "startsAt": "2026-10-23T05:00:00.000Z",
                        "endsAt": "2026-10-23T11:00:00.000Z",
                    },
                    "fps": 1,
                }
            },
        )

    current = api_with(handler).session()
    assert current is not None
    assert current.id == "s1"
    assert current.course == "EXAMPLE101 test"
    assert current.ends_at == datetime(2026, 10, 23, 11, 0, tzinfo=UTC)
    assert current.fps == 1


def test_no_session():
    api = api_with(lambda r: httpx.Response(200, json={"data": {"session": None, "fps": 1}}))
    assert api.session() is None


def test_send_results():
    codes = {202: "queued", 429: "busy", 409: "no_session"}
    for status, expected in codes.items():
        api = api_with(lambda r, s=status: httpx.Response(s, json={}))
        assert api.send(b"\xff\xd8\xff") == expected


def test_send_is_multipart_jpeg():
    def handler(request: httpx.Request):
        body = request.read()
        assert b'name="image"' in body and b"image/jpeg" in body
        return httpx.Response(202, json={"data": {"queued": True}})

    assert api_with(handler).send(b"\xff\xd8\xff") == "queued"


def test_401_is_bad_token():
    with pytest.raises(BadToken):
        api_with(lambda r: httpx.Response(401, json={})).session()


def test_server_error_or_no_connection_is_api_down():
    with pytest.raises(ApiDown):
        api_with(lambda r: httpx.Response(503, json={})).send(b"x")

    def refuse(request):
        raise httpx.ConnectError("refused")

    with pytest.raises(ApiDown):
        api_with(refuse).session()


def test_session_with_stream_uses_url_from_api_without_camera_token():
    def handler(request: httpx.Request):
        return httpx.Response(
            200,
            json={
                "data": {
                    "session": {
                        "id": "s1",
                        "courseCode": "EXAMPLE101",
                        "courseName": "test",
                        "startsAt": "2026-10-23T05:00:00.000Z",
                        "endsAt": "2026-10-23T11:00:00.000Z",
                    },
                    "fps": 1,
                    "stream": {
                        "url": "rtsp://media:8554/cam/c1?token=short",
                        "fps": 15,
                        "bitrateKbps": 1500,
                    },
                }
            },
        )

    current = api_with(handler).session()
    assert current is not None
    assert current.stream == Stream(
        url="rtsp://media:8554/cam/c1?token=short", fps=15, bitrate_kbps=1500
    )


def test_session_without_stream_field_is_none():
    def handler(request: httpx.Request):
        return httpx.Response(
            200,
            json={
                "data": {
                    "session": {
                        "id": "s1",
                        "courseCode": "X",
                        "courseName": "",
                        "startsAt": "2026-10-23T05:00:00.000Z",
                        "endsAt": "2026-10-23T11:00:00.000Z",
                    },
                    "fps": 1,
                }
            },
        )

    current = api_with(handler).session()
    assert current is not None and current.stream is None


def test_session_parses_checkin_default_true():
    def reply(extra: dict):
        def handler(request: httpx.Request):
            return httpx.Response(
                200,
                json={
                    "data": {
                        "session": {
                            "id": "s1",
                            "courseCode": "X",
                            "courseName": "",
                            "startsAt": "2026-10-23T05:00:00.000Z",
                            "endsAt": "2026-10-23T11:00:00.000Z",
                        },
                        "fps": 1,
                        **extra,
                    }
                },
            )

        return handler

    old = api_with(reply({})).session()
    wide = api_with(reply({"checkin": False})).session()
    board = api_with(reply({"checkin": True})).session()
    assert old is not None and old.checkin is True
    assert wide is not None and wide.checkin is False
    assert board is not None and board.checkin is True


def test_door_sends_direction_and_images():
    def handler(request: httpx.Request):
        body = request.read()
        assert request.url.path == "/camera/door"
        assert b'name="direction"' in body and b"out" in body
        assert body.count(b'name="images"') == 2
        return httpx.Response(201, json={"data": {"trip": "matched"}})

    assert api_with(handler).door("out", [b"\xff\xd8a", b"\xff\xd8b"]) == "matched"


def test_door_sends_crossing_time():
    seen = {}

    def handler(request: httpx.Request):
        seen["body"] = request.read()
        return httpx.Response(201, json={"data": {"trip": None}})

    at = datetime(2026, 12, 9, 8, 14, 5, tzinfo=UTC)
    api_with(handler).door("out", [b"\xff\xd8a"], at=at)
    assert b'name="at"' in seen["body"] and b"2026-12-09T08:14:05+00:00" in seen["body"]


def test_door_sends_crossing_id():
    seen = []

    def handler(request):
        seen.append(b'name="crossingId"' in request.content and b"abc" in request.content)
        return httpx.Response(200, json={"data": {"trip": None}})

    api_with(handler).door("out", [b"\xff\xd8a"], crossing_id="abc")
    assert seen == [True]


def test_door_in_without_images_has_no_trip():
    api = api_with(lambda r: httpx.Response(201, json={"data": {"trip": None}}))
    assert api.door("in", []) is None


def test_door_no_session_is_none_and_bad_token_raises():
    assert api_with(lambda r: httpx.Response(409, json={})).door("out", []) is None
    with pytest.raises(BadToken):
        api_with(lambda r: httpx.Response(401, json={})).door("out", [])


def test_door_429_is_api_down_not_crash():
    with pytest.raises(ApiDown):
        api_with(lambda r: httpx.Response(429, json={})).door("out", [])


def test_door_uses_longer_timeout():
    seen = {}

    def handler(request: httpx.Request):
        seen.update(request.extensions["timeout"])
        return httpx.Response(201, json={"data": {"trip": None}})

    api_with(handler).door("in", [])
    assert seen["read"] == 60


def session_response(**extra):
    return httpx.Response(
        200,
        json={
            "data": {
                "session": {
                    "id": "s1",
                    "courseCode": "EXAMPLE101",
                    "courseName": "test",
                    "startsAt": "2026-10-23T05:00:00.000Z",
                    "endsAt": "2026-10-23T11:00:00.000Z",
                },
                "fps": 1,
                **extra,
            }
        },
    )


def test_session_parses_zones_rest_and_checkin_until():
    from camera.board.zones import Rect, Zone, ZoomPreset

    current = api_with(
        lambda r: session_response(
            zones=[
                {
                    "name": "ซ้าย",
                    "widePreset": "1",
                    "zooms": [
                        {
                            "name": "หลัง",
                            "preset": "2",
                            "rect": {"x1": 0, "y1": 0, "x2": 0.5, "y2": 0.5},
                        }
                    ],
                }
            ],
            restPreset="9",
            checkinUntil="2026-10-23T05:30:00.000Z",
            doorUntil="2026-10-23T05:15:00.000Z",
        )
    ).session()
    assert current.zones == (Zone("ซ้าย", "1", (ZoomPreset("หลัง", "2", Rect(0, 0, 0.5, 0.5)),)),)
    assert current.rest_preset == "9"
    assert current.checkin_until == datetime(2026, 10, 23, 5, 30, tzinfo=UTC)
    assert current.door_until == datetime(2026, 10, 23, 5, 15, tzinfo=UTC)


def test_session_without_zone_fields_has_defaults():
    # API เก่า หรือห้องที่ไม่ได้ตั้งโซน เว็บแคมทำงานเหมือนเดิม
    for extra in (
        {},
        {"zones": [], "restPreset": None, "checkinUntil": None, "doorUntil": None},
    ):
        current = api_with(lambda r, e=extra: session_response(**e)).session()
        assert (current.zones, current.rest_preset, current.checkin_until) == ((), None, None)
        assert current.door_until is None
