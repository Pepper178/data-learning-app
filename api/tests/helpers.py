"""Shared request bodies and seeding for API tests."""

from typing import Any

from fastapi.testclient import TestClient

LESSON = "de6-spark/05-data-skew"
Q1 = f"{LESSON}#s0"
Q2 = f"{LESSON}#s9q1"
EXAM_Q = "de6-spark/exam#q0"
ATTEMPT = "6f1c2b9e-0d4a-4c43-9d0e-5b8f3a1e7c21"
BANK_Q = [f"de6-spark/bank#q{i}" for i in range(3)]


def final_attempt(**overrides: Any) -> dict[str, Any]:
    """An open final-test attempt with 3 questions and one answer."""
    return {
        "syllabus": "de",
        "startedAt": "2026-03-01T09:00:00Z",
        "updatedAt": "2026-03-01T09:05:00Z",
        "questions": [{"id": q, "order": [2, 0, 1, 3]} for q in BANK_Q],
        "answers": {BANK_Q[0]: {"answer": [1], "at": "2026-03-01T09:05:00Z"}},
        "flags": [BANK_Q[1]],
        **overrides,
    }


def answer(qid: str, correct: bool, source: str = "lesson", tz: int = 420) -> dict[str, Any]:
    return {
        "questionId": qid,
        "source": source,
        "answer": [0 if correct else 1],
        "correct": correct,
        "tzOffsetMinutes": tz,
    }


def progress_doc(**parts: Any) -> dict[str, Any]:
    return {"version": 1, **parts}


def seed(client: TestClient) -> dict[str, Any]:
    """Give a user a row in every user-owned table; returns their progress."""
    assert client.post("/api/answers", json=answer(Q1, False)).status_code == 200
    assert client.post("/api/answers", json=answer(Q2, True)).status_code == 200
    body = progress_doc(
        lessons={
            LESSON: {"step": 4, "steps": 11, "updatedAt": "2026-03-01T10:00:00Z"},
        },
        exams=[
            {
                "componentId": "de6-spark",
                "answered": 15,
                "correct": 12,
                "total": 15,
                "at": "2026-03-01T11:00:00Z",
            }
        ],
        finals={ATTEMPT: final_attempt()},
    )
    response = client.put("/api/progress", json=body)
    assert response.status_code == 200, response.text
    progress: dict[str, Any] = response.json()["progress"]
    return progress
