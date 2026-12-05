"""Authorization: user A can never read, change, export or delete anything of user B."""

from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response

from tests.helpers import EXAM_Q, LESSON, Q1, answer, progress_doc, seed

Call = Callable[[TestClient], Response]

# Every endpoint, called by Bob with requests that would touch Alice's records if
# the API trusted anything but the token: same question and lesson ids, her name.
CALLS: dict[str, Call] = {
    "GET /me": lambda c: c.get("/api/me"),
    "GET /progress": lambda c: c.get("/api/progress"),
    "PUT /progress": lambda c: c.put(
        "/api/progress",
        json=progress_doc(
            questions={
                Q1: {
                    "answer": [0],
                    "correct": True,
                    "at": "2030-01-01T00:00:00Z",
                    "firstCorrect": True,
                }
            },
            lessons={LESSON: {"step": 0, "steps": 11, "updatedAt": "2030-01-01T00:00:00Z"}},
            review={Q1: {"box": 2, "due": "2030-01-01T00:00:00Z"}},
            xp=999_999,
        ),
    ),
    "POST /answers": lambda c: c.post("/api/answers", json=answer(Q1, True, "review")),
    "POST /answers (exam)": lambda c: c.post("/api/answers", json=answer(EXAM_Q, False, "exam")),
    "GET /review/due": lambda c: c.get("/api/review/due"),
    "POST /import": lambda c: c.post("/api/import", json=progress_doc(xp=5)),
    "GET /export": lambda c: c.get("/api/export"),
    "DELETE /me": lambda c: c.delete("/api/me"),
}


def snapshot(client: TestClient) -> Any:
    response = client.get("/api/export")
    assert response.status_code == 200
    data = response.json()
    data.pop("exportedAt")
    return data


@pytest.mark.parametrize("name", list(CALLS))
def test_bob_cannot_see_or_touch_alices_data(
    name: str, alice: TestClient, bob: TestClient, clock: Any
) -> None:
    seed(alice)
    clock.advance(days=2)
    before = snapshot(alice)

    response = CALLS[name](bob)
    assert response.status_code < 400, response.text

    # Nothing Bob gets back mentions Alice or her data.
    assert "alice" not in response.text.lower()
    if name in ("GET /progress", "GET /export"):
        empty = {"version": 1, "questions": {}, "lessons": {}, "exams": [], "review": {}}
        assert response.json()["progress"] | empty == response.json()["progress"]
        assert response.json()["progress"]["xp"] == 0
    if name == "GET /review/due":
        assert response.json()["questionIds"] == []

    # Alice's data is exactly as it was.
    assert snapshot(alice) == before


def test_each_user_sees_only_their_own_profile(alice: TestClient, bob: TestClient) -> None:
    assert alice.get("/api/me").json()["displayName"] == "Name alice"
    assert bob.get("/api/me").json()["displayName"] == "Name bob"
    seed(alice)
    assert bob.get("/api/progress").json()["progress"]["questions"] == {}
    assert bob.get("/api/export").json()["user"]["email"] == "bob@example.test"
