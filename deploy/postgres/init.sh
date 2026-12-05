#!/bin/sh
# Creates the roles `app` and `keycloak`, each owning only its own database.
# Idempotent: safe to run again (it also resets the two passwords from the env).
# Runs from /docker-entrypoint-initdb.d on first start, and by `make db-init` later.
#   Needs: APP_DB_PASSWORD, KEYCLOAK_DB_PASSWORD; connects as POSTGRES_USER.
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
