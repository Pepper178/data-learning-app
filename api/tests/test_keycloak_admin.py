"""KeycloakAdmin against a tiny local stand-in for Keycloak's token and admin endpoints."""

import json
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any, ClassVar

import pytest

from api.keycloak_admin import IdentityError, KeycloakAdmin


class FakeKeycloak(BaseHTTPRequestHandler):
    calls: ClassVar[list[tuple[str, str, str]]] = []
    delete_status: ClassVar[int] = 204
    tokens: ClassVar[int] = 0

    def log_message(self, *args: Any) -> None:
        pass

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length).decode()
        FakeKeycloak.calls.append(("POST", self.path, body))
        if "client_secret=s3cret" not in body or "grant_type=client_credentials" not in body:
            self.send_response(401)
            self.end_headers()
            return
        FakeKeycloak.tokens += 1
        data = json.dumps({"access_token": f"t{FakeKeycloak.tokens}", "expires_in": 300}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(data)

    def do_DELETE(self) -> None:
        FakeKeycloak.calls.append(("DELETE", self.path, self.headers.get("Authorization", "")))
        self.send_response(FakeKeycloak.delete_status)
        self.end_headers()


@pytest.fixture
def base_url() -> Iterator[str]:
    FakeKeycloak.calls = []
    FakeKeycloak.delete_status = 204
    FakeKeycloak.tokens = 0
    server = HTTPServer(("127.0.0.1", 0), FakeKeycloak)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}/auth"
    server.shutdown()


SUB = "0b6c1f7e-1d2a-4c55-9e1f-2a3b4c5d6e7f"


def test_deletes_with_a_client_credentials_token(base_url: str) -> None:
    admin = KeycloakAdmin(base_url, "learn", "api-admin", "s3cret")
    admin.delete_user(SUB)
    admin.delete_user(SUB)
    posts = [c for c in FakeKeycloak.calls if c[0] == "POST"]
    deletes = [c for c in FakeKeycloak.calls if c[0] == "DELETE"]
    assert len(posts) == 1, "the token is reused while it is valid"
    assert posts[0][1] == "/auth/realms/learn/protocol/openid-connect/token"
    assert deletes == [("DELETE", f"/auth/admin/realms/learn/users/{SUB}", "Bearer t1")] * 2


def test_already_deleted_user_is_fine(base_url: str) -> None:
    FakeKeycloak.delete_status = 404
    KeycloakAdmin(base_url, "learn", "api-admin", "s3cret").delete_user(SUB)


@pytest.mark.parametrize("status", [403, 500])
def test_refusal_raises(base_url: str, status: int) -> None:
    FakeKeycloak.delete_status = status
    with pytest.raises(IdentityError):
        KeycloakAdmin(base_url, "learn", "api-admin", "s3cret").delete_user(SUB)


def test_wrong_secret_raises(base_url: str) -> None:
    with pytest.raises(IdentityError):
        KeycloakAdmin(base_url, "learn", "api-admin", "wrong").delete_user(SUB)


@pytest.mark.parametrize("sub", ["../../clients", "a/b", "x?y=1", "", "a" * 65])
def test_odd_user_ids_never_reach_keycloak(base_url: str, sub: str) -> None:
    with pytest.raises(IdentityError):
        KeycloakAdmin(base_url, "learn", "api-admin", "s3cret").delete_user(sub)
    assert FakeKeycloak.calls == []


def test_unreachable_keycloak_raises() -> None:
    with pytest.raises(IdentityError):
        KeycloakAdmin("http://127.0.0.1:9/auth", "learn", "api-admin", "s").delete_user(SUB)
