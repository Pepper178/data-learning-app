"""Who is calling. ``current_user`` is the only way a handler gets a user.

Tokens are Keycloak access tokens (api.oidc). Without OIDC settings every token
is rejected. No endpoint takes a user id from the request.
"""

import hashlib
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Annotated, Protocol

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from api.clock import get_now
from api.db import get_session
from api.limits import InFlightLimit, RateLimiter
from api.models import DeletedSubject, User

#: Tombstones outlive any access token (Keycloak tokens live minutes).
TOMBSTONE_TTL = timedelta(days=2)


@dataclass(frozen=True)
class Claims:
    """The verified token claims the API uses."""

    sub: str
    name: str | None = None
    email: str | None = None
    issued_at: datetime | None = None
    #: When the user last really signed in (OIDC ``auth_time``), not when the token was renewed.
    auth_time: datetime | None = None


class InvalidTokenError(Exception):
    pass


class TokenVerifier(Protocol):
    def __call__(self, token: str) -> Claims: ...


def reject_all(token: str) -> Claims:
    raise InvalidTokenError("sign-in is not configured")


def get_token_verifier(request: Request) -> TokenVerifier:
    """The app's verifier: Keycloak JWTs when OIDC is configured, else reject all."""
    verifier: TokenVerifier = request.app.state.verifier
    return verifier


def get_user_limiter(request: Request) -> RateLimiter:
    limiter: RateLimiter = request.app.state.user_limiter
    return limiter


def get_in_flight(request: Request) -> InFlightLimit:
    in_flight: InFlightLimit = request.app.state.in_flight
    return in_flight


_bearer = HTTPBearer(auto_error=False)
_UNAUTHORIZED = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Not signed in",
    headers={"WWW-Authenticate": "Bearer"},
)


def current_claims(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    verify: Annotated[TokenVerifier, Depends(get_token_verifier)],
) -> Claims:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise _UNAUTHORIZED
    try:
        claims = verify(credentials.credentials)
    except InvalidTokenError:
        raise _UNAUTHORIZED from None
    if not claims.sub or len(claims.sub) > 255:
        raise _UNAUTHORIZED
    return claims


def sub_hash(sub: str) -> str:
    return hashlib.sha256(sub.encode()).hexdigest()


def _too_many(wait: int) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail="Too many requests",
        headers={"Retry-After": str(wait)},
    )


def current_user(
    claims: Annotated[Claims, Depends(current_claims)],
    session: Annotated[Session, Depends(get_session)],
    now: Annotated[datetime, Depends(get_now)],
    limiter: Annotated[RateLimiter, Depends(get_user_limiter)],
    in_flight: Annotated[InFlightLimit, Depends(get_in_flight)],
) -> Iterator[User]:
    """The caller's row, created on first use. Rate-limited per user.

    A few requests per user may run at once. More are refused before they take a
    database connection, so one user's burst cannot use up the pool for everyone.
    """
    key = f"user:{sub_hash(claims.sub)}"
    wait = limiter.hit(key)
    if wait is not None:
        raise _too_many(wait)
    if not in_flight.enter(key):
        raise _too_many(1)
    try:
        yield _load_user(claims, session, now)
    finally:
        in_flight.leave(key)


def _load_user(claims: Claims, session: Session, now: datetime) -> User:

    # One request per user at a time, until this transaction ends. Two devices cannot
    # collide on the same rows, and a request that overlaps DELETE /me waits for it and
    # then sees the tombstone instead of creating the account again.
    session.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(claims.sub, 0))))

    tombstone = session.get(DeletedSubject, sub_hash(claims.sub))
    if tombstone is not None:
        if now - tombstone.deleted_at > TOMBSTONE_TTL:
            session.execute(
                delete(DeletedSubject).where(DeletedSubject.sub_hash == tombstone.sub_hash)
            )
        elif claims.issued_at is None or claims.issued_at <= tombstone.deleted_at:
            # A token from before the account was deleted must not bring it back.
            raise _UNAUTHORIZED

    name = claims.name[:200] if claims.name else None
    email = claims.email[:320] if claims.email else None
    session.execute(
        insert(User)
        .values(kc_sub=claims.sub, display_name=name, email=email)
        .on_conflict_do_nothing(index_elements=[User.kc_sub])
    )
    user = session.scalars(select(User).where(User.kc_sub == claims.sub)).one()
    if (user.display_name, user.email) != (name, email):
        user.display_name, user.email = name, email
    return user


CurrentUser = Annotated[User, Depends(current_user)]
DbSession = Annotated[Session, Depends(get_session)]
Now = Annotated[datetime, Depends(get_now)]
