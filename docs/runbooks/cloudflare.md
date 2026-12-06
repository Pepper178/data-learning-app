# Cloudflare: domain, tunnel and dashboard settings

The app is public only through Cloudflare Tunnel. The VM opens no inbound port:
`cloudflared` dials out to Cloudflare and forwards requests for `learn.<DOMAIN>` to
`caddy:8080` inside the Docker network. Everything here is on Cloudflare's Free plan.

Replace `<DOMAIN>` with your domain, e.g. `example.org`.

## 1. Add the domain (once)

1. Sign in at <https://dash.cloudflare.com> → **Add a domain** → enter `<DOMAIN>` →
   choose the **Free** plan.
2. At your domain registrar, replace the nameservers with the two that Cloudflare shows.
3. Wait until the domain shows **Active** (minutes to a few hours).

## 2. Create the tunnel and get its token

1. In the Cloudflare dashboard, open **Zero Trust**. On the first visit, pick any team
   name and the **Free** plan.
2. **Networks → Tunnels → Create a tunnel** → connector type **Cloudflared** → name it
   `learn` → **Save**.
3. On **Install and run a connector**, choose **Docker**. The command shown looks like

   ```
   docker run cloudflare/cloudflared:latest tunnel --no-autoupdate run --token eyJhIjoi...
   ```

   The token is the long string after `--token` (it starts with `eyJ`). Use the copy
   button, paste the command into a text editor, and copy the **whole** token from there:
   selecting it on screen often cuts it off. Do not run the command.
4. Put it in `deploy/.env` on the VM, on one line, without quotes, and turn the tunnel on:

   ```
   COMPOSE_PROFILES=tunnel
   TUNNEL_TOKEN=eyJ...
   ```

   Treat the token like a password. If it leaks, open the tunnel → **Refresh token**.

5. **"No connection detected yet"**: the dashboard waits for a connector before it lets
   you continue. If the stack is not running yet, start a temporary connector on the VM
   (it reads the token from the file, so the token never appears on the command line),
   then click **Continue** once the dashboard shows it connected:

   ```sh
   cd deploy
   docker run -d --name cf-setup --env-file <(grep '^TUNNEL_TOKEN=' .env) \
     cloudflare/cloudflared:2026.12.0 tunnel --no-autoupdate run
   docker logs cf-setup 2>&1 | grep 'Registered tunnel connection'   # expect 4 lines
   ```

   `Provided Tunnel token is not valid` means the token in `.env` is incomplete: copy it
   again. Remove the temporary connector after step 6: `docker rm -f cf-setup`.

6. **Public hostname** (also under the tunnel → **Public Hostname** → **Add**):
   - Subdomain: `learn`
   - Domain: `<DOMAIN>`
   - Path: empty
   - Service type: **HTTP**, URL: `caddy:8080`

   Save. Cloudflare creates the DNS record `learn.<DOMAIN>` itself. Until the stack runs,
   the site answers with a Cloudflare 502 error.

## Finding the settings

Open <https://dash.cloudflare.com>, select the account, then the domain. The pages below
are in the domain's left sidebar. The dashboard's search (top of the page) also finds
any page by name, e.g. "Edge Certificates".

## 3. SSL/TLS

- **SSL/TLS → Edge Certificates**: **Always Use HTTPS** on; **Minimum TLS Version**
  TLS 1.2. Leave Cloudflare's own HSTS setting off: Caddy already sends HSTS for this
  host only.
- **SSL/TLS → Overview** (encryption mode): leave the default. The mode applies to
  origins Cloudflare connects to directly; traffic for this site arrives through the
  tunnel, which is encrypted on its own.

## 4. Security

- **Security → Settings**, filter **Web application exploits**: the **Cloudflare Free
  Managed Ruleset** is on (turn it on and **Save** if not).
- **Security → Security rules → Create rule → Rate limiting rules**:
  - Rule name: `api-and-auth`
  - Field `URI Path`, operator `starts with`, value `/api/`; **Or** field `URI Path`,
    operator `starts with`, value `/auth/`
  - With the same characteristics: **IP**
  - When rate exceeds: 100 requests per 10 seconds
  - Then take action: **Block**, duration 10 seconds
  - **Deploy**. (The Free plan allows one rule, a 10-second period and a 10-second
    block.)
- **Bot Fight Mode**: leave it **off**. On the Free plan it cannot be bypassed for chosen
  paths, and Cloudflare notes it may challenge API traffic: the app calls `/api` and
  `/auth` in the background, so it can break sign-in and saving progress.

## 5. Caching (one rule, free plan)

By default Cloudflare caches static files by extension (`.js`, `.css`, fonts, images) and
follows the origin's `Cache-Control`: Caddy sends one year, immutable, for the
content-hashed files in `/assets/` (lessons are in these files), and `no-store` for `/api`.
Keycloak sets its own headers. HTML is not cached by default.

One cache rule lets Cloudflare keep a copy of the app's pages, so lessons stay readable
while the VM restarts or is briefly down. Caddy sends `max-age=0, stale-if-error=86400` for
the pages: Cloudflare checks with the origin on every request (a new release shows at
once) and, only if the origin fails, serves its last copy for up to a day.

1. Domain → **Caching → Cache Rules** → **Create rule**.
2. **Rule name**: `App pages: serve stale if origin is down`.
3. **Custom filter expression** → **Edit expression**, paste (with your domain):

   ```
   (http.host eq "learn.<DOMAIN>" and not starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/auth/"))
   ```

4. **Cache eligibility**: **Eligible for cache**.
5. **Edge TTL**: **Use cache-control header if present, bypass cache if not**.
6. **Browser TTL**: **Respect origin**.
7. **Serve stale content while revalidating**: leave on (default).
8. Leave everything else as it is → **Deploy**.

Do **not** turn on *Always Online*: it replaces this behaviour with Internet Archive
snapshots. Sign-in (`/auth`) and saving progress (`/api`) never come from the cache; while
the origin is down, signed-in learners see a notice that their progress will sync later.

## 6. Check from outside your network (e.g. a phone on mobile data)

- `https://learn.<DOMAIN>` loads, and **Sign in** works with GitHub.
- `curl -sI https://learn.<DOMAIN>/` shows `content-security-policy`,
  `strict-transport-security`, `x-content-type-options`, `referrer-policy`,
  `permissions-policy` and `x-frame-options`.
- `https://learn.<DOMAIN>/auth/admin/` returns 404: the Keycloak admin console is reachable
  only from the VM itself (see [deploy.md](deploy.md)).
- `curl -sI https://learn.<DOMAIN>/de` twice: the second answer shows
  `cf-cache-status: REVALIDATED` (or `HIT`), so the cache rule is active.
