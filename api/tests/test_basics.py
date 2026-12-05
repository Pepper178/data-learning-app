"""Health, auth gate, error shapes, metrics and logs."""

import json
import logging

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.main import create_app
from api.observability import JsonFormatter
from tests.conftest import Clock, client_for, make_app


def test_healthz(anon: TestClient) -> None:
    response = anon.get("/api/healthz")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_openapi_docs_are_not_exposed(anon: TestClient) -> None:
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert anon.get(path).status_code == 404


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/me"),
        ("DELETE", "/api/me"),
        ("GET", "/api/progress"),
        ("PUT", "/api/progress"),
        ("POST", "/api/answers"),
        ("GET", "/api/review/due"),
        ("POST", "/api/import"),
        ("GET", "/api/export"),
    ],
)
def test_every_user_endpoint_needs_a_token(anon: TestClient, method: str, path: str) -> None:
    response = anon.request(method, path, json={})
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    bad = anon.request(method, path, json={}, headers={"Authorization": "Bearer nonsense"})
    assert bad.status_code == 401


def test_without_task_07_every_token_is_rejected(database_url: str) -> None:
    """The shipped verifier refuses all tokens: no stub can sign anyone in."""
    from pydantic import SecretStr

    from api.config import Settings

    app = create_app(Settings(env="test", database_url=SecretStr(database_url)))
    client = TestClient(app)
    assert client.get("/api/me", headers={"Authorization": "Bearer tok:alice"}).status_code == 401


def test_no_endpoint_takes_a_user_id_from_the_request(app: FastAPI) -> None:
    from fastapi.routing import APIRoute

    for route in app.routes:
        if not isinstance(route, APIRoute):
            continue
        assert "{" not in route.path, route.path
        body = route.body_field
        names = set(body.field_info.annotation.model_fields) if body else set()  # type: ignore[union-attr]
        query = {p.name for p in route.dependant.query_params}
        assert not {n for n in names | query if "user" in n.lower() or n == "sub"}, route.path


def test_validation_errors_do_not_echo_input(alice: TestClient) -> None:
    marker = "do-not-echo-this"
    response = alice.post("/api/answers", json={"questionId": marker * 20, "source": "x"})
    assert response.status_code == 422
    assert marker not in response.text
    assert all(set(e) == {"loc", "msg", "type"} for e in response.json()["detail"])


def test_unexpected_errors_are_generic(database_url: str, clock: Clock) -> None:
    app = make_app(database_url, clock)

    @app.get("/api/boom")
    def boom() -> None:
        raise RuntimeError("secret internals")

    response = client_for(app, None).get("/api/boom")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}
    assert "secret" not in response.text


def test_metrics_only_for_direct_internal_requests(anon: TestClient) -> None:
    anon.get("/api/healthz")
    direct = anon.get("/api/metrics")
    assert direct.status_code == 200
    assert "api_requests_total" in direct.text
    proxied = anon.get("/api/metrics", headers={"X-Forwarded-For": "203.0.113.9"})
    assert proxied.status_code == 404


def test_request_logs_are_json_without_personal_data(
    alice: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.handler.setFormatter(JsonFormatter())
    with caplog.at_level(logging.INFO):
        alice.get("/api/me", params={"q": "secret-query"})
    lines = [json.loads(line) for line in caplog.text.splitlines() if line]
    # Only the server's loggers: the test client logs its own requests.
    lines = [line for line in lines if line["logger"].startswith(("api", "uvicorn", "sqlalchemy"))]
    request = next(line for line in lines if line["message"] == "request")
    assert request["route"] == "/api/me"
    assert request["status"] == 200
    text = json.dumps(lines)
    for leak in ("alice", "example.test", "testclient", "secret-query", "Bearer"):
        assert leak not in text


def test_rate_limit_per_user(database_url: str, clock: Clock) -> None:
    app = make_app(database_url, clock, rate_limit_user=3)
    alice, bob = client_for(app, "alice"), client_for(app, "bob")
    assert [alice.get("/api/me").status_code for _ in range(4)] == [200, 200, 200, 429]
    assert alice.get("/api/me").headers["retry-after"].isdigit()
    assert bob.get("/api/me").status_code == 200


def test_rate_limit_per_ip(database_url: str, clock: Clock) -> None:
    app = make_app(database_url, clock, rate_limit_ip=5)
    client = client_for(app, None)
    codes = [client.get("/api/healthz").status_code for _ in range(6)]
    assert codes == [200] * 5 + [429]
