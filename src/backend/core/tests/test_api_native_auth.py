"""
Tests for the native apps signing in through the system browser (lasuite.native_auth).

The app opens the authorization endpoint in the system browser, the user signs
in with the OIDC login of Meet, and the app exchanges the code it receives for
tokens with PKCE. The access token then authenticates the user on the whole API,
exactly like a session cookie would: the existing permissions and throttles
apply unchanged. The protocol itself is tested in django-lasuite.
"""

import base64
import hashlib
import secrets
from unittest import mock
from urllib.parse import parse_qs, urlencode, urlsplit

from django.test import Client

import pytest
from rest_framework.test import APIClient

from core import utils
from core.audit.testing import find_events
from core.factories import RoomFactory, UserFactory
from core.models import Room, RoomAccessLevel

pytestmark = pytest.mark.django_db

CLIENT_ID = "meet-test-app"
REDIRECT_URI = "fr.lasuite.meet.test:/oauth/callback"
AUTHORIZE_URL = "/api/v1.0/native-auth/authorize/"
TOKEN_URL = "/api/v1.0/native-auth/token/"
REVOKE_URL = "/api/v1.0/native-auth/revoke/"


def pkce_pair():
    """Return a PKCE verifier and its S256 challenge."""
    verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return verifier, base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def authorize_url(challenge):
    """Return the URL the app opens in the system browser."""
    query = urlencode(
        {
            "response_type": "code",
            "client_id": CLIENT_ID,
            "redirect_uri": REDIRECT_URI,
            "state": "app-state",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
    )
    return f"{AUTHORIZE_URL}?{query}"


def sign_in_app(user):
    """Run the whole login of the app for the user, and return its tokens."""
    verifier, challenge = pkce_pair()

    browser = Client()
    browser.force_login(user)
    response = browser.get(authorize_url(challenge))
    assert response.status_code == 302
    assert response["Location"].startswith(f"{REDIRECT_URI}?")
    code = parse_qs(urlsplit(response["Location"]).query)["code"][0]

    response = app_http().post(
        TOKEN_URL,
        {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": REDIRECT_URI,
            "client_id": CLIENT_ID,
            "code_verifier": verifier,
        },
    )
    assert response.status_code == 200
    return response.json()


def app_http():
    """Return the HTTP client of the app: no cookie, and the CSRF checks of a real server."""
    return APIClient(enforce_csrf_checks=True)


def app_client(access_token):
    """Return an API client calling the API like the app, without any cookie."""
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
    return client


def test_native_auth_anonymous_user_is_sent_to_the_oidc_login():
    """The system browser goes through the OIDC login of Meet, then back to the request."""
    _verifier, challenge = pkce_pair()
    url = authorize_url(challenge)

    response = Client().get(url)

    assert response.status_code == 302
    location = urlsplit(response["Location"])
    assert location.path == "/api/v1.0/authenticate/"
    assert parse_qs(location.query) == {"returnTo": [url]}


def test_native_auth_unknown_app_is_refused():
    """Only the apps declared in NATIVE_AUTH_CLIENTS can sign in."""
    _verifier, challenge = pkce_pair()
    url = authorize_url(challenge).replace(CLIENT_ID, "unknown-app")

    response = Client().get(url)

    assert response.status_code == 400


def test_native_auth_access_token_authenticates_users_me():
    """The access token authenticates the user, without any session cookie."""
    user = UserFactory()
    tokens = sign_in_app(user)

    response = app_client(tokens["access_token"]).get("/api/v1.0/users/me/")

    assert response.status_code == 200
    assert response.json()["email"] == user.email


def test_native_auth_invalid_access_token_is_unauthorized():
    """A token Meet does not know ends unauthenticated, not in an error."""
    response = app_client("not-a-token").get("/api/v1.0/users/me/")

    assert response.status_code == 401


@mock.patch("core.utils.generate_token", return_value="livekit-token")
def test_native_auth_app_creates_and_joins_a_room(_mock_token):
    """The app creates a room as its owner, then gets the LiveKit credentials to join it."""
    user = UserFactory()
    client = app_client(sign_in_app(user)["access_token"])

    response = client.post("/api/v1.0/rooms/", {"name": "app room"})

    assert response.status_code == 201
    room = Room.objects.get()
    assert room.accesses.filter(role="owner", user=user).exists()

    response = client.post(f"/api/v1.0/rooms/{room.id}/join/")

    assert response.status_code == 200
    assert response.json()["livekit"]["token"] == "livekit-token"


def test_native_auth_app_requests_entry_to_a_restricted_room():
    """The app goes through the lobby of a restricted room like the web app."""
    room = RoomFactory(access_level=RoomAccessLevel.RESTRICTED)
    client = app_client(sign_in_app(UserFactory())["access_token"])

    with mock.patch.object(utils, "notify_participants", return_value=None):
        response = client.post(
            f"/api/v1.0/rooms/{room.id}/request-entry/", {"username": "app user"}
        )

    assert response.status_code == 200
    assert response.json()["status"] == "waiting"


def test_native_auth_app_shares_the_room_creation_quota_of_the_user(settings):
    """The throttles keyed on the user apply to the app as to the web app."""
    user = UserFactory()
    client = app_client(sign_in_app(user)["access_token"])

    with mock.patch.dict(
        settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"], {"room_creation": "1/minute"}
    ):
        assert client.post("/api/v1.0/rooms/", {"name": "first"}).status_code == 201
        assert client.post("/api/v1.0/rooms/", {"name": "second"}).status_code == 429


def test_native_auth_refreshed_token_authenticates_and_revocation_signs_out():
    """The app refreshes its tokens, and loses its access once it revokes them."""
    user = UserFactory()
    tokens = sign_in_app(user)

    response = app_http().post(
        TOKEN_URL,
        {
            "grant_type": "refresh_token",
            "refresh_token": tokens["refresh_token"],
            "client_id": CLIENT_ID,
        },
    )
    assert response.status_code == 200
    refreshed = response.json()
    client = app_client(refreshed["access_token"])
    assert client.get("/api/v1.0/users/me/").status_code == 200

    response = app_http().post(
        REVOKE_URL,
        {
            "token": refreshed["refresh_token"],
            "token_type_hint": "refresh_token",
            "client_id": CLIENT_ID,
        },
    )

    assert response.status_code == 200
    assert client.get("/api/v1.0/users/me/").status_code == 401


def test_native_auth_deactivated_user_loses_the_app_at_once():
    """Deactivating a user in Meet invalidates the access token of their app."""
    user = UserFactory()
    client = app_client(sign_in_app(user)["access_token"])
    user.is_active = False
    user.save()

    assert client.get("/api/v1.0/users/me/").status_code == 401


def test_native_auth_actions_are_audited_as_native_app(audit_events):
    """The audit events tell the actions of the app from those of the browser."""
    user = UserFactory()
    client = app_client(sign_in_app(user)["access_token"])

    response = client.post("/api/v1.0/rooms/", {"name": "audited room"})

    assert response.status_code == 201
    [event] = find_events(audit_events, "room.create")
    assert event["lasuite"]["auth"] == {"method": "native_app"}
