"""Requests of one user at the same time: no errors, and a deleted account stays deleted."""

import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, func, select

from api.models import User
from tests.conftest import client_for


def at_once(n: int, call: Callable[[], int]) -> list[int]:
    gate = threading.Barrier(n)

    def go(_: int) -> int:
        gate.wait()
        return call()

    with ThreadPoolExecutor(n) as pool:
        return sorted(pool.map(go, range(n)))


RECORD = {"answer": [0], "correct": True, "firstCorrect": True, "at": "2026-03-01T09:00:00Z"}


def test_only_one_import_wins(alice: TestClient) -> None:
    alice.get("/api/me")  # the account exists already
    body = {"questions": {f"race/{i}": RECORD for i in range(20)}, "xp": 10}
    codes = at_once(4, lambda: alice.post("/api/import", json=body).status_code)
    assert codes == [200] + [409] * 3


def test_the_same_answer_sent_twice_at_once(alice: TestClient) -> None:
    alice.get("/api/me")
    body = {"questionId": "race/a", "source": "lesson", "answer": [0], "correct": True}
    codes = at_once(4, lambda: alice.post("/api/answers", json=body).status_code)
    assert codes == [200] * 4
    # The first correct answer counts once.
    assert alice.get("/api/progress").json()["progress"]["xp"] == 10


@pytest.mark.parametrize("method", ["GET", "PUT"])
def test_a_request_during_deletion_does_not_bring_the_account_back(
    app: FastAPI, alice: TestClient, engine: Engine, method: str
) -> None:
    """The request arrives after the rows are deleted but before that is committed."""
    from api import service

    assert alice.get("/api/me").status_code == 200
    deleted, codes = threading.Event(), []
    real: Any = service.delete_user

    def late() -> None:
        deleted.wait(5)
        codes.append(client_for(app, "alice").request(method, "/api/progress", json={}).status_code)

    request = threading.Thread(target=late)

    def slow_delete(session: Any, *args: Any) -> None:
        real(session, *args)
        session.flush()
        deleted.set()
        request.join(1)  # give the other request time to reach the database

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(service, "delete_user", slow_delete)
        request.start()
        assert alice.delete("/api/me").status_code == 204
    request.join(10)

    assert codes == [401]
    with engine.connect() as conn:
        assert conn.scalar(select(func.count()).where(User.kc_sub == "alice")) == 0


def test_a_burst_from_one_user_leaves_room_for_others(
    app: FastAPI, alice: TestClient, bob: TestClient
) -> None:
    from api import service

    assert alice.get("/api/me").status_code == 200
    inside, release = threading.Event(), threading.Event()
    real: Any = service.load_state

    def slow(*args: Any) -> Any:
        inside.set()
        release.wait(20)
        return real(*args)

    codes: list[int] = []
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(service, "load_state", slow)
        burst = [
            threading.Thread(target=lambda: codes.append(alice.get("/api/progress").status_code))
            for _ in range(20)
        ]
        for t in burst:
            t.start()
        assert inside.wait(10)
        # Alice's extra requests are refused at once; Bob is served meanwhile.
        for t in burst:
            t.join(0.5)
        assert codes == [429] * 16
        assert bob.get("/api/me").status_code == 200
        release.set()
        for t in burst:
            t.join(20)
    assert sorted(codes) == [200] * 4 + [429] * 16
    # The places are free again afterwards.
    assert alice.get("/api/progress").status_code == 200
