"""DELETE /me removes every row of the user, at once, and the old token cannot return."""

from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, column, func, inspect, select, text
from sqlalchemy import table as sa_table

from api.models import Base, User
from tests.conftest import client_for
from tests.helpers import seed


def user_id(engine: Engine, sub: str) -> int | None:
    with engine.connect() as conn:
        return conn.scalar(select(User.id).where(User.kc_sub == sub))


def rows_per_table(engine: Engine, uid: int) -> dict[str, int]:
    """Row count for the user in every table that has a user_id column, plus users."""
    counts: dict[str, int] = {}
    insp = inspect(engine)
    with engine.connect() as conn:
        for table in insp.get_table_names():
            columns = {c["name"] for c in insp.get_columns(table)}
            if "user_id" in columns:
                t = sa_table(table, column("user_id"))
                query = select(func.count()).select_from(t).where(t.c.user_id == uid)
                counts[table] = conn.scalar(query) or 0
        users = sa_table("users", column("id"))
        query = select(func.count()).select_from(users).where(users.c.id == uid)
        counts["users"] = conn.scalar(query) or 0
    return counts


def test_delete_me_removes_every_row(
    app: FastAPI, alice: TestClient, bob: TestClient, engine: Engine, clock: Any
) -> None:
    seed(alice)
    seed(bob)
    uid = user_id(engine, "alice")
    assert uid is not None
    before = rows_per_table(engine, uid)
    # Every user table really had data, so the zero counts below mean something.
    user_tables = {t.name for t in Base.metadata.sorted_tables if "user_id" in t.c}
    assert set(before) == user_tables | {"users"}
    assert all(n > 0 for n in before.values()), before

    bob_before = rows_per_table(engine, user_id(engine, "bob") or 0)
    assert alice.delete("/api/me").status_code == 204

    assert set(rows_per_table(engine, uid).values()) == {0}
    assert rows_per_table(engine, user_id(engine, "bob") or 0) == bob_before

    # The same (older) token cannot recreate the account.
    assert alice.get("/api/me").status_code == 401
    assert user_id(engine, "alice") is None

    # Signing in again later (a token issued after the deletion) starts fresh.
    clock.advance(minutes=5)
    again = client_for(app, "alice", issued_at=int(clock.now.timestamp()))
    assert again.get("/api/progress").json()["progress"]["questions"] == {}


def test_tombstones_hold_no_subject_id(alice: TestClient, engine: Engine) -> None:
    alice.get("/api/me")
    alice.delete("/api/me")
    with engine.connect() as conn:
        stored = conn.execute(text("SELECT sub_hash FROM deleted_subjects")).scalars().all()
    assert len(stored) == 1
    assert "alice" not in stored[0]
    assert len(stored[0]) == 64


def test_delete_removes_the_keycloak_user_first(app: FastAPI, alice: TestClient) -> None:
    alice.get("/api/me")
    assert alice.delete("/api/me").status_code == 204
    assert app.state.identity.deleted == ["alice"]


def test_delete_needs_a_recent_sign_in(app: FastAPI, engine: Engine, clock: Any) -> None:
    signed_in = int(clock.now.timestamp())
    clock.advance(minutes=11)
    stale = client_for(app, "alice", auth_time=str(signed_in))
    stale.get("/api/me")
    response = stale.delete("/api/me")
    assert response.status_code == 403
    assert response.json()["detail"] == "reauth_required"
    # A token with no auth_time at all is treated the same way.
    assert client_for(app, "alice", auth_time="-").delete("/api/me").status_code == 403
    assert app.state.identity.deleted == []
    assert user_id(engine, "alice") is not None

    # Nine minutes after signing in is still recent enough.
    recent = client_for(app, "alice", auth_time=str(int(clock.now.timestamp()) - 540))
    assert recent.delete("/api/me").status_code == 204


def test_keycloak_failure_keeps_everything(app: FastAPI, alice: TestClient, engine: Engine) -> None:
    seed(alice)
    uid = user_id(engine, "alice")
    assert uid is not None
    before = rows_per_table(engine, uid)
    app.state.identity.fail = True
    assert alice.delete("/api/me").status_code == 502
    assert rows_per_table(engine, uid) == before
    assert alice.get("/api/me").status_code == 200


def test_delete_is_off_without_keycloak_admin(app: FastAPI, alice: TestClient) -> None:
    app.state.identity = None
    alice.get("/api/me")
    assert alice.delete("/api/me").status_code == 503
    assert alice.get("/api/me").status_code == 200
