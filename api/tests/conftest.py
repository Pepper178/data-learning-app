"""A real Postgres 17 (testcontainers), migrated with Alembic, and app clients.

Tokens in tests are ``tok:<sub>[:<issued-at epoch>[:<auth-time epoch or ->]]``; a fake
verifier stands in for Keycloak. Without an auth time the sign-in happened "now" (the
test clock); ``-`` means the token has no ``auth_time``. A fake Keycloak admin records
deleted users.
"""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import Engine, create_engine, text
from testcontainers.community.postgres import PostgresContainer

from alembic import command
from api.auth import Claims, InvalidTokenError, TokenVerifier, get_token_verifier
from api.clock import get_now
from api.config import Settings
from api.keycloak_admin import IdentityError
from api.main import create_app

API_DIR = Path(__file__).resolve().parents[1]
POSTGRES_IMAGE = "postgres:17.12-alpine"


@pytest.fixture(scope="session")
def postgres() -> Iterator[PostgresContainer]:
    with PostgresContainer(POSTGRES_IMAGE, driver="psycopg") as pg:
        yield pg


def alembic_config(url: str) -> Config:
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_DIR / "alembic"))
    cfg.attributes["configure_logger"] = False
    cfg.attributes["url"] = url
    return cfg


def migrate(engine: Engine, revision: str = "head", down: bool = False) -> None:
    cfg = alembic_config(str(engine.url))
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        if down:
            command.downgrade(cfg, revision)
        else:
            command.upgrade(cfg, revision)


@pytest.fixture(scope="session")
def database_url(postgres: PostgresContainer) -> str:
    url: str = postgres.get_connection_url()
    engine = create_engine(url)
    migrate(engine)
    engine.dispose()
    return url


@pytest.fixture(scope="session")
def engine(database_url: str) -> Iterator[Engine]:
    eng = create_engine(database_url)
    yield eng
    eng.dispose()


class Clock:
    def __init__(self) -> None:
        self.now = datetime(2026, 3, 2, 2, 0, tzinfo=UTC)

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **kw: float) -> None:
        self.now += timedelta(**kw)


@pytest.fixture
def clock() -> Clock:
    return Clock()


def fake_verifier(clock: Clock) -> TokenVerifier:
    def verify(token: str) -> Claims:
        parts = token.split(":")
        if len(parts) < 2 or parts[0] != "tok" or not parts[1]:
            raise InvalidTokenError("bad token")
        issued = datetime.fromtimestamp(int(parts[2]), UTC) if len(parts) > 2 else None
        auth_time: datetime | None = clock()
        if len(parts) > 3:
            auth_time = None if parts[3] == "-" else datetime.fromtimestamp(int(parts[3]), UTC)
        sub = parts[1]
        return Claims(
            sub=sub,
            name=f"Name {sub}",
            email=f"{sub}@example.test",
            issued_at=issued,
            auth_time=auth_time,
        )

    return verify


class FakeKeycloak:
    def __init__(self) -> None:
        self.deleted: list[str] = []
        self.fail = False

    def delete_user(self, sub: str) -> None:
        if self.fail:
            raise IdentityError("keycloak down")
        self.deleted.append(sub)


def make_app(database_url: str, clock: Clock, **overrides: object) -> FastAPI:
    values: dict[str, object] = {"rate_limit_ip": 100_000, "rate_limit_user": 100_000}
    values.update(overrides)
    settings = Settings(env="test", database_url=SecretStr(database_url), **values)  # type: ignore[arg-type]
    app = create_app(settings)
    verifier = fake_verifier(clock)
    app.dependency_overrides[get_token_verifier] = lambda: verifier
    app.dependency_overrides[get_now] = lambda: clock()
    app.state.identity = FakeKeycloak()
    return app


@pytest.fixture
def app(database_url: str, clock: Clock, engine: Engine) -> Iterator[FastAPI]:
    yield make_app(database_url, clock)
    with engine.begin() as conn:
        conn.execute(
            text(
                "TRUNCATE users, answers, lesson_progress, exam_attempts, review_items,"
                " daily_activity, deleted_subjects RESTART IDENTITY CASCADE"
            )
        )


def client_for(
    app: FastAPI, sub: str | None, issued_at: int | None = None, auth_time: str | None = None
) -> TestClient:
    c = TestClient(app, raise_server_exceptions=False)
    if sub is not None:
        token = f"tok:{sub}" + (f":{issued_at}" if issued_at is not None else "")
        if auth_time is not None:
            token += ("" if issued_at is not None else ":0") + f":{auth_time}"
        c.headers["Authorization"] = f"Bearer {token}"
    return c


@pytest.fixture
def alice(app: FastAPI) -> TestClient:
    return client_for(app, "alice")


@pytest.fixture
def bob(app: FastAPI) -> TestClient:
    return client_for(app, "bob")


@pytest.fixture
def anon(app: FastAPI) -> TestClient:
    return client_for(app, None)
