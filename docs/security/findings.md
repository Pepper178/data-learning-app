# Security findings — task 10 (2026-12-06)

Tested: local stack (`learn-dev`, built from branch
`feat/task-10-security`) and prod `https://learn.<DOMAIN>` (passive checks only).
Test accounts only: `pt-a`, `pt-b`, `e2e` (local realm). No real learner data touched.

## Findings

| ID | Title | Severity (CVSS 3.1) | Status |
|---|---|---|---|
| F-01 | Per-IP rate limit shared by every visitor behind the tunnel | Medium 5.3 `AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L` | **Fixed** 680f59a, retest pass |
| F-02 | Access token accepted up to 5 min after sign-out | Low 3.1 `AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:N/A:N` | Accepted (exceptions.md) |
| F-03 | SSH accepts passwords; owner account has no SSH key | Medium 4.3 `AV:A/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:L` (LAN only) | **Fixed** 2026-12-06 by the owner (key added, deploy/ssh-hardening.sh), retest pass |
| F-04 | Keycloak pages: CSP without `default-src` | Low 3.1 `AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:N/A:N` | **Fixed** 0d367ac (Caddy sets a full policy), retest pass locally |
| F-05 | pip in the API runtime image (6 fixable CVEs, medium/low) | Low 2.0 (not reachable at runtime) | **Fixed** 53a8a3d, Trivy retest: 0 fixable |
| F-06 | No release-age / trust policy for npm dependencies (Semgrep supply-chain rules) | Low | **Fixed** 14a93b0 |
| F-07 | Keycloak reflects any Origin with credentials (CORS) on realm, discovery, JWKS, userinfo | Low 3.1 `AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:N/A:N` (ZAP rates High; data is public, userinfo needs a bearer token) | **Fixed** 4e1b599, retest pass |

No high or critical findings.

### F-01 Per-IP rate limit shared behind the tunnel

- Steps: from cloudflared's address on the edge network, send 305 requests to
  `/api/healthz` with `CF-Connecting-IP: A`, then one with `CF-Connecting-IP: B`.
  Before the fix B got **429** (same bucket); spoofing `X-Forwarded-For` didn't matter.
- Cause: Caddy's `reverse_proxy` appended its peer (cloudflared) to `X-Forwarded-For`;
  uvicorn trusts only Caddy, so it took cloudflared's IP as the client for every request.
- Impact: one client sending 300 requests/min locks every visitor out of the API (and the
  public health check) for up to a minute.
- Fix: Caddy sends `X-Forwarded-For {client_ip}` to the API and Keycloak (its resolved IP:
  `CF-Connecting-IP`, trusted only from cloudflared's fixed address).
- Retest: `429 429 200` (A blocked, A with forged XFF still blocked, B allowed).
- Regression: `scripts/e2e-auth.sh` step "Per-IP rate limit behind the tunnel (F-01)",
  runs in CI job `e2e-auth`.
- Side effect: Keycloak login-error events now log the visitor's real IP (was cloudflared's).
  Mention in the privacy page (task 11).

### F-03 SSH accepts passwords

- `ssh -o PreferredAuthentications=none x@<vm>` → `Permission denied (publickey,password)`;
  `~/.ssh/authorized_keys` of the owner is empty; `/etc/ssh/sshd_config.d/50-cloud-init.conf`
  (root-only) most likely sets `PasswordAuthentication yes`.
- Mitigated today by ufw (SSH from the LAN only).
- Fix (owner): add a key (runbook deploy.md § SSH keys only), log in with it, run
  `sudo deploy/ssh-hardening.sh` (keys only, no root login, MaxAuthTries 3, no X11), test a
  second login before closing the first session.
- Retest (2026-12-06): `Permission denied (publickey)` for any user, root included;
  `00-hardening.conf` in place; owner key in `authorized_keys`.

### F-07 Keycloak CORS reflects any origin

- Steps: `curl -H 'Origin: https://evil.example' .../auth/realms/learn/.well-known/openid-configuration`
  → `Access-Control-Allow-Origin: https://evil.example`, `Access-Control-Allow-Credentials: true`
  (also realm info, certs, userinfo). Found by the ZAP full active scan (plugin 40040, High).
- Impact: low. The endpoints return public metadata and keys; userinfo needs a bearer token
  that another site cannot read (tokens are in memory only, never cookies).
- Fix: Caddy drops all `Access-Control-*` headers from Keycloak (app and Keycloak share one
  origin); `form-action 'self'` added to Keycloak's CSP at the same time.
- Regression: `scripts/e2e-auth.sh` step "No CORS on Keycloak or the API (F-07)" (CI `e2e-auth`).

## Checklist (OWASP ASVS L2 as reference)

### Access control

| Test | Result |
|---|---|
| AC-1…5 IDOR with two users on every endpoint (`/api/progress`, `/export`, `/review/due`, `/me`, `/answers`, `/import`): B never sees A's data; user ids in body (422) or query (ignored) | Pass |
| AC-6 HTTP verb tampering on every path (PATCH/DELETE/PUT/POST/OPTIONS/TRACE), method-override headers | Pass (405/401; overrides ignored) |
| AC-7 every data endpoint without a token → 401 | Pass |
| AC-8 forced browsing: `/api/metrics`, `/api/docs`, `/api/redoc`, `/api/openapi.json`, `/auth/metrics`, `/auth/health` → 404; `/auth/admin/*`, `/auth/realms/master/*` from the edge → 404 (e2e-auth.sh); Grafana bound to 127.0.0.1:3000; Uptime Kuma not deployed | Pass |

### Authentication and session

| Test | Result |
|---|---|
| AU-1 forged tokens: `alg:none` (2 forms), tampered `sub`, expired claims, wrong `aud`, HS256 confusion, garbage, empty → 401 | Pass |
| AU-2/3/4 Basic auth, token in cookie, token in query string → 401 (bearer header only; no cookie auth → no CSRF surface on the API) | Pass |
| AU-5 `redirect_uri` manipulation: foreign host, `host.evil`, `host@evil`, `//evil`, embedded URL, `javascript:`, other port, path traversal → Keycloak "invalid redirect" | Pass |
| AU-6 PKCE downgrade: missing `code_challenge` and `plain` method refused | Pass |
| AU-7 `post_logout_redirect_uri` to foreign hosts refused | Pass |
| AU-8 tokens from other clients of the realm (`admin-cli`) refused by the API (`azp` check); `account*` clients cannot use password grant | Pass |
| AU-9 replay after sign-out: refresh token → `invalid_grant`; access token valid until expiry (≤5 min) | Pass with F-02 (accepted) |
| AU-10 session fixation: Keycloak issues a new `AUTH_SESSION_ID` per flow; cookies `Secure; HttpOnly; SameSite=None`, path `/auth/realms/learn/` | Pass |
| AU-11 CSRF on state-changing calls: API uses bearer tokens only, CORS closed | Pass |

### Injection

| Test | Result |
|---|---|
| IJ-1 sqlmap (local, level 3–5, risk 2) on `/api/answers` and `/api/progress` JSON fields, GET params and headers | Pass (nothing injectable) |
| IJ-2 stored/reflected XSS via display name: Keycloak rejects `<`/`>` in names (400); React renders names as text; unit test `auth-ui.test.tsx` "hostile display name" | Pass |
| IJ-3 markdown/link injection in content: allow-listed elements, raw HTML escaped, https-only links (`Markdown.test.tsx`); content comes from reviewed YAML | Pass |
| IJ-4 header injection: CRLF in query and path → no injected header | Pass |

### Input handling

| Test | Result |
|---|---|
| IN-1 3 MB body → 413 (cap 256 KB) | Pass |
| IN-2 100 000-deep arrays, 20 000-deep objects → 400, no 500, no hang | Pass |
| IN-3 negative / huge / float / NaN numbers, RTL-override, NUL, homoglyph ids, option index 1e9, naive datetime → 422; year-9999 timestamps clamped to server time | Pass |
| IN-4 huge timezone offset → 422 | Pass |
| IN-5/6 invalid UTF-8, wrong content type → 422 | Pass |
| IN-7 validation errors don't echo input | Pass |
| IN-8 rate-limit bypass via `X-Forwarded-For` spoofing | **F-01** found and fixed |

### Configuration

| Test | Result |
|---|---|
| CFG-1 security headers on prod: CSP (no `unsafe-inline` for the app), HSTS 1 y, nosniff, Referrer-Policy, Permissions-Policy, X-Frame-Options DENY | Pass |
| CFG-2 CSP effectiveness: app pages strict; Keycloak pages F-04 fixed, `unsafe-inline` accepted (exceptions.md) | Pass (with exception) |
| CF-1/2 CORS: foreign-origin preflight and GET on the API get no `Access-Control-Allow-Origin`; Keycloak endpoints: **F-07** found and fixed | Pass after fix |
| CF-3 cookie flags (see AU-10) | Pass |
| ER-1/2 error pages: API 404 generic JSON, no stack; Keycloak unknown realm no version; `server: cloudflare` only | Pass |
| CFG-3 directory listing (`/assets/` → 404) | Pass |
| CFG-4 `.git`, `.env`, `server-status` → app shell (no file served); no source maps (`.map` 404, no `sourceMappingURL`) | Pass |
| CFG-TLS Cloudflare: TLS 1.1 refused, TLS 1.2/1.3 OK, http → 301 https | Pass |

### Infrastructure

| Test | Result |
|---|---|
| INF-1 open ports: nmap from the LAN (owner's laptop, task 08) → only 22/tcp; `ss` on the VM: only :22 non-loopback | Pass |
| INF-2 no docker socket mounted in any container | Pass |
| INF-3 no privileged containers; all `cap_drop: ALL`, no-new-privileges, read-only, non-root, memory/CPU limits | Pass |
| INF-4 `/proc` of other containers: each container sees only its own processes (4–5 PIDs); secrets only via `docker inspect` (docker group = owner only) | Pass |
| INF-5 SSH: keys only, no root login | **F-03** found and fixed |
| INF-6 backup encryption: age, private key off the VM; restore drill passed (task 09) | Pass |

### Privacy

| Test | Result |
|---|---|
| PR-1 export returns only the caller's data | Pass (AC-2) |
| PR-2 delete really deletes: no API rows for the user, no orphan rows in any per-user table, Keycloak user gone; only a hash of `sub` kept (`deleted_subjects`) | Pass |
| PR-3 logs (prod and local, 7 days): no JWTs, no emails, no Authorization headers in api/caddy/keycloak/cloudflared logs | Pass |

## Automated scans

| Scan | Target | Result |
|---|---|---|
| gitleaks (full history) | repo | 0 leaks |
| pnpm audit / pip-audit | lockfiles | 0 vulnerabilities |
| Trivy fs (all severities) | repo | only "no HEALTHCHECK in Dockerfile" (LOW; healthchecks are in compose) |
| Trivy images (deployed tag 2588843) | 6 images | 0 fixable high/critical; unfixed highs reviewed in exceptions.md; fixable mediums fixed (pip) or excepted |
| Semgrep p/default + OWASP (all severities) | repo | supply-chain settings (fixed, F-06); 2 non-literal RegExp warnings (validator fixed; test file ignored) |
| CodeQL | repo | added this task; first results on the PR |
| ZAP baseline (passive) | prod | 0 high; mediums only on Keycloak sign-in and Cloudflare `/cdn-cgi/` (accepted); 0 unaccepted (scripts/zap-check.py) |
| ZAP full active scan | local | 1 High (F-07, fixed). Rescan after the fix: 137 rules pass, 0 high; mediums only on Keycloak sign-in (10202, 10055 `unsafe-inline`, accepted); 0 unaccepted |
| ZAP API scan, authenticated (pt-b token, OpenAPI from code) | local | 119 rules pass; 0 medium+; low: CORP header missing on `/api/healthz`, content type on `/` (informational) |

## Local test setup (reverted)

For the scans, the local stack temporarily had: password grant on client `web`, 1 h access
tokens, API rate limits lifted, users `pt-a`/`pt-b`. All reverted on 2026-12-06 after the
scans (lifespan 300 s, password grant off, users and their API rows deleted, default limits).
