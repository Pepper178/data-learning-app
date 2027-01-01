# Deploy runbook

Production is one Ubuntu 24.04 VM running Docker Compose (`deploy/compose.yaml`, project
`learn`), public only through Cloudflare Tunnel. Local development uses the project
`learn-dev` (`make dev-up`); both use the same fixed Docker subnets, so run one of them
at a time on a machine.

On every merge to `main`, CI pushes five images to GHCR, tagged with the commit SHA:
`learn-postgres`, `learn-keycloak`, `learn-api`, `learn-caddy` (with the web app built in)
and `learn-cloudflared`.

## First deployment

1. **VM baseline.** Read `deploy/vm-setup.sh`, then run it once from the repo root
   (`LAN_CIDR` is the network you SSH from; the firewall keeps SSH open from there only):

   ```sh
   sudo LAN_CIDR=192.168.1.0/24 deploy/vm-setup.sh
   ```

   It installs Docker if missing, sets up ufw (deny inbound, SSH from the LAN), limits
   published container ports to the LAN, and turns on unattended upgrades, time sync and
   Docker log rotation (this restarts Docker once). Run it again any time: it is
   idempotent, and it only adds firewall rules, never removes them.

   **SSH keys only.** Then switch SSH to keys (no passwords, no root login). From your
   own computer, create a key if you have none and copy it to the VM:

   ```sh
   ssh-keygen -t ed25519                                   # once, on your computer
   ssh-copy-id <user>@<vm>                                 # Linux / macOS
   # Windows PowerShell:
   type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh <user>@<vm> "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
   ```

   Log in again (`ssh <user>@<vm>`): it must not ask for your account password (a
   passphrase for the key is fine). Then, in that session, run
   `sudo deploy/ssh-hardening.sh` and test a new login from a second terminal before
   closing the first. The script refuses to run while your account has no key.

2. **Images.** If the GHCR packages are private, make them public (package → *Package
   settings* → *Change visibility*; they hold no secrets), or log the VM in once with a
   token that has only `read:packages`: `docker login ghcr.io -u <github-user>`.

3. **Cloudflare tunnel**: [cloudflare.md](cloudflare.md), sections 1–2.

4. **GitHub app** for `https://learn.<DOMAIN>`: [github-app.md](github-app.md).

5. **Settings.** `cp deploy/.env.example deploy/.env`, then fill in every value. Generate
   each password with the command at the top of the file. `chmod 600 deploy/.env`.

6. **Deploy:**

   ```sh
   make -C deploy update
   make -C deploy ps          # every service "healthy", cloudflared included
   ```

   On an empty database, Keycloak imports the realm `learn` with the GitHub app from
   `.env`, and the API's migrations create the `app` schema.

   It also points the admin console's sign-in (the `master` realm) at `ADMIN_URL`,
   because the public address blocks that realm (`deploy/keycloak/set-admin-url.sh`;
   by hand: `make -C deploy admin-url`).

7. **Backups and monitoring**: [backup-restore.md](backup-restore.md) (age key pair, R2
   bucket) and [monitoring.md](monitoring.md) (Grafana).

8. **Cloudflare dashboard settings and the outside checks**: [cloudflare.md](cloudflare.md),
   sections 3–6.

## Every release

Merge to `main` → wait for the CI `publish` jobs (one per image) → on the VM:

```sh
make -C deploy update                 # the current main
make -C deploy update TAG=<full-sha>  # a specific commit
```

`update` pulls the images, runs the migrations, restarts the stack and waits for every
healthcheck. If the new release is not healthy, it starts the previous tag again and exits
with an error. A rollback does not undo migrations: keep them compatible with the previous
release (add columns and tables first; drop them a release later). The deployed tag is
in `deploy/.image-tag`. After a good deploy, `update` removes this project's older release
images (about 2.5 GB each), keeping the new and the previous release.

## Remove everything

```sh
make -C deploy wipe              # backs up first
make -C deploy wipe BACKUP=no    # no backup
```

`wipe` removes the containers, volumes, networks and images of the projects `learn` and
`learn-dev`. **All accounts and saved progress on this machine are deleted.** It lists what
will go and continues only after you type `wipe`; if the backup fails, nothing is removed.
The repository, `deploy/.env` and the backups (`BACKUP_DIR` and R2) stay, and other Compose
projects are not touched. To start again with empty databases: `make -C deploy update`.

## Keycloak admin console

It is blocked for every request that arrives through the tunnel. From your machine:

```sh
ssh -L 8080:127.0.0.1:80 <user>@<vm>
```

then open <http://127.0.0.1:8080/auth/admin/master/console/> and sign in with `KEYCLOAK_ADMIN_USER` /
`KEYCLOAK_ADMIN_PASSWORD` from `deploy/.env`.

## Checks

- `make -C deploy ps`: every service healthy.
- `docker inspect -f '{{.Name}} {{.Config.User}}' $(docker ps -q --filter label=com.docker.compose.project=learn)`:
  no container runs as root.
- On the VM: `curl -sI http://127.0.0.1/` shows the security headers.
- From another machine on the LAN: `nmap -Pn <vm-ip>` shows only `22/tcp` open.
  From the internet, nothing is open.

## Owner-only overrides

`deploy/compose.local.yaml` (git-ignored) is added by the Makefile when it exists, for
example to open the app on the LAN while developing:

```yaml
services:
  caddy:
    ports: !override
      - 8080:8080
```
