"""The API accepts only valid Keycloak access tokens."""

import json
import threading
import time
from collections.abc import Callable, Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi.testclient import TestClient
from pydantic import SecretStr

from api.auth import InvalidTokenError
from api.config import Settings
from api.main import create_app
from api.oidc import JwtVerifier

ISSUER = "http://localhost:8080/auth/realms/learn"


class Keys:
    def __init__(self) -> None:
        self.rsa = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.ec = ec.generate_private_key(ec.SECP256R1())
        self.kids = {"rsa": "kid-rsa-1", "ec": "kid-ec-1"}
        self.fetches = 0

    def jwks(self) -> dict[str, Any]:
        rsa_jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(self.rsa.public_key()))
        ec_jwk = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(self.ec.public_key()))
        rsa_jwk |= {"kid": self.kids["rsa"], "alg": "RS256", "use": "sig"}
        ec_jwk |= {"kid": self.kids["ec"], "alg": "ES256", "use": "sig"}
        return {"keys": [rsa_jwk, ec_jwk]}


@pytest.fixture(scope="module")
def keys() -> Keys:
    return Keys()


@pytest.fixture(scope="module")
def jwks_url(keys: Keys) -> Iterator[str]:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            keys.fetches += 1
            body = json.dumps(keys.jwks()).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args: object) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/certs"
    server.shutdown()


def claims(**over: Any) -> dict[str, Any]:
    now = int(time.time())
    base = {
        "iss": ISSUER,
        "aud": "api",
        "azp": "web",
        "sub": "user-123",
        "iat": now,
        "exp": now + 300,
        "name": "Ada",
        "email": "ada@example.test",
    }
    return base | over


def sign(keys: Keys, payload: dict[str, Any], kind: str = "rsa", kid: str | None = None) -> str:
    key = keys.rsa if kind == "rsa" else keys.ec
    alg = "RS256" if kind == "rsa" else "ES256"
    return jwt.encode(payload, key, algorithm=alg, headers={"kid": kid or keys.kids[kind]})


@pytest.fixture
def verify(jwks_url: str) -> JwtVerifier:
    return JwtVerifier(ISSUER, jwks_url)


def test_valid_rs256_and_es256_tokens(keys: Keys, verify: JwtVerifier) -> None:
    for kind in ("rsa", "ec"):
        c = verify(sign(keys, claims(), kind))
        assert (c.sub, c.name, c.email) == ("user-123", "Ada", "ada@example.test")
        assert c.issued_at is not None


def alg_none(_: Keys) -> str:
    header = {"alg": "none", "typ": "JWT", "kid": "kid-rsa-1"}
    enc = jwt.utils.base64url_encode
    head = enc(json.dumps(header).encode()).decode()
    return f"{head}.{enc(json.dumps(claims()).encode()).decode()}."


def hs256_with_public_key(keys: Keys) -> str:
    """Algorithm confusion: HMAC signed with the RSA public key as the secret."""
    pem = keys.rsa.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    header = {"alg": "HS256", "kid": "kid-rsa-1"}
    import base64
    import hashlib
    import hmac

    enc = jwt.utils.base64url_encode
    signing_input = (
        f"{enc(json.dumps(header).encode()).decode()}.{enc(json.dumps(claims()).encode()).decode()}"
    )
    sig = hmac.new(pem, signing_input.encode(), hashlib.sha256).digest()
    return f"{signing_input}.{base64.urlsafe_b64encode(sig).rstrip(b'=').decode()}"


def other_key_same_kid(keys: Keys) -> str:
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return jwt.encode(claims(), other, algorithm="RS256", headers={"kid": keys.kids["rsa"]})


def other_key_unknown_kid(keys: Keys) -> str:
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return jwt.encode(claims(), other, algorithm="RS256", headers={"kid": "not-ours"})


BAD: dict[str, Callable[[Keys], str]] = {
    "expired": lambda k: sign(k, claims(exp=int(time.time()) - 120, iat=int(time.time()) - 600)),
    "not yet valid": lambda k: sign(k, claims(nbf=int(time.time()) + 600)),
    "wrong aud": lambda k: sign(k, claims(aud="account")),
    "wrong iss": lambda k: sign(k, claims(iss="https://evil.example/auth/realms/learn")),
    "other client (azp)": lambda k: sign(k, claims(azp="admin-cli")),
    "no exp": lambda k: sign(k, {key: v for key, v in claims().items() if key != "exp"}),
    "alg none": alg_none,
    "HS256 with the public key": hs256_with_public_key,
    "signed by another key (same kid)": other_key_same_kid,
    "signed by another key (unknown kid)": other_key_unknown_kid,
    "garbage": lambda _: "not.a.jwt",
}


def test_auth_time_is_read(keys: Keys, verify: JwtVerifier) -> None:
    signed_in = int(time.time()) - 3600
    c = verify(sign(keys, claims(auth_time=signed_in)))
    assert c.auth_time is not None and int(c.auth_time.timestamp()) == signed_in
    assert verify(sign(keys, claims())).auth_time is None
    assert verify(sign(keys, claims(auth_time="soon"))).auth_time is None


@pytest.mark.parametrize("case", list(BAD))
def test_bad_tokens_are_rejected(keys: Keys, verify: JwtVerifier, case: str) -> None:
    with pytest.raises(InvalidTokenError):
        verify(BAD[case](keys))


def test_unknown_kid_refetches_the_keys(keys: Keys, jwks_url: str) -> None:
    verify = JwtVerifier(ISSUER, jwks_url, refetch_cooldown=0)
    verify(sign(keys, claims()))
    before = keys.fetches
    keys.rsa = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    keys.kids["rsa"] = "kid-rsa-2"  # Keycloak rotated its key
    assert verify(sign(keys, claims())).sub == "user-123"
    assert keys.fetches == before + 1
    verify(sign(keys, claims()))
    assert keys.fetches == before + 1  # cached afterwards


def test_api_end_to_end_with_real_verifier(keys: Keys, jwks_url: str, database_url: str) -> None:
    settings = Settings(
        env="test",
        database_url=SecretStr(database_url),
        oidc_issuer=ISSUER,
        oidc_jwks_url=jwks_url,
    )
    client = TestClient(create_app(settings))
    ok = client.get("/api/me", headers={"Authorization": f"Bearer {sign(keys, claims())}"})
    assert ok.status_code == 200
    assert ok.json()["displayName"] == "Ada"
    assert client.get("/api/me").status_code == 401
    for case in (
        "expired",
        "wrong aud",
        "wrong iss",
        "alg none",
        "signed by another key (same kid)",
    ):
        bad = client.get("/api/me", headers={"Authorization": f"Bearer {BAD[case](keys)}"})
        assert bad.status_code == 401, case
    client.delete("/api/me", headers={"Authorization": f"Bearer {sign(keys, claims())}"})
