# Shortcuts for running and working on Dayloop. Run `make` to list them.

.DEFAULT_GOAL := help
.PHONY: help update up down restart logs status run-api run-web run-dev stop-all rebuild test test-integration

DEV := docker compose -f docker-compose.dev.yml
TEST := docker compose -f backend/docker-compose.test.yml

help: ## List these commands
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  make %-17s %s\n", $$1, $$2}'

# ---- Running it: docker-compose.yml ----------------------------------------

# Pull first, then rebuild. `up -d --build` swaps each running container for
# its new one by itself, so the app stays up while the images build, and if
# the pull or a build fails the old version keeps running.
# --remove-orphans also clears away a container the compose file no longer
# names, such as the single `dayloop` container of the SQLite version, which
# would otherwise keep holding the port.
update: ## Get the latest code from main and restart on it
	git pull --ff-only origin main
	docker compose up -d --build --remove-orphans
	@docker compose ps

up: ## Start (or rebuild and restart) the app
	docker compose up -d --build --remove-orphans

down: ## Stop the app. The database and backups stay on disk
	docker compose down

restart: ## Restart without rebuilding, e.g. after editing .env
	docker compose up -d --force-recreate

logs: ## Follow the logs of every container. Ctrl-C to stop watching
	docker compose logs -f --tail=100

status: ## Show whether the app is running
	@docker compose ps

# ---- Working on it: docker-compose.dev.yml ---------------------------------

run-api: ## Dev: Postgres and the backend with reload, on localhost:8080
	$(DEV) down
	$(DEV) up postgres api-service

run-web: ## Dev: the web app with reload, on localhost:3000 (needs Node 22)
	cd web && npm install && npm run dev

run-dev: ## Dev: the backend and the web app together. Ctrl-C stops both
	@echo "Backend: http://localhost:8080   Web app: http://localhost:3000"
	@trap 'echo "Stopping..."; $(DEV) down; pkill -f "next dev" || true; exit 0' INT; \
	$(DEV) down && \
	$(DEV) up postgres api-service & \
	sleep 3 && \
	cd web && npm install && npm run dev & \
	wait

stop-all: ## Dev: stop what run-api and run-dev started
	$(DEV) down
	pkill -f "next dev" || true

rebuild: ## Dev: rebuild the backend image and start it
	$(DEV) down
	$(DEV) up --build --remove-orphans

# ---- Tests -----------------------------------------------------------------

test: ## Unit tests, backend and web (needs Node 22 and `npm ci` in each)
	cd backend && npm test
	cd web && npm test

# Runs in containers, so it needs only Docker. The database is thrown away
# afterwards whether the tests pass or not.
test-integration: ## Backend tests against a throwaway Postgres
	@$(TEST) up --build --abort-on-container-exit --exit-code-from test-runner; \
	status=$$?; \
	$(TEST) down --volumes --remove-orphans; \
	exit $$status
