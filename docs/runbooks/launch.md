# Launch checklist

Go through this once before announcing the site, and again after any big change to the
stack. Tick each box only after checking it yourself; write the date and anything unusual
in the PR or your ops notes.

## Data and recovery

- [ ] **Backups run**: Grafana → *Pepper Learn* dashboard shows the last backup (local and
      R2) less than 26 hours old.
- [ ] **Restore drill passed** in the last month ([backup-restore.md](backup-restore.md),
      "Restore drill"): restored user counts match the live ones.
- [ ] **Backup key** (`age` private key) is in your password manager **and** on an offline
      copy. Without it, no backup can be restored.
- [ ] **Secrets** from `deploy/.env` are in your password manager (needed to rebuild the VM).

## Monitoring

- [ ] **Alerts work**: stop the API (`docker stop learn-api-1`), wait 2 minutes, see
      *ApiDown* in the dashboard's *Firing alerts* panel, start it again
      (`make -C deploy up`), see the alert clear ([monitoring.md](monitoring.md)).
- [ ] **No firing alerts** right now.
- [ ] **Disk**: `/` and the backup disk below 80 %.

## Security

- [ ] **Security review closed**: no open high or critical findings in
      `docs/security/findings.md`; every accepted risk in `security/exceptions.md` has an
      expiry date in the future.
- [ ] **CI green on `main`**, including the weekly security workflow (Trivy on the deployed
      images and the ZAP baseline on the site).
- [ ] **SSH keys only**: `ssh -o PreferredAuthentications=none x@<vm>` answers
      `Permission denied (publickey)` ([deploy.md](deploy.md), "SSH keys only").
- [ ] **Nothing open but SSH**: from another machine on your network,
      `nmap -Pn <vm>` shows only `22/tcp`.
- [ ] **Keycloak admin console** answers only through the SSH tunnel;
      `https://learn.<DOMAIN>/auth/admin/` returns 404.
- [ ] **Private vulnerability reporting** is on (repo → Settings → Security) and
      `https://learn.<DOMAIN>/.well-known/security.txt` shows the contact.

## Site and domain

- [ ] **DNS live**: `https://learn.<DOMAIN>` loads from a phone on mobile data.
- [ ] **TLS**: `http://` redirects to `https://`; TLS 1.2 is the minimum
      ([cloudflare.md](cloudflare.md), section 3).
- [ ] **Cache rule** active ([cloudflare.md](cloudflare.md), section 5): a second
      `curl -sI https://learn.<DOMAIN>/de` shows `cf-cache-status: REVALIDATED` or `HIT`.
- [ ] **Sign-in** with GitHub works end to end: sign in, answer a question, sign out, sign
      in on another device, the progress is there. Then delete that test account on
      `/account` if you do not want to keep it.
- [ ] **Footer links** (Sources, Privacy, Terms, Account, licences) all open.
- [ ] **Sharing**: paste a link to `/de` in a chat app; the Data Engineering image and title
      show. `https://learn.<DOMAIN>/sitemap.xml` lists full `https://` URLs.
- [ ] **Small screen and keyboard**: on a phone, a lesson reads well; on a computer, a
      lesson can be completed with the keyboard only.

## Owner sign-off

- [ ] **Privacy notice** (`/privacy`) reviewed against the data-protection laws that apply
      to you (including Vietnam's), and it matches what the site does.
- [ ] **Terms** (`/terms`) reviewed.
- [ ] **Lesson licence** (CC BY-NC-SA 4.0) and code licence (Apache 2.0) are the ones you
      want.
- [ ] Sign-off recorded (date, who) in the launch PR.
