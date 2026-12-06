# Monitoring

Compose profile `monitoring` (add it to `COMPOSE_PROFILES` in `deploy/.env`, set
`MONITOR_DB_PASSWORD` and `GRAFANA_ADMIN_PASSWORD`, run `make -C deploy db-init` once on an
existing database, then `make -C deploy update`).

| Service | What it does |
|---|---|
| Prometheus | scrapes everything every 15 s, keeps 30 days (max 2 GB), evaluates the alert rules |
| Grafana | the dashboard **Pepper Learn**, on `127.0.0.1:3000` only |
| node-exporter | VM CPU, memory, disks; also reads the backup status written by the backup service |
| postgres-exporter | database sizes and activity, through the read-only role `monitor` (`pg_monitor`) |
| blackbox | checks the public URL and `/api/healthz` from outside in (out to Cloudflare and back through the tunnel), and Keycloak and API health inside |

Also scraped: the API's `/api/metrics` (requests by route and status, latency) and
cloudflared's tunnel metrics. Neither is reachable from the internet.

## Open the dashboard

```sh
ssh -L 3000:127.0.0.1:3000 <user>@<vm>
```

Then <http://127.0.0.1:3000>, user `admin`, password `GRAFANA_ADMIN_PASSWORD` from
`deploy/.env`. The home dashboard is **Pepper Learn**:

- **Firing alerts**: empty means all good.
- Public site up, last backup (local and R2), tunnel connections.
- Traffic, API 5xx share, API latency (p50/p95), public check latency.
- Database size, disk used, memory, CPU.

## Alerts

Rules in `deploy/monitoring/rules.yml`. They show in the *Firing alerts* panel (and in
Prometheus); there are no push notifications.

| Alert | Fires when |
|---|---|
| SiteDown | a public check fails for 2 min |
| ApiDown | the API stops answering for 1 min |
| KeycloakDown | Keycloak is not ready for 2 min |
| ApiErrorRate | more than 2 % of API responses are 5xx for 5 min |
| DiskAlmostFull | `/` or `/data` is more than 80 % full for 10 min |
| BackupMissing | no complete backup for 26 h |
| BackupOffsiteMissing | no copy to R2 for 26 h (also while R2 is not configured) |
| TunnelDown | cloudflared has no connection to Cloudflare for 2 min |
| CertificateExpiringSoon | the public certificate expires within 14 days |
| MonitoringTargetDown | node-exporter or postgres-exporter is down for 5 min |

To get notified on your phone instead of looking at the dashboard, add Alertmanager with a
Telegram or email receiver and point Prometheus at it (`alerting:` in
`deploy/monitoring/prometheus.yml`).
