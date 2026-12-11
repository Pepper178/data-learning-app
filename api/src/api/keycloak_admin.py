"""Deletes a learner's Keycloak user through the admin REST API.

The API signs in to Keycloak as the confidential client ``api-admin`` (client
credentials grant). Its service account has only the realm-management role
``manage-users`` in realm ``learn``. The admin API is reachable on the internal
network only: Caddy refuses ``/auth/admin`` from the tunnel.
"""

import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Protocol

#: Keycloak user ids are UUIDs. Anything else never reaches a URL.
_USER_ID = re.compile(r"^[0-9a-fA-F-]{1,64}$")
TIMEOUT_SECONDS = 5


class IdentityError(Exception):
    """Keycloak could not be asked, or refused. Nothing in the app was deleted."""


class IdentityDeleter(Protocol):
    def delete_user(self, sub: str) -> None: ...


class KeycloakAdmin:
    def __init__(self, base_url: str, realm: str, client_id: str, client_secret: str) -> None:
        if not base_url.startswith(("http://", "https://")):
            raise ValueError("the Keycloak admin URL must be http(s)")
        self.base_url = base_url.rstrip("/")
        self.realm = urllib.parse.quote(realm, safe="")
        self.client_id = client_id
        self.client_secret = client_secret
        self._token: str | None = None
        self._token_until = 0.0

    def _open(self, request: urllib.request.Request) -> tuple[int, bytes]:
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as res:  # noqa: S310 (http(s) checked)
                return res.status, res.read()
        except urllib.error.HTTPError as exc:
            return exc.code, b""
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise IdentityError(type(exc).__name__) from None

    def _access_token(self) -> str:
        if self._token and time.monotonic() < self._token_until:
            return self._token
        body = urllib.parse.urlencode(
            {
                "grant_type": "client_credentials",
                "client_id": self.client_id,
                "client_secret": self.client_secret,
            }
        ).encode()
        url = f"{self.base_url}/realms/{self.realm}/protocol/openid-connect/token"
        status, raw = self._open(urllib.request.Request(url, data=body, method="POST"))  # noqa: S310 (http(s) checked)
        if status != 200:
            raise IdentityError(f"token request failed ({status})")
        try:
            data = json.loads(raw)
            token = str(data["access_token"])
            lifetime = float(data.get("expires_in", 60))
        except (ValueError, KeyError, TypeError):
            raise IdentityError("token response unreadable") from None
        self._token, self._token_until = token, time.monotonic() + max(lifetime - 15, 0)
        return token

    def delete_user(self, sub: str) -> None:
        if not _USER_ID.fullmatch(sub):
            raise IdentityError("unexpected user id")
        url = f"{self.base_url}/admin/realms/{self.realm}/users/{sub}"
        for retry in (True, False):
            request = urllib.request.Request(url, method="DELETE")  # noqa: S310
            request.add_header("Authorization", f"Bearer {self._access_token()}")
            status, _ = self._open(request)
            # 404: the user is already gone, which is what we wanted.
            if status in (204, 404):
                return
            if status == 401 and retry:
                self._token = None
                continue
            raise IdentityError(f"delete failed ({status})")
