"""Unknown fields are rejected (422) and oversized bodies refused (413)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.helpers import LESSON, Q1, answer, progress_doc

UNKNOWN: list[tuple[str, str, dict[str, Any]]] = [
    ("PUT", "/api/progress", progress_doc(userId=1)),
    (
        "PUT",
        "/api/progress",
        progress_doc(
            lessons={
                LESSON: {"step": 0, "steps": 1, "updatedAt": "2026-03-01T00:00:00Z", "owner": 2}
            }
        ),
    ),
    (
        "PUT",
        "/api/progress",
        progress_doc(review={Q1: {"box": 0, "due": "2026-03-01T00:00:00Z", "userId": 3}}),
    ),
    ("POST", "/api/answers", answer(Q1, True) | {"userId": 1}),
    ("POST", "/api/answers", answer(Q1, True) | {"at": "2020-01-01T00:00:00Z"}),
    ("POST", "/api/import", progress_doc(sub="someone-else")),
]


@pytest.mark.parametrize(("method", "path", "body"), UNKNOWN)
def test_unknown_fields_are_rejected(
    alice: TestClient, method: str, path: str, body: dict[str, Any]
) -> None:
    response = alice.request(method, path, json=body)
    assert response.status_code == 422, response.text


@pytest.mark.parametrize(
    "body",
    [
        answer("x" * 201, True),
        answer("Bad Id With Spaces", True),
        answer(Q1, True) | {"answer": list(range(11))},
        answer(Q1, True) | {"answer": [10]},
        answer(Q1, True) | {"tzOffsetMinutes": 10_000},
        answer(Q1, True) | {"source": "admin"},
    ],
)
def test_out_of_range_values_are_rejected(alice: TestClient, body: dict[str, Any]) -> None:
    assert alice.post("/api/answers", json=body).status_code == 422


def test_naive_timestamps_are_rejected(alice: TestClient) -> None:
    body = progress_doc(lessons={LESSON: {"step": 0, "steps": 1, "updatedAt": "2026-03-01T00:00"}})
    assert alice.put("/api/progress", json=body).status_code == 422


def big_body() -> bytes:
    return b'{"version": 1, "xp": 0' + b" " * (300 * 1024) + b"}"


def test_oversized_body_by_content_length(alice: TestClient) -> None:
    response = alice.put(
        "/api/progress", content=big_body(), headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 413


def test_oversized_body_streamed_without_length(alice: TestClient) -> None:
    def chunks() -> Iterator[bytes]:
        data = big_body()
        for i in range(0, len(data), 16 * 1024):
            yield data[i : i + 16 * 1024]

    response = alice.put(
        "/api/progress", content=chunks(), headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 413


def test_too_many_records_are_rejected(alice: TestClient) -> None:
    lessons = {
        f"de6-spark/{i % 100:02d}-l{i}": {
            "step": 0,
            "steps": 1,
            "updatedAt": "2026-03-01T00:00:00Z",
        }
        for i in range(1001)
    }
    assert alice.put("/api/progress", json=progress_doc(lessons=lessons)).status_code == 422
