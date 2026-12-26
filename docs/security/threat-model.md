# Threat model — Pepper Learn

Checked 2026-12-06 against release `main` (task 10); updated 2026-12-26 after the second round.
STRIDE per entry point; every threat maps to the control that answers it and where it is
verified (test id from [findings.md](findings.md) § Checklist, or CI job).

## System

```
Browser ──HTTPS──> Cloudflare edge ──tunnel──> cloudflared ──HTTP──> Caddy :8080 ─┬─> web (static, in Caddy)
                                                (edge net .20)        (edge .10,    ├─> api:8000 ──> postgres (db app)
                                                                       internal .10) └─> keycloak:8080 ─> postgres (db keycloak)
                                                                                                    └──> github.com (OIDC broker)
Owner ──SSH (LAN only)──> VM ──127.0.0.1:80──> Caddy (admin paths) · 127.0.0.1:3000 Grafana
GitHub Actions ──push──> GHCR images ──pull──> VM (make update)
backup ──pg_dump | age──> /data/learn-backups ──rclone──> Cloudflare R2
```

Networks: `internal` (no internet: api, postgres), `egress` (keycloak, backup, blackbox),
`edge` (caddy, cloudflared), `monitoring` (internal). Only Caddy publishes a port, on
127.0.0.1. ufw denies all inbound except SSH from the LAN.

## Assets

| Asset | Where | Why it matters |
|---|---|---|
| Learner accounts | Keycloak DB (`user_entity`, GitHub link), API `users` (sub hash link, display name, email) | Personal data; account takeover |
| Progress | API DB (answers, lessons, review, exams, daily activity) | Integrity and privacy of each learner's record |
| Keycloak admin | master realm, admin console | Full control of sign-in, could mint tokens |
| VM | Ubuntu host, Docker | Everything above; `docker` group = root |
| Secrets | `deploy/.env` on the VM (DB passwords, GitHub client secret, `api-admin` client secret, tunnel token, R2 keys, Grafana password) | Lead to the assets above |
| Backups | VM disk + R2 bucket, age-encrypted | Copy of all personal data |
| Build pipeline | GitHub repo, Actions, GHCR images | A poisoned image runs in prod |

## Trust boundaries

1. Internet → Cloudflare → tunnel → Caddy (untrusted input enters).
2. Caddy → API / Keycloak (headers from Caddy are trusted: X-Forwarded-For set by Caddy).
3. API → Postgres (role `app`, own DB only).
4. Keycloak ↔ GitHub (OIDC broker, outbound only).
5. Owner laptop → VM (SSH, LAN).
6. GitHub Actions → GHCR → VM (supply chain).
7. VM → R2 (backups, encrypted before they leave).

## STRIDE per entry point

### 1. Browser → web app (`/`)

| Threat | Example | Control | Verified |
|---|---|---|---|
| S | Phishing copy of the site | Single host behind Cloudflare, HSTS 1 y, sign-in only through Keycloak on the same origin | ZAP baseline; CF-checks |
| T | Injected script via lesson text or display name | Content is YAML from the repo (reviewed PRs); Markdown allow-list + https-only links; React text rendering; no `dangerouslySetInnerHTML`; CSP without `unsafe-inline` | Markdown.test.tsx, auth-ui.test.tsx (hostile name), XSS checklist |
| T | Clickjacking | `frame-ancestors 'none'`, `X-Frame-Options DENY` (silent-renew: same origin only) | headers check, e2e |
| R | Learner denies an action | Server stores timestamps per record; no money or irreversible action besides own deletion (confirmed twice) | — (low value) |
| I | Token theft from storage | Tokens only in memory (`InMemoryWebStorage`); anonymous progress in localStorage holds no secrets | code review |
| I | Source maps / `.git` / `.env` exposure | Build emits no maps; Caddy serves only `/srv/web`; unknown paths return the app shell | CFG checks |
| D | Flood of page loads | Cloudflare edge; static files cached by browser | — |
| E | — | No privileged client-side roles | — |

### 2. `/api/*` (FastAPI)

| Threat | Example | Control | Verified |
|---|---|---|---|
| S | Forged / `alg:none` / other-client / expired token | PyJWT with JWKS from Keycloak, RS256/ES256 only (no HS/none), issuer, audience `api`, `azp` = `web`, expiry | AU-1, AU-8, test_oidc.py |
| S | Token after sign-out | Refresh token revoked at sign-out; access token ≤ 5 min | AU-9, exception F-02 |
| T | Change another learner's progress (IDOR) | User derived only from JWT `sub`; no ids in paths; `extra="forbid"` | AC-1…AC-5, test_isolation.py |
| T | SQL injection | SQLAlchemy bound parameters; strict Pydantic patterns on every id | sqlmap (local), IN-3 |
| T | Mass assignment | `extra="forbid"` on every model | AC-3 |
| R | Dispute over own data | Export endpoint returns everything stored | PR-1 |
| I | Read others' data | Every query filters by `user.id` | AC-2, test_isolation.py |
| I | Leaks in errors / logs | Generic errors, validation errors without input echo; JSON logs without IPs, tokens, emails | IN-7, ER-1, PR-3, test_basics.py |
| I | `/api/metrics`, `/docs` exposure | Docs disabled; Caddy 404s `/api/metrics`; API refuses proxied metrics requests | AC-8, test_basics.py |
| D | Big or nested bodies; floods | 256 KB body cap, JSON depth error = 400; per-user 120/min and per-IP 300/min limits with the real client IP | IN-1, IN-2, F-01 regression in e2e-auth.sh |
| D | One user's burst uses up the database pool | At most 4 requests per user at once, refused before a connection is taken | F-09, test_concurrency.py |
| I | A request during deletion brings the account back | Requests of one user run one at a time; the "deleted" mark is checked after the wait | F-08, test_concurrency.py |
| I | Learner data in error logs | Database errors are logged without values | F-12, test_error_logs.py |
| T | Delete another learner's account | `DELETE /me` deletes only the token's `sub`; the Keycloak user id is checked to be a UUID before it goes into a URL | test_delete.py, test_keycloak_admin.py |
| T | Delete from a stolen or left-open session | `DELETE /me` needs `auth_time` at most 10 min old (else 403 `reauth_required`; the app asks GitHub again in a popup); the app also asks to type `delete` | test_delete.py |
| E | Act as admin | No admin role for learners. The API's own Keycloak client `api-admin` can only manage users (see § Account deletion) | apply-realm.sh |

### 3. `/auth/*` (Keycloak)

| Threat | Example | Control | Verified |
|---|---|---|---|
| S | Password guessing | No local registration; GitHub only; brute-force detection (10 failures) | config review |
| S | Open redirect / code theft via `redirect_uri` | Redirect URIs limited to the three sign-in pages; PKCE S256 required | AU-5, AU-6, AU-7, F-11 |
| S | Session fixation | Keycloak issues a new session on sign-in; auth session cookie HttpOnly + Secure | CF-3 |
| T | CSRF on sign-in forms | `session_code`/`tab_id` one-time values (ZAP false positive) | exception ZAP 10202 |
| R | Who signed in when | Keycloak login error events in logs (with client IP, rotated) | PR-3 note |
| R | Who changed or deleted a Keycloak user | Admin events on for realm `learn` (without request bodies) | apply-realm.sh |
| I | Admin console / master realm | Caddy allows `/auth/admin` and `/auth/realms/master` only from the host gateway; tunnel traffic 404 | e2e-auth.sh edge check, AC-8 |
| I | Health/metrics | Not routed (404) | AC-8 |
| D | Login floods | Cloudflare edge; Keycloak memory/CPU limits | — |
| E | Admin takeover | Admin only via SSH tunnel to 127.0.0.1; bootstrap admin password in `.env` (600) | e2e-auth.sh |

### 4. Cloudflare Tunnel / Caddy edge

| Threat | Example | Control | Verified |
|---|---|---|---|
| S | Spoofed client IP (`X-Forwarded-For`, `CF-Connecting-IP`) | Caddy trusts `CF-Connecting-IP` only from cloudflared's fixed IP and sends upstream a single `X-Forwarded-For` | F-01 (fixed), e2e-auth.sh |
| T | TLS downgrade | Cloudflare: Always Use HTTPS, min TLS 1.2; HSTS from Caddy | CFG-TLS |
| I | Directly reaching origin | No inbound ports; tunnel is outbound-only | nmap (22 only) |
| D | Volumetric | Cloudflare free plan | out of scope |
| E | Tunnel token stolen → serve another site on our host | Token only in `.env` (600) on the VM | secrets review |

### 5. SSH / VM

| Threat | Example | Control | Verified |
|---|---|---|---|
| S | Password guessing on SSH | ufw: SSH from LAN only; keys only, no root login (deploy/ssh-hardening.sh) | INF-5 |
| T | Container escape | Non-root, read-only, `cap_drop: ALL`, no-new-privileges, no docker socket, not privileged, own PID namespaces | INF-2…INF-4 |
| I | Secrets via `/proc` or `docker inspect` | Separate PID namespaces; only the owner is in the `docker` group | INF-4 |
| D | Disk full | DiskAlmostFull alert, log rotation | monitoring |
| E | Kernel/package CVEs | unattended-upgrades | vm-setup.sh |

### 6. CI / supply chain

| Threat | Example | Control | Verified |
|---|---|---|---|
| S | Malicious dependency release | Lockfiles; pnpm 1-day minimum release age, trust-policy no-downgrade, no exotic subdeps; Dependabot 7-day cooldown | pnpm install, dependabot.yml |
| T | Tampered action / tool | Actions pinned by SHA; Trivy, gitleaks, Syft checksum-verified | ci.yaml review |
| T | Tampered image in GHCR | Images built only on main after all checks; SBOM + provenance attested (Sigstore) | `gh attestation verify` |
| I | Secrets committed | gitleaks pre-commit + CI (full history) | SC-1 |
| E | PR from a fork gets write tokens | `permissions: contents: read` default; `persist-credentials: false`; publish only on push to main | ci.yaml review |
| — | Known CVEs | Trivy fs + images per PR (high+, fixable), weekly on main's images; CodeQL; Semgrep | SC-2…SC-6 |

### 7. Backups

| Threat | Example | Control | Verified |
|---|---|---|---|
| I | Dump read from disk or R2 | age encryption while writing; private key only with the owner | task 09 drill, INF-6 |
| T | Backup tampered | R2 token scoped to one bucket; restore drill compares counts | task 09 drill |
| D | Backups missing | BackupMissing / BackupOffsiteMissing alerts | monitoring |

## Account deletion (decision, 2026-12-11)

The app deletes accounts itself, so learners never see a Keycloak page or a password
field for it. The API needs a way to remove the Keycloak user, and that means one
confidential client, which the original plan ("confidential client: none") did not have.
The owner accepted this trade-off.

- **Client:** `api-admin` in realm `learn`, client credentials only (no browser flows), with
  the realm-management role `manage-users` and nothing else. Full scope is off: its tokens
  carry only that role, plus the `kc-admin-api` scope and audience that Keycloak 26.8.2+
  requires for the admin REST API (other admin calls, such as listing clients, get 403). Created by
  `deploy/keycloak/apply-realm.sh` after each deploy; its secret is `KC_API_ADMIN_SECRET` in
  `deploy/.env` (never in Git, passed to Keycloak on stdin, given only to the `api` container).
- **What a leaked secret allows:** in realm `learn` only, deleting users, reading their
  names and emails, and changing their GitHub link (taking over a learner's progress). Not the
  master realm, realm settings or clients.
- **Why the exposure is small:** Caddy refuses `/auth/admin/*` from the tunnel, so the admin
  API is usable only from inside the VM's networks. Whoever is in the `api` container can
  already read the `app` database, which holds the same names and emails.
- **Order:** the Keycloak user is deleted first. If that fails, nothing is deleted and the
  learner can retry (502). If it succeeds and the app delete then fails, the learner signs in
  as a new user and deletes again.
- **Controls:** recent sign-in (10 min) for `DELETE /me`; per-user rate limit; admin events
  log every user change; rotation is `openssl rand -hex 32` into `.env`, then `make update`.
- **Review:** at the next pentest round, or if a second confidential client is ever proposed.
