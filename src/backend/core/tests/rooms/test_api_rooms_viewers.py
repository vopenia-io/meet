"""
Test rooms API endpoints in the Meet core app: joining as a viewer.
"""

# pylint: disable=redefined-outer-name,unused-argument

import random
from unittest import mock

from django.conf import settings

import jwt
import pytest
from rest_framework.test import APIClient

from ...factories import RoomFactory, UserFactory
from ...models import RoomAccessLevel
from ...services.seats import SeatService

pytestmark = pytest.mark.django_db


@pytest.fixture
def viewers_enabled(settings):
    """Enable viewers, without any LiveKit room to reconcile the seats with."""
    settings.VIEWERS_ENABLED = True
    with mock.patch.object(SeatService, "_list_participants", return_value=None):
        yield


def decode_token(token: str) -> dict:
    """Decode a LiveKit JWT access token for inspection."""
    return jwt.decode(
        token, settings.LIVEKIT_CONFIGURATION["api_secret"], algorithms=["HS256"]
    )


def request_entry_response(client, room, participant_id=None):
    """Ask to join a room and return the whole answer.

    participant_id is the signed id a previous answer gave: the frontend sends
    it back from the same tab.
    """
    data = {
        "username": "someone",
        **({"participant_id": participant_id} if participant_id else {}),
    }
    response = client.post(f"/api/v1.0/rooms/{room.id}/request-entry/", data)
    assert response.status_code == 200
    return response.json()


def request_entry(client, room, participant_id=None):
    """Ask to join a room and return the LiveKit configuration given."""
    return request_entry_response(client, room, participant_id)["livekit"]


@pytest.mark.parametrize("enabled", [False, True])
def test_api_rooms_viewers_retrieve_gives_no_token(settings, enabled):
    """Reading a room gives no token, with or without viewers: everyone joins
    through request-entry, which gives the seats."""
    settings.VIEWERS_ENABLED = enabled
    room = RoomFactory(access_level=RoomAccessLevel.PUBLIC)

    with mock.patch.object(SeatService, "_list_participants", return_value=None):
        response = APIClient().get(f"/api/v1.0/rooms/{room.id}/")

    assert response.status_code == 200
    content = response.json()
    assert "livekit" not in content
    assert "pin_code" in content


def test_api_rooms_viewers_request_entry_beyond_threshold(viewers_enabled):
    """Beyond the threshold, people join as viewers who cannot publish."""
    room = RoomFactory(
        access_level=RoomAccessLevel.PUBLIC, configuration={"viewers_threshold": 1}
    )
    first = request_entry_response(APIClient(), room)
    assert first["livekit"]["role"] == "participant"
    assert decode_token(first["livekit"]["token"])["video"]["canPublish"] is True

    second = request_entry_response(APIClient(), room)
    assert second["livekit"]["role"] == "viewer"
    claims = decode_token(second["livekit"]["token"])
    assert claims["attributes"]["viewer"] == "true"
    assert claims["video"].get("canPublish", False) is False

    # Asking again with the signed id given keeps the seat.
    assert request_entry(APIClient(), room, first["id"])["role"] == "participant"
    assert request_entry(APIClient(), room, second["id"])["role"] == "viewer"


def test_api_rooms_viewers_request_entry_authenticated(viewers_enabled):
    """The seat of an authenticated user is held by their identity."""
    user = UserFactory()
    room = RoomFactory(access_level=RoomAccessLevel.PUBLIC)
    client = APIClient()
    client.force_login(user)

    assert request_entry(client, room)["role"] == "participant"
    assert SeatService().has_seat(room.id, str(user.sub))


def test_api_rooms_viewers_request_entry_owner(viewers_enabled):
    """Owners join as participants even beyond the threshold."""
    user = UserFactory()
    room = RoomFactory(
        access_level=random.choice(list(RoomAccessLevel)),
        users=[(user, "owner")],
        configuration={"viewers_threshold": 1},
    )
    SeatService().allocate(room.id, "someone", 1)
    client = APIClient()
    client.force_login(user)

    assert request_entry(client, room)["role"] == "participant"


def test_api_rooms_viewers_request_entry_administrator_full_room(viewers_enabled):
    """An administrator joining a full room is a viewer, like anyone but owners."""
    user = UserFactory()
    room = RoomFactory(
        access_level=random.choice(list(RoomAccessLevel)),
        users=[(user, "administrator")],
        configuration={"viewers_threshold": 1},
    )
    SeatService().allocate(room.id, "someone", 1)
    client = APIClient()
    client.force_login(user)

    assert client.get(f"/api/v1.0/rooms/{room.id}/seats/").json()["full"] is True
    livekit = request_entry(client, room)
    assert livekit["role"] == "viewer"
    assert decode_token(livekit["token"])["video"]["canPublishSources"] == []
    assert not SeatService().has_seat(room.id, str(user.sub))


def test_api_rooms_viewers_request_entry_administrator_seat_left(viewers_enabled):
    """An administrator takes a seat when one is left."""
    user = UserFactory()
    room = RoomFactory(
        users=[(user, "administrator")], configuration={"viewers_threshold": 2}
    )
    SeatService().allocate(room.id, "someone", 2)
    client = APIClient()
    client.force_login(user)

    assert request_entry(client, room)["role"] == "participant"
    assert SeatService().has_seat(room.id, str(user.sub))


def test_api_rooms_viewers_request_entry_disabled(settings):
    """Without viewers, the configuration given is unchanged."""
    settings.VIEWERS_ENABLED = False
    room = RoomFactory(access_level=RoomAccessLevel.PUBLIC)

    assert "role" not in request_entry(APIClient(), room)


def test_api_rooms_viewers_seats_disabled(settings):
    """A room without viewers is never full."""
    settings.VIEWERS_ENABLED = False
    room = RoomFactory()

    response = APIClient().get(f"/api/v1.0/rooms/{room.id}/seats/")

    assert response.status_code == 200
    assert response.json() == {"full": False, "threshold": 50}


def test_api_rooms_viewers_seats(viewers_enabled):
    """Anyone about to join can tell whether they would be a viewer."""
    room = RoomFactory(configuration={"viewers_threshold": 2})
    SeatService().allocate(room.id, "a", 2)
    SeatService().allocate(room.id, "b", 2)

    response = APIClient().get(f"/api/v1.0/rooms/{room.slug}/seats/")

    assert response.status_code == 200
    assert response.json() == {"full": True, "threshold": 2}


def test_api_rooms_viewers_seats_not_full(viewers_enabled):
    """A room with seats left is not full."""
    room = RoomFactory(configuration={"viewers_threshold": 2})
    SeatService().allocate(room.id, "a", 2)

    response = APIClient().get(f"/api/v1.0/rooms/{room.id}/seats/")

    assert response.json() == {"full": False, "threshold": 2}


def test_api_rooms_viewers_seats_follow_arrivals(viewers_enabled):
    """The join screen tells at once when the last seat is taken or freed."""
    room = RoomFactory(configuration={"viewers_threshold": 2})
    client = APIClient()
    SeatService().allocate(room.id, "a", 2)

    assert client.get(f"/api/v1.0/rooms/{room.id}/seats/").json()["full"] is False

    SeatService().allocate(room.id, "b", 2)

    assert client.get(f"/api/v1.0/rooms/{room.id}/seats/").json()["full"] is True

    SeatService().remove(room.id, "b")

    assert client.get(f"/api/v1.0/rooms/{room.id}/seats/").json()["full"] is False


def test_api_rooms_viewers_seats_tab_holding_seat(viewers_enabled):
    """A tab holding a seat, for instance reloaded, is not told the room is full."""
    room = RoomFactory(
        access_level=RoomAccessLevel.PUBLIC, configuration={"viewers_threshold": 1}
    )
    browser = APIClient()
    first = request_entry_response(browser, room)
    assert first["livekit"]["role"] == "participant"
    url = f"/api/v1.0/rooms/{room.id}/seats/"

    assert browser.get(url, {"participant_id": first["id"]}).json()["full"] is False
    # Another tab, without the id, would be a viewer.
    assert browser.get(url).json()["full"] is True
    # The identity alone, which everyone in the room sees, proves nothing.
    identity = decode_token(first["livekit"]["token"])["sub"]
    assert browser.get(url, {"participant_id": identity}).json()["full"] is True


def test_api_rooms_viewers_seats_authenticated_holding_seat(viewers_enabled):
    """A signed-in user holding a seat is not told the room is full."""
    user = UserFactory()
    room = RoomFactory(
        access_level=RoomAccessLevel.PUBLIC, configuration={"viewers_threshold": 1}
    )
    client = APIClient()
    client.force_login(user)
    assert request_entry(client, room)["role"] == "participant"

    url = f"/api/v1.0/rooms/{room.id}/seats/"
    assert client.get(url).json()["full"] is False
    assert APIClient().get(url).json()["full"] is True


def test_api_rooms_viewers_seats_owner(viewers_enabled):
    """Owners never join as viewers."""
    user = UserFactory()
    room = RoomFactory(users=[(user, "owner")], configuration={"viewers_threshold": 1})
    SeatService().allocate(room.id, "a", 1)
    client = APIClient()
    client.force_login(user)

    response = client.get(f"/api/v1.0/rooms/{room.id}/seats/")

    assert response.json() == {"full": False, "threshold": 1}


def test_api_rooms_viewers_request_entry_tabs(viewers_enabled):
    """Each tab of a browser joins as its own participant, and keeps its seat."""
    room = RoomFactory(
        access_level=RoomAccessLevel.PUBLIC, configuration={"viewers_threshold": 1}
    )
    browser = APIClient()

    first = request_entry_response(browser, room)
    second = request_entry_response(browser, room)

    first_identity = decode_token(first["livekit"]["token"])["sub"]
    second_identity = decode_token(second["livekit"]["token"])["sub"]
    assert first_identity != second_identity
    assert first["livekit"]["role"] == "participant"
    assert second["livekit"]["role"] == "viewer"

    # Reloading the first tab, which kept its signed id, gets its seat back.
    again = request_entry(browser, room, first["id"])
    assert decode_token(again["token"])["sub"] == first_identity
    assert again["role"] == "participant"


def test_api_rooms_viewers_request_entry_forged_id_refused(viewers_enabled):
    """An identity read in the room cannot be used to take its seat: the id
    sent back must carry the server's signature."""
    room = RoomFactory(access_level=RoomAccessLevel.PUBLIC)
    first = request_entry(APIClient(), room)
    identity = decode_token(first["token"])["sub"]

    response = APIClient().post(
        f"/api/v1.0/rooms/{room.id}/request-entry/",
        {"username": "someone", "participant_id": identity},
    )

    assert response.status_code == 400


def test_api_rooms_viewers_join_gives_no_token(viewers_enabled):
    """With viewers, joining a public room gives no token: the client asks
    request-entry, which gives the seat."""
    room = RoomFactory(access_level=RoomAccessLevel.PUBLIC)

    response = APIClient().post(f"/api/v1.0/rooms/{room.id}/join/", {})

    assert response.status_code == 200
    assert "livekit" not in response.json()


def test_api_rooms_viewers_join_administrator(viewers_enabled):
    """Administrators join through request-entry, like anyone but owners."""
    user = UserFactory()
    room = RoomFactory(users=[(user, "administrator")])
    client = APIClient()
    client.force_login(user)

    response = client.post(f"/api/v1.0/rooms/{room.id}/join/", {})

    assert response.status_code == 200
    assert "livekit" not in response.json()


def test_api_rooms_viewers_join_owner(viewers_enabled):
    """Owners join with a participant token, even when the room is full."""
    user = UserFactory()
    room = RoomFactory(users=[(user, "owner")], configuration={"viewers_threshold": 1})
    SeatService().allocate(room.id, "someone", 1)
    client = APIClient()
    client.force_login(user)

    response = client.post(f"/api/v1.0/rooms/{room.id}/join/", {})

    livekit = response.json()["livekit"]
    assert livekit["role"] == "participant"
    claims = decode_token(livekit["token"])
    assert claims["attributes"]["viewer"] == "false"
    assert claims["video"]["canPublish"] is True


def test_api_rooms_viewers_join_disabled(settings):
    """Without viewers, joining a public room gives a token, as before."""
    settings.VIEWERS_ENABLED = False
    room = RoomFactory(access_level=RoomAccessLevel.PUBLIC)

    response = APIClient().post(f"/api/v1.0/rooms/{room.id}/join/", {})

    livekit = response.json()["livekit"]
    assert "role" not in livekit
