# Operations on the stack. Later tasks add backup, restore and update.
# The app is served from ../web/dist: run `pnpm build` at the repo root first.
ENV_FILE ?= .env
COMPOSE := docker compose --env-file $(ENV_FILE) -f compose.yaml
DEV := $(COMPOSE) -f compose.dev.yaml
SVC ?=

.PHONY: up down logs dev-up dev-down db-init psql realm-export test-user

up:
	$(COMPOSE) up -d --wait

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f --tail=200 $(SVC)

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

# Dev only: a password user for the end-to-end tests (make test-user TEST_USER=e2e TEST_PASS=...).
test-user:
	COMPOSE="$(DEV)" keycloak/create-test-user.sh $(TEST_USER) $(TEST_PASS)
