#!/bin/sh
# Runs inside the backup image (see deploy/restore.sh): decrypts one backup set with the
# owner's age private key and restores it into the scratch Postgres at host `scratch`.
#   restore-inside.sh <set dir under /backups> <age key file>
set -eu
set -o pipefail
set_dir=/backups/$1
key=$2
for db in app keycloak; do
  [ -f "$set_dir/$db.dump.age" ] || { echo "missing $set_dir/$db.dump.age" >&2; exit 1; }
  PGPASSWORD=scratch psql -h scratch -U postgres -q -c "CREATE DATABASE $db" postgres
  age -d -i "$key" "$set_dir/$db.dump.age" |
    PGPASSWORD=scratch pg_restore -h scratch -U postgres -d "$db" --no-owner --no-privileges --exit-on-error
  echo "restored $db"
done
echo "realm export: $(age -d -i "$key" "$set_dir/realm-learn.json.gz.age" | gunzip |
  grep -o '"clientId"' | wc -l) clients"
echo "users in restored app:      $(PGPASSWORD=scratch psql -h scratch -U postgres -d app -tAc 'SELECT count(*) FROM users')"
echo "users in restored keycloak: $(PGPASSWORD=scratch psql -h scratch -U postgres -d keycloak -tAc "SELECT count(*) FROM user_entity u JOIN realm r ON r.id = u.realm_id WHERE r.name = 'learn'")"
