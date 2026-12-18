"""Final-test attempts (task 13): synced inside the progress document."""

from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.schemas import MAX_FINALS
from tests.conftest import client_for
from tests.helpers import ATTEMPT, BANK_Q, final_attempt, progress_doc


def put_finals(client: TestClient, finals: dict[str, Any]) -> Any:
    return client.put("/api/progress", json=progress_doc(finals=finals))


def finals_of(client: TestClient) -> dict[str, Any]:
    finals: dict[str, Any] = client.get("/api/progress").json()["progress"]["finals"]
    return finals


def test_an_attempt_started_on_one_device_resumes_on_another(app: FastAPI) -> None:
    laptop, phone = client_for(app, "alice"), client_for(app, "alice")
    assert put_finals(laptop, {ATTEMPT: final_attempt()}).status_code == 200
    resumed = finals_of(phone)[ATTEMPT]
    assert [q["id"] for q in resumed["questions"]] == BANK_Q
    assert resumed["questions"][0]["order"] == [2, 0, 1, 3]
    assert resumed["answers"] == {BANK_Q[0]: {"answer": [1], "at": "2026-03-01T09:05:00Z"}}
    assert resumed["flags"] == [BANK_Q[1]]
    assert resumed["submittedAt"] is None


def test_the_later_copy_decides_flags_and_cleared_answers(alice: TestClient) -> None:
    put_finals(alice, {ATTEMPT: final_attempt()})
    later = final_attempt(
        updatedAt="2026-03-01T09:10:00Z",
        answers={BANK_Q[1]: {"answer": [0, 2], "at": "2026-03-01T09:10:00Z"}},
        flags=[],
    )
    put_finals(alice, {ATTEMPT: later})
    got = finals_of(alice)[ATTEMPT]
    assert got["answers"] == {BANK_Q[1]: {"answer": [0, 2], "at": "2026-03-01T09:10:00Z"}}
    assert got["flags"] == []


def test_an_older_copy_only_adds_newer_answers(alice: TestClient) -> None:
    put_finals(alice, {ATTEMPT: final_attempt(updatedAt="2026-03-01T09:30:00Z")})
    older = final_attempt(
        updatedAt="2026-03-01T09:20:00Z",
        answers={
            BANK_Q[0]: {"answer": [3], "at": "2026-03-01T09:01:00Z"},
            BANK_Q[2]: {"answer": [2], "at": "2026-03-01T09:20:00Z"},
        },
        flags=[],
    )
    put_finals(alice, {ATTEMPT: older})
    got = finals_of(alice)[ATTEMPT]
    assert got["answers"][BANK_Q[0]]["answer"] == [1]
    assert got["answers"][BANK_Q[2]]["answer"] == [2]
    assert got["flags"] == [BANK_Q[1]]


def test_a_submitted_attempt_never_changes(alice: TestClient) -> None:
    submitted = final_attempt(
        submittedAt="2026-03-01T10:00:00Z",
        updatedAt="2026-03-01T10:00:00Z",
        correct=1,
        total=3,
        passed=False,
    )
    put_finals(alice, {ATTEMPT: submitted})
    put_finals(
        alice,
        {
            ATTEMPT: final_attempt(
                updatedAt="2026-03-01T11:00:00Z",
                answers={BANK_Q[0]: {"answer": [0], "at": "2026-03-01T11:00:00Z"}},
            )
        },
    )
    got = finals_of(alice)[ATTEMPT]
    assert got["submittedAt"] == "2026-03-01T10:00:00Z"
    assert (got["correct"], got["total"], got["passed"]) == (1, 3, False)
    assert got["answers"][BANK_Q[0]]["answer"] == [1]


def test_submitting_takes_the_submitted_copy_whole(alice: TestClient) -> None:
    put_finals(alice, {ATTEMPT: final_attempt()})
    submitted = final_attempt(
        submittedAt="2026-03-01T10:00:00Z",
        updatedAt="2026-03-01T10:00:00Z",
        answers={BANK_Q[2]: {"answer": [1], "at": "2026-03-01T09:59:00Z"}},
        flags=[],
        correct=0,
        total=3,
        passed=False,
    )
    put_finals(alice, {ATTEMPT: submitted})
    got = finals_of(alice)[ATTEMPT]
    assert list(got["answers"]) == [BANK_Q[2]]
    assert got["passed"] is False


def test_answers_and_flags_outside_the_attempt_are_dropped(alice: TestClient) -> None:
    stray = "de6-spark/bank#not-drawn"
    attempt = final_attempt(
        answers={stray: {"answer": [0], "at": "2026-03-01T09:05:00Z"}}, flags=[stray]
    )
    put_finals(alice, {ATTEMPT: attempt})
    got = finals_of(alice)[ATTEMPT]
    assert got["answers"] == {}
    assert got["flags"] == []


def test_the_question_list_is_fixed_at_the_start(alice: TestClient) -> None:
    put_finals(alice, {ATTEMPT: final_attempt()})
    swapped = final_attempt(
        updatedAt="2026-03-01T09:40:00Z",
        questions=[{"id": "de6-spark/bank#other", "order": [0, 1, 2]}],
    )
    put_finals(alice, {ATTEMPT: swapped})
    assert [q["id"] for q in finals_of(alice)[ATTEMPT]["questions"]] == BANK_Q


def test_only_the_newest_attempts_are_kept(alice: TestClient) -> None:
    ids = [f"attempt-{i:04d}" for i in range(MAX_FINALS + 5)]
    for i, attempt_id in enumerate(ids):
        started = f"2026-02-{1 + i // 24:02d}T{i % 24:02d}:00:00Z"
        done = final_attempt(
            startedAt=started,
            updatedAt=started,
            submittedAt=started,
            correct=2,
            total=3,
            passed=True,
        )
        assert put_finals(alice, {attempt_id: done}).status_code == 200
    kept = finals_of(alice)
    assert len(kept) == MAX_FINALS
    assert set(kept) == set(ids[5:])


def test_limits_and_unknown_fields(alice: TestClient) -> None:
    too_many = {f"attempt-{i:04d}": final_attempt() for i in range(MAX_FINALS + 1)}
    assert put_finals(alice, too_many).status_code == 422
    long = final_attempt(
        questions=[{"id": f"de6-spark/bank#q{i}", "order": [0]} for i in range(101)]
    )
    assert put_finals(alice, {ATTEMPT: long}).status_code == 422
    assert put_finals(alice, {"Not An Id!": final_attempt()}).status_code == 422
    assert put_finals(alice, {ATTEMPT: final_attempt(syllabus="xx")}).status_code == 422
    assert put_finals(alice, {ATTEMPT: final_attempt(score=100)}).status_code == 422
    assert put_finals(alice, {ATTEMPT: final_attempt(questions=[])}).status_code == 422


def test_export_includes_attempts(alice: TestClient) -> None:
    put_finals(alice, {ATTEMPT: final_attempt()})
    exported = alice.get("/api/export").json()
    assert list(exported["progress"]["finals"]) == [ATTEMPT]


def test_bob_never_sees_alices_attempts(alice: TestClient, bob: TestClient) -> None:
    put_finals(alice, {ATTEMPT: final_attempt()})
    put_finals(bob, {ATTEMPT: final_attempt(flags=[])})
    assert finals_of(bob)[ATTEMPT]["flags"] == []
    assert finals_of(alice)[ATTEMPT]["flags"] == [BANK_Q[1]]


def test_every_syllabus_is_accepted(alice: TestClient) -> None:
    # The database check constraint (migration 0003) and the schema agree on the list.
    qs = [f"dbx3-transform/bank#q{i}" for i in range(3)]
    dbx = final_attempt(
        syllabus="dbx",
        questions=[{"id": q, "order": [0, 1, 2, 3]} for q in qs],
        answers={qs[0]: {"answer": [1], "at": "2026-03-01T09:05:00Z"}},
        flags=[],
    )
    assert put_finals(alice, {ATTEMPT: dbx}).status_code == 200
    assert finals_of(alice)[ATTEMPT]["syllabus"] == "dbx"
