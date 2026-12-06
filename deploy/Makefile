# Operations on the stack. Task 09 adds backup and restore.
#   Prod (the VM):  make up · make update [TAG=<sha>] · make down · make logs SVC=caddy
#   Dev:            make dev-up · make dev-down  (builds images locally, project learn-dev)
ENV_FILE ?= .env
# compose.local.yaml (git-ignored, optional) holds owner-only tweaks such as LAN ports.
LOCAL := $(if $(wildcard compose.local.yaml),-f compose.local.yaml)
# The deployed image tag (a commit SHA), written by `make update`.
IMAGE_TAG ?= $(shell cat .image-tag 2>/dev/null || echo local)
export IMAGE_TAG
COMPOSE := docker compose --env-file $(ENV_FILE) -f compose.yaml $(LOCAL)
DEV := docker compose --env-file $(ENV_FILE) -f compose.yaml -f compose.build.yaml -f compose.dev.yaml $(LOCAL)
SVC ?=
TAG ?=

.PHONY: up down logs ps update build dev-up dev-down db-init psql realm-export admin-url test-user

up:
	$(COMPOSE) up -d --wait

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f --tail=200 $(SVC)

ps:
	$(COMPOSE) ps

# Pull the latest main, then deploy its images (or TAG=<sha>); rolls back on failure.
update:
	git pull --ff-only
	ENV_FILE=$(ENV_FILE) ./update.sh $(or $(TAG),$(shell git rev-parse HEAD))

# Build the prod images locally (tag IMAGE_TAG, default `local`).
build:
	docker compose --env-file $(ENV_FILE) -f compose.yaml -f compose.build.yaml build

dev-up:
	$(DEV) up -d --build --wait

dev-down:
	$(DEV) down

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

# Once per new database: the admin console signs in through the master realm, which is
# blocked on the public URL. Give that realm the admin address (ADMIN_URL) instead.
admin-url:
	$(COMPOSE) exec -T keycloak sh -c '/opt/keycloak/bin/kcadm.sh config credentials \
	  --config /tmp/kcadm.config --server http://127.0.0.1:8080/auth --realm master \
	  --user "$$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$$KC_BOOTSTRAP_ADMIN_PASSWORD" >/dev/null && \
	  /opt/keycloak/bin/kcadm.sh update realms/master --config /tmp/kcadm.config \
	  -s "attributes.frontendUrl=$$KC_HOSTNAME_ADMIN"; rm -f /tmp/kcadm.config'
	@echo "master realm address set to the admin URL"

# Dev only: a password user for the end-to-end tests (make test-user TEST_USER=e2e TEST_PASS=...).
test-user:
	COMPOSE="$(DEV)" keycloak/create-test-user.sh $(TEST_USER) $(TEST_PASS)
