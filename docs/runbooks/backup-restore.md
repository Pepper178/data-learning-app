# Backups and restore

The `backup` service (Compose profile `backup`) runs every night at `BACKUP_AT`
(`BACKUP_TZ`) and writes one **set**:

| File | Content |
|---|---|
| `app.dump.age` | `pg_dump` of the `app` database (custom format) |
| `keycloak.dump.age` | `pg_dump` of the `keycloak` database (users, sessions, realm config) |
| `realm-learn.json.gz.age` | Keycloak's export of realm `learn` (clients, roles, identity providers; secrets masked) |

- Every file is encrypted with [age](https://age-encryption.org) to the public key in
  `deploy/backup/age-recipients.txt` while it is written: no plaintext dump touches the disk.
  Only the matching **private key** can read a backup, and it is kept by the owner, never on
  the VM or in Git.
- Sets live in `BACKUP_DIR` on the VM as `daily/<YYYY-MM-DD>/` (7 kept) and
  `weekly/<YYYY-Www>/` (Sunday's set, 4 kept), and are mirrored to a Cloudflare R2 bucket
  (`rclone sync`, so retention applies there too).
- The dumps are read through the database role `backup` (`pg_read_all_data`: reads
  everything, writes nothing).

## Setup

### 1. Key pair (on your own computer, not the VM)

Install age (Windows: `winget install FiloSottile.age`; macOS: `brew install age`;
Linux: your package manager), then:

```sh
age-keygen -o pepper-learn-backup.key
```

It prints `Public key: age1...`. Keep `pepper-learn-backup.key` safe: in a password
manager **and** an offline copy (USB stick). Without it, backups cannot be restored, by
anyone.

Put the public key line (`age1...`) at the end of `deploy/backup/age-recipients.txt`,
commit and merge: CI builds it into the backup image. Several lines (several keys) are
allowed; any one of their private keys can then decrypt.

### 2. Cloudflare R2 bucket (off-VM copy)

1. Cloudflare dashboard → **R2 Object Storage**. The first time, R2 asks you to subscribe
   to the free plan (a payment method is required; a few MB of backups stay within the
   free 10 GB).
2. **Create bucket** → name it e.g. `learn-backups`, location *Automatic*, default storage
   class → **Create bucket**.
3. Back on the R2 overview, copy the **Account ID** (shown on the page).
4. **Manage API tokens** (also called *API Tokens* on the R2 page) → **Create Account API
   token** (or *User API token*):
   - Permissions: **Object Read & Write**
   - Specify bucket: **Apply to specific buckets only** → `learn-backups`
   - **Create**. Copy the **Access Key ID** and **Secret Access Key** (shown only once).
5. In `deploy/.env` on the VM:

   ```
   R2_ACCOUNT_ID=<account id>
   R2_BUCKET=learn-backups
   R2_ACCESS_KEY_ID=<access key id>
   R2_SECRET_ACCESS_KEY=<secret access key>
   ```

### 3. Enable the profile

In `deploy/.env`: add `backup` to `COMPOSE_PROFILES` (e.g. `tunnel,backup,monitoring`),
set `BACKUP_DB_PASSWORD` (generate it like the other passwords) and `BACKUP_DIR`. The
backup container runs as uid 1000: if your user on the VM has another uid, run
`sudo chown 1000:1000 <BACKUP_DIR>` once. Then:

```sh
make -C deploy db-init    # creates the read-only role `backup` (existing databases)
make -C deploy update     # starts the backup service
make -C deploy backup     # one backup now, instead of waiting for the night
```

`make backup` prints the size of each file and `copied to R2 bucket ...` at the end.

## Check that a backup cannot be read without the key

```sh
head -c 100 <BACKUP_DIR>/daily/<date>/app.dump.age   # "age-encryption.org/v1" + random bytes
```

`pg_restore -l` on that file fails (`input file does not appear to be a valid archive`), and
`age -d` without the private key fails (`identities are required` / `no identity matched`).

## Restore drill (monthly)

Proves that last night's backup can actually be restored. It decrypts the newest set
into a **throwaway** Postgres and compares the user counts with the live database; the
live stack is not touched.

1. Copy the private key to the VM's memory-backed `/dev/shm` (never to its disk):

   ```sh
   scp pepper-learn-backup.key <user>@<vm>:/dev/shm/age.key
   ```

2. On the VM:

   ```sh
   chmod 600 /dev/shm/age.key
   make -C deploy restore KEY=/dev/shm/age.key                    # newest daily set
   make -C deploy restore KEY=/dev/shm/age.key FILE=weekly/2026-W49   # a specific set
   rm /dev/shm/age.key
   ```

3. Expected output: `restored app`, `restored keycloak`, the number of clients in the realm
   export, and the restored user counts next to the live ones. They match if nobody signed
   up since the backup.

Write the date and result in your ops notes. If it fails, the backups are not usable:
fix that before anything else.

## Disaster recovery (VM lost)

1. New VM: [deploy.md](deploy.md) steps 1–5 (same `deploy/.env` values, from your password
   manager).
2. Fetch the newest set from R2 (Cloudflare dashboard → the bucket → download the three
   files of the newest `daily/<date>/`, or `rclone copy` with the R2 token).
3. Start only Postgres: `docker compose --env-file .env -f compose.yaml up -d --wait postgres`
4. Decrypt and restore each database into the empty instance (private key on the new VM
   in `/dev/shm` only):

   ```sh
   for db in app keycloak; do
     age -d -i /dev/shm/age.key $db.dump.age |
       docker compose --env-file .env -f compose.yaml exec -T postgres \
         pg_restore -U postgres -d $db --clean --if-exists --no-owner --role=$db
   done
   ```

5. `make -C deploy update`, then sign in to check.
