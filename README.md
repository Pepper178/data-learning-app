# data-learning-app

A free, open theory-learning web app for DE and DataOps on an on-prem,
open-source stack.

- `web/`: React + TypeScript + Vite app
- `api/`: FastAPI service (progress, review queue, account)
- `content/`: lessons as YAML, validated by `pnpm content:check`
- `deploy/`: Docker Compose stack (Caddy, Keycloak, API, Postgres)
- `security/`: accepted security exceptions

## Develop

Requires Node 26, pnpm 12 and uv.

```sh
pnpm install
pnpm dev            # web app
pnpm test           # web unit tests
pnpm content:check  # validate lessons
pnpm build
(cd api && uv run pytest)
pre-commit install  # gitleaks, ruff, prettier, source-material check
```

## Full stack with sign-in

`pnpm dev` runs the app without sign-in. To run everything (Caddy, Keycloak, the
API and Postgres) on <http://localhost:8080>, with Docker:

```sh
scripts/e2e-auth.sh   # builds the app, starts the stack, runs the sign-in tests
```

The first run writes `deploy/.env.e2e` with random local passwords. Afterwards the
stack keeps running. Manage it with
`make -C deploy <target> ENV_FILE=.env.e2e`, using `dev-up`, `dev-down`, `logs` or
`test-user TEST_USER=me TEST_PASS=...`.

Google and GitHub sign-in need OAuth apps. Put their client ids and secrets in
`deploy/.env` (see `deploy/.env.example`). Without them, the login page offers
only the password form, which is used for local test users.
