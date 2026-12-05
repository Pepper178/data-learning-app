# Operations on the stack. Later tasks add backup, restore, realm-export and update.
COMPOSE := docker compose --env-file .env -f compose.yaml
DEV := $(COMPOSE) -f compose.dev.yaml
SVC ?=

.PHONY: up down logs dev-up dev-down db-init psql

up:
	$(COMPOSE) up -d --wait

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f --tail=200 $(SVC)

dev-up:
	$(DEV) up -d --wait

dev-down:
	$(DEV) down

# Re-run the idempotent role and database setup (e.g. after rotating passwords).
db-init:
	$(COMPOSE) exec -T postgres sh /docker-entrypoint-initdb.d/10-init.sh

psql:
	$(COMPOSE) exec postgres psql -U postgres
