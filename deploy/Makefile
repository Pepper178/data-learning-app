# Operations on the stack.
#   Prod (the VM):  make up · make update [TAG=<sha>] · make down · make logs SVC=caddy
#                   make backup · make restore KEY=<age key file> [FILE=daily/<date>]
#                   make wipe  (removes the app and ALL its data from this machine)
#   Dev:            make dev-up · make dev-down  (builds images locally, project learn-dev)
ENV_FILE ?= .env
# compose.local.yaml (git-ignored, optional) holds owner-only tweaks such as LAN ports.
LOCAL := $(if $(wildcard compose.local.yaml),-f compose.local.yaml)
# The deployed image tag (a commit SHA), written by `make update`.
IMAGE_TAG ?= $(shell cat .image-tag 2>/dev/null || echo local)
export IMAGE_TAG
COMPOSE := docker compose --env-file $(ENV_FILE) -f compose.yaml $(LOCAL)
# Dev uses its own subnets (dev-* and test-user targets), so it can run next to prod.
DEV_NET := NET_INTERNAL=172.30.251 NET_EDGE=172.31.251
DEV := docker compose --env-file $(ENV_FILE) -f compose.yaml -f compose.build.yaml -f compose.dev.yaml $(LOCAL)
SVC ?=
TAG ?=

.PHONY: up down logs ps update build backup restore dev-up dev-down db-init psql realm-export admin-url realm-apply test-user wipe

up:
	$(COMPOSE) up -d --wait

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f --tail=200 $(SVC)

ps:
	$(COMPOSE) ps

# Pull the latest main, then deploy its images (or TAG=<sha>); rolls back on failure.
# The shell reads HEAD after the pull: $(shell ...) would be expanded by make before the
# recipe runs, and so deploy the commit from before the pull.
update:
	git pull --ff-only
	ENV_FILE=$(ENV_FILE) ./update.sh $(or $(TAG),$$(git rev-parse HEAD))

# Run a backup now (the backup service also runs one every night at BACKUP_AT).
backup:
	$(COMPOSE) exec -T backup backup.sh

# Restore drill: decrypt a backup set into a scratch Postgres, compare user counts.
# KEY is the owner's age private key (copy it to /dev/shm for the drill, delete after).
FILE ?=
KEY ?=
restore:
	@test -n "$(KEY)" || { echo "usage: make restore KEY=<age private key file> [FILE=daily/<date>]"; exit 1; }
	ENV_FILE=$(ENV_FILE) ./restore.sh $(FILE) $(KEY)

# Build the prod images locally (tag IMAGE_TAG, default `local`).
build:
	docker compose --env-file $(ENV_FILE) -f compose.yaml -f compose.build.yaml build

dev-up:
	$(DEV_NET) $(DEV) up -d --build --wait

dev-down:
	$(DEV_NET) $(DEV) down

# Re-run the idempotent role and database setup (e.g. after rotating passwords).
db-init:
	$(COMPOSE) exec -T postgres sh /docker-entrypoint-initdb.d/10-init.sh

psql:
	$(COMPOSE) exec postgres psql -U postgres

# Export realm `learn` (clients, roles, identity providers; no users) to
# keycloak/realm-export.json. Keycloak masks client and provider secrets as **********.
realm-export:
	$(COMPOSE) exec -T keycloak sh -c '/opt/keycloak/bin/kcadm.sh config credentials \
	  --config /tmp/kcadm.config --server http://127.0.0.1:8080/auth --realm master \
	  --user "$$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$$KC_BOOTSTRAP_ADMIN_PASSWORD" >/dev/null && \
	  /opt/keycloak/bin/kcadm.sh create realms/learn/partial-export --config /tmp/kcadm.config \
	  -q exportClients=true -q exportGroupsAndRoles=true -o' > keycloak/realm-export.json
	@echo "wrote keycloak/realm-export.json"

# Point the admin console's sign-in (master realm) at ADMIN_URL. `update` already runs
# this after every deploy; run it by hand only after `make up`.
admin-url:
	COMPOSE="$(COMPOSE)" keycloak/set-admin-url.sh

# Login theme, in-app account deletion (client api-admin), admin events for realm `learn`.
# `update` already runs this after every deploy.
realm-apply:
	COMPOSE="$(COMPOSE)" ENV_FILE=$(ENV_FILE) keycloak/apply-realm.sh

# Dev only: a password user for the end-to-end tests (make test-user TEST_USER=e2e TEST_PASS=...).
test-user:
	$(DEV_NET) COMPOSE="$(DEV)" keycloak/create-test-user.sh $(TEST_USER) $(TEST_PASS)

# Remove the app from this machine: containers, volumes (ALL accounts and progress), networks
# and images, prod and dev. Asks first and makes a backup (BACKUP=no skips it). Keeps the
# repository, .env and the backups. Start again with `make update`.
BACKUP ?= yes
wipe:
	@ENV_FILE=$(ENV_FILE) BACKUP=$(BACKUP) ./wipe.sh
