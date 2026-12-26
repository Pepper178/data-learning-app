"""Dates at the edges of what Postgres and Python can hold are clamped, never a 500."""

import pytest
from fastapi.testclient import TestClient

EXTREMES = ["0001-01-01T00:00:00+14:00", "9999-12-31T23:59:59-14:00", "0001-01-01T00:00:00Z"]


@pytest.mark.parametrize("at", EXTREMES)
def test_extreme_dates(alice: TestClient, at: str) -> None:
    record = {"answer": [0], "correct": True, "firstCorrect": True, "at": at}
    lesson = {"step": 1, "steps": 2, "updatedAt": at, "completedAt": at}
    final = {
        "syllabus": "de",
        "startedAt": at,
        "updatedAt": at,
        "submittedAt": at,
        "questions": [{"id": "a/b", "order": [0, 1]}],
        "answers": {"a/b": {"answer": [0], "at": at}},
    }
    body = {
        "questions": {"a/b": record},
        "lessons": {"de1-postgres/03-mvcc": lesson},
        "exams": [{"componentId": "x", "answered": 1, "correct": 1, "total": 1, "at": at}],
        "review": {"a/b": {"box": 1, "due": at}},
        "days": ["0001-01-01", "9999-12-31"],
        "finals": {"attempt-0001": final},
    }
    assert alice.put("/api/progress", json=body).status_code == 200
    due = alice.get("/api/export").json()["progress"]["review"]["a/b"]["due"]
    assert "2000-01-01" <= due[:10] <= "2100-01-01"
