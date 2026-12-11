"""Keycloak access-token verification (task 07).

Signature against the realm JWKS (cached; fetched again for an unknown ``kid``, at
most once per cooldown so random kids cannot make us hammer Keycloak),
then ``iss``, ``aud``, ``exp``, ``nbf`` and ``azp``. Only RS256 and ES256 are
accepted, so ``alg: none`` and HMAC-with-the-public-key tokens are refused.
"""

from datetime import UTC, datetime
from typing import Any

import jwt

from api.auth import Claims, InvalidTokenError

ALGORITHMS = ["RS256", "ES256"]
LEEWAY_SECONDS = 30


class JwtVerifier:
    def __init__(
        self,
        issuer: str,
        jwks_url: str,
        audience: str = "api",
        client_id: str = "web",
        jwks_client: jwt.PyJWKClient | None = None,
        refetch_cooldown: float = 30,
    ) -> None:
        self.issuer = issuer
        self.audience = audience
        self.client_id = client_id
        self.jwks = jwks_client or jwt.PyJWKClient(
            jwks_url, cache_keys=True, lifespan=600, timeout=5, cooldown_duration=refetch_cooldown
        )

    def __call__(self, token: str) -> Claims:
        try:
            header = jwt.get_unverified_header(token)
            if header.get("alg") not in ALGORITHMS:
                raise InvalidTokenError("algorithm not allowed")
            key = self.jwks.get_signing_key_from_jwt(token)
            claims: dict[str, Any] = jwt.decode(
                token,
                key.key,
                algorithms=ALGORITHMS,
                audience=self.audience,
                issuer=self.issuer,
                leeway=LEEWAY_SECONDS,
                options={"require": ["exp", "iat", "iss", "aud", "sub"]},
            )
        except (jwt.PyJWTError, jwt.PyJWKClientError, ValueError) as exc:
            raise InvalidTokenError(type(exc).__name__) from None
        # The token must have been issued to our web app, not another client of the realm.
        if claims.get("azp") != self.client_id:
            raise InvalidTokenError("unexpected authorized party")
        sub = claims.get("sub")
        if not isinstance(sub, str) or not sub:
            raise InvalidTokenError("no subject")
        name = claims.get("name") or claims.get("preferred_username")
        email = claims.get("email")
        iat = claims.get("iat")
        auth_time = claims.get("auth_time")
        return Claims(
            sub=sub,
            name=name if isinstance(name, str) else None,
            email=email if isinstance(email, str) else None,
            issued_at=datetime.fromtimestamp(iat, UTC) if isinstance(iat, int | float) else None,
            auth_time=(
                datetime.fromtimestamp(auth_time, UTC)
                if isinstance(auth_time, int | float) and not isinstance(auth_time, bool)
                else None
            ),
        )
