# data-learning-app

A free, open theory-learning web app for data engineering and DataOps on an on-prem,
open-source stack.

- `web/`: React + TypeScript + Vite app
- `api/`: FastAPI service (progress, review queue, account)
- `content/`: lessons as YAML, validated by `pnpm content:check`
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
