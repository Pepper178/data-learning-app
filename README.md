# Pepper Learn

A free, open theory-learning web app for DE and DataOps on an on-prem,
open-source stack.

- `web/`: React + TypeScript + Vite app
- `api/`: FastAPI service (progress, review queue, account)
- `content/`: lessons as YAML, validated by `pnpm content:check`
- `deploy/`: Docker Compose stack (Caddy, Keycloak, API, Postgres, cloudflared, backup,
  monitoring)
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
scripts/e2e-auth.sh   # builds the images, starts the stack, runs the sign-in tests
```

The first run writes `deploy/.env.e2e` with random local passwords. Afterwards the
stack keeps running. Manage it with
`make -C deploy <target> ENV_FILE=.env.e2e`, using `dev-up`, `dev-down`, `logs` or
`test-user TEST_USER=me TEST_PASS=...`.

GitHub sign-in needs a GitHub app: see
[docs/runbooks/github-app.md](docs/runbooks/github-app.md). Put its client id and
secret in `deploy/.env.e2e` for the local stack (`deploy/.env` on the VM). Without them, the login page offers
only the password form, which is used for local test users.

The local stack is the Compose project `learn-dev`; it shares fixed subnets with the
production stack, so run one of them at a time on a machine.

## Deploy

Production is one Ubuntu VM running `deploy/compose.yaml`, reachable only through
Cloudflare Tunnel. Step by step: [docs/runbooks/deploy.md](docs/runbooks/deploy.md),
[cloudflare.md](docs/runbooks/cloudflare.md) (domain, tunnel, dashboard settings) and
[github-app.md](docs/runbooks/github-app.md) (sign-in). On every merge to `main`, CI pushes the images to GHCR, tagged with
the commit SHA.

```sh
sudo LAN_CIDR=<lan>/24 deploy/vm-setup.sh   # once: Docker, firewall, updates (review it first)
cp deploy/.env.example deploy/.env          # fill in the secrets, GitHub app and TUNNEL_TOKEN
make -C deploy update                       # pull main, deploy its images, roll back on failure
make -C deploy ps                           # health of every service
```

Backups (nightly, encrypted with age, copied to Cloudflare R2) and monitoring (Prometheus,
Grafana) are Compose profiles: [backup-restore.md](docs/runbooks/backup-restore.md),
[monitoring.md](docs/runbooks/monitoring.md). Before going public: [launch.md](docs/runbooks/launch.md).

`make update` pulls the images, runs the migrations, restarts the stack and waits for
every healthcheck; if the new release is not healthy, it starts the previous one again.
Migrations must stay compatible with the previous release, because a rollback does not
undo them.

## Licence

- **Code** (everything except `content/`) is licensed under the
  [Apache License 2.0](LICENSE).
- **Lessons** (`content/`: lessons, exams, labs, cheat sheets, question banks) are licensed under
  [Creative Commons Attribution-NonCommercial-ShareAlike 4.0](content/LICENSE)
  (CC BY-NC-SA 4.0): share and adapt them for non-commercial use, credit Pepper Learn, and share
  your changes under the same licence.

The books and documents listed on the site's Sources page belong to their authors and
publishers; they are not part of this repository.
