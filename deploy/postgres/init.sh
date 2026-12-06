#!/bin/sh
# Creates the roles `app` and `keycloak`, each owning only its own database, and, when
# their passwords are set, the read-only roles `backup` (pg_dump) and `monitor`
# (postgres-exporter). Idempotent: safe to run again (it also resets the passwords).
# Runs from /docker-entrypoint-initdb.d on first start, and by `make db-init` later.
#   Needs: APP_DB_PASSWORD, KEYCLOAK_DB_PASSWORD; optional: BACKUP_DB_PASSWORD,
#   MONITOR_DB_PASSWORD. Connects as POSTGRES_USER.
set -eu

: "${APP_DB_PASSWORD:?APP_DB_PASSWORD is required}"
: "${KEYCLOAK_DB_PASSWORD:?KEYCLOAK_DB_PASSWORD is required}"

psql -v ON_ERROR_STOP=1 --no-psqlrc --username "${POSTGRES_USER:-postgres}" --dbname postgres \
  -v app_pw="$APP_DB_PASSWORD" -v kc_pw="$KEYCLOAK_DB_PASSWORD" <<'SQL'
-- Roles: login only, no superuser, no role or database creation.
SELECT 'CREATE ROLE app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app') \gexec
SELECT 'CREATE ROLE keycloak LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'keycloak') \gexec
SELECT format('ALTER ROLE app PASSWORD %L', :'app_pw') \gexec
SELECT format('ALTER ROLE keycloak PASSWORD %L', :'kc_pw') \gexec

-- Databases, each owned by its role.
SELECT 'CREATE DATABASE app OWNER app'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'app') \gexec
SELECT 'CREATE DATABASE keycloak OWNER keycloak'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'keycloak') \gexec
ALTER DATABASE app OWNER TO app;
ALTER DATABASE keycloak OWNER TO keycloak;

-- Only the owner may connect to each database.
REVOKE ALL ON DATABASE app FROM PUBLIC;
REVOKE ALL ON DATABASE keycloak FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE app TO app;
GRANT CONNECT, TEMPORARY ON DATABASE keycloak TO keycloak;
SQL

# Read-only roles for backups and monitoring (skipped when their password is unset).
if [ -n "${BACKUP_DB_PASSWORD:-}" ]; then
  psql -v ON_ERROR_STOP=1 --no-psqlrc --username "${POSTGRES_USER:-postgres}" --dbname postgres \
    -v pw="$BACKUP_DB_PASSWORD" <<'SQL'
SELECT 'CREATE ROLE backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'backup') \gexec
SELECT format('ALTER ROLE backup PASSWORD %L', :'pw') \gexec
-- Reads every table, writes nothing.
GRANT pg_read_all_data TO backup;
GRANT CONNECT ON DATABASE app, keycloak TO backup;
SQL
fi

if [ -n "${MONITOR_DB_PASSWORD:-}" ]; then
  psql -v ON_ERROR_STOP=1 --no-psqlrc --username "${POSTGRES_USER:-postgres}" --dbname postgres \
    -v pw="$MONITOR_DB_PASSWORD" <<'SQL'
SELECT 'CREATE ROLE monitor LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'monitor') \gexec
SELECT format('ALTER ROLE monitor PASSWORD %L', :'pw') \gexec
-- Statistics and sizes only, no table data.
GRANT pg_monitor TO monitor;
SQL
fi
