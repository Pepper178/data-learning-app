# api

FastAPI service for progress, attempts, review queue and account export/delete.
All endpoints live under `/api`; every user endpoint derives the user from the
verified token (`api.auth.current_user`), never from the request.

```sh
uv sync
uv run pytest            # starts Postgres 17 in Docker (testcontainers)
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

Local database (from `deploy/`): copy `.env.example` to `.env`, fill in the passwords,
then `make dev-up`. Point the API at it and migrate:

```sh
export API_DATABASE_URL=postgresql+psycopg://app:<APP_DB_PASSWORD>@127.0.0.1:5432/app
uv run alembic upgrade head
uv run uvicorn api.main:app --reload
```

| Setting (env) | Default | Meaning |
|---|---|---|
| `API_DATABASE_URL` | none | SQLAlchemy URL (required) |
| `API_MAX_BODY_BYTES` | 262144 | larger request bodies get 413 |
| `API_RATE_LIMIT_IP` / `API_RATE_LIMIT_USER` | 300 / 120 | requests per minute |
| `API_CLOCK_SKEW_SECONDS` | 300 | client times further ahead are clamped to now |
| `API_LOG_LEVEL` | INFO | JSON logs on stdout, no personal data |
