"""Server-side progress rules: review schedule, XP, days, mastery, merge, import."""

from typing import Any

from fastapi.testclient import TestClient

from tests.helpers import LESSON, Q1, Q2, answer, progress_doc

# The clock starts at 2026-03-02 02:00 UTC = 09:00 in UTC+7 (tz offset 420).


def test_wrong_answer_is_due_from_local_midnight_tomorrow(alice: TestClient, clock: Any) -> None:
    out = alice.post("/api/answers", json=answer(Q1, False)).json()
    assert out["review"] == {"box": 0, "due": "2026-03-02T17:00:00Z"}  # 03-03 00:00 +07
    assert out["day"] == "2026-03-02"
    assert alice.get("/api/review/due").json()["questionIds"] == []
    clock.advance(hours=15)  # 17:00 UTC
    assert alice.get("/api/review/due").json()["questionIds"] == [Q1]


def test_reviews_climb_the_boxes_then_retire(alice: TestClient, clock: Any) -> None:
    alice.post("/api/answers", json=answer(Q1, False))
    clock.advance(days=1)
    assert alice.post("/api/answers", json=answer(Q1, True, "review")).json()["review"]["box"] == 1
    clock.advance(days=3)
    assert alice.post("/api/answers", json=answer(Q1, True, "review")).json()["review"]["box"] == 2
    clock.advance(days=7)
    assert alice.post("/api/answers", json=answer(Q1, True, "review")).json()["review"] is None
    clock.advance(days=1)
    alice.post("/api/answers", json=answer(Q1, False, "review"))
    assert alice.get("/api/progress").json()["progress"]["review"] == {}


def test_a_wrong_review_resets_to_box_0(alice: TestClient, clock: Any) -> None:
    alice.post("/api/answers", json=answer(Q1, False))
    clock.advance(days=1)
    alice.post("/api/answers", json=answer(Q1, True, "review"))
    clock.advance(days=3)
    out = alice.post("/api/answers", json=answer(Q1, False, "review")).json()
    assert out["review"]["box"] == 0


def test_xp_and_days(alice: TestClient, clock: Any) -> None:
    assert alice.post("/api/answers", json=answer(Q1, True)).json()["xp"] == 10
    assert alice.post("/api/answers", json=answer(Q1, True)).json()["xp"] == 10
    assert alice.post("/api/answers", json=answer(Q2, False)).json()["xp"] == 10
    assert alice.post("/api/answers", json=answer(Q2, True, "review")).json()["xp"] == 15
    clock.advance(hours=16)  # 18:00 UTC = 01:00 next day in UTC+7
    alice.post("/api/answers", json=answer(Q1, True))
    assert alice.get("/api/progress").json()["progress"]["days"] == ["2026-03-02", "2026-03-03"]


def test_mastered_after_a_correct_review_three_days_after_proficient(
    alice: TestClient, clock: Any
) -> None:
    alice.put(
        "/api/progress",
        json=progress_doc(
            lessons={
                LESSON: {
                    "step": 10,
                    "steps": 11,
                    "updatedAt": "2026-03-02T02:00:00Z",
                    "proficientAt": "2026-03-02T02:00:00Z",
                }
            },
            review={Q2: {"box": 1, "due": "2026-03-04T17:00:00Z"}},
        ),
    )
    clock.advance(days=2)
    alice.post("/api/answers", json=answer(Q2, True, "review"))
    lessons = alice.get("/api/progress").json()["progress"]["lessons"]
    assert "masteredAt" not in lessons[LESSON] or lessons[LESSON]["masteredAt"] is None
    clock.advance(days=1)
    alice.post("/api/answers", json=answer(Q1, True, "review"))
    lessons = alice.get("/api/progress").json()["progress"]["lessons"]
    assert lessons[LESSON]["masteredAt"] == "2026-03-05T02:00:00Z"


def test_put_progress_last_write_wins_per_record(alice: TestClient) -> None:
    def put(at: str, correct: bool, step: int) -> dict[str, Any]:
        body = progress_doc(
            questions={Q1: {"answer": [0], "correct": correct, "at": at, "firstCorrect": correct}},
            lessons={LESSON: {"step": step, "steps": 11, "updatedAt": at}},
        )
        response = alice.put("/api/progress", json=body)
        assert response.status_code == 200, response.text
        progress: dict[str, Any] = response.json()["progress"]
        return progress

    put("2026-03-01T10:00:00Z", False, 3)
    p = put("2026-03-01T12:00:00Z", True, 5)
    assert p["questions"][Q1]["correct"] is True
    assert p["questions"][Q1]["firstCorrect"] is False  # from the earlier record
    assert p["lessons"][LESSON]["step"] == 5
    p = put("2026-03-01T11:00:00Z", False, 1)  # older: ignored
    assert p["questions"][Q1]["correct"] is True
    assert p["lessons"][LESSON]["step"] == 5


def test_future_client_times_are_clamped_to_the_server_clock(alice: TestClient) -> None:
    body = progress_doc(
        lessons={LESSON: {"step": 2, "steps": 11, "updatedAt": "2099-01-01T00:00:00Z"}}
    )
    p = alice.put("/api/progress", json=body).json()["progress"]
    assert p["lessons"][LESSON]["updatedAt"] == "2026-03-02T02:00:00Z"


def test_import_merges_browser_progress_once(alice: TestClient) -> None:
    browser = progress_doc(
        questions={
            Q1: {
                "answer": [1],
                "correct": False,
                "at": "2026-03-01T08:00:00Z",
                "firstCorrect": False,
            }
        },
        review={Q1: {"box": 0, "due": "2026-03-01T17:00:00Z"}},
        days=["2026-03-01"],
        xp=40,
    )
    first = alice.post("/api/import", json=browser)
    assert first.status_code == 200
    progress = first.json()["progress"]
    assert progress["xp"] == 40
    assert progress["days"] == ["2026-03-01"]
    assert alice.get("/api/review/due").json()["questionIds"] == [Q1]
    assert alice.get("/api/me").json()["importedAt"] == "2026-03-02T02:00:00Z"
    assert alice.post("/api/import", json=browser).status_code == 409


def test_export_contains_profile_and_progress(alice: TestClient) -> None:
    alice.post("/api/answers", json=answer(Q1, True))
    data = alice.get("/api/export").json()
    assert data["kind"] == "data-learning-app/account-export"
    assert data["user"]["email"] == "alice@example.test"
    assert Q1 in data["progress"]["questions"]
