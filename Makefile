.PHONY: help install dev build test lint fmt typecheck ci clean \
        docker-build docker-up docker-down docker-logs docker-shell \
        extension-build extension-package cli-compile

help:
	@echo "Targets:"
	@echo "  install            - bun install --frozen-lockfile"
	@echo "  dev                - run API server + web dev servers"
	@echo "  build              - typecheck + build web bundle"
	@echo "  test               - unit + integration tests (needs ephemeral Redis)"
	@echo "  lint / fmt         - Biome checks / fixes"
	@echo "  typecheck          - tsc --noEmit across workspaces"
	@echo "  ci                 - lint + fmt check + typecheck + test"
	@echo "  cli-compile        - standalone CLI binary (current platform)"
	@echo "  extension-build    - build Chrome extension into apps/extension/dist"
	@echo "  extension-package  - zip + sha256 release artifact"
	@echo "  docker-build       - build the API image"
	@echo "  docker-up/down     - start/stop compose stack (API + Redis)"
	@echo "  docker-logs/shell  - follow logs / shell into the API container"
	@echo "  clean              - remove build artifacts"

install:
	bun install --frozen-lockfile

dev:
	bun run server:dev & bun run web:dev

build:
	bun run typecheck && bun run web:build

test:
	bun run test

lint:
	bun run lint

lint-fix:
	bun run lint:fix

fmt:
	bun run format

fmt-check:
	bun run format:check

typecheck:
	bun run typecheck

ci: fmt-check lint typecheck test

cli-compile:
	bun run cli:compile

extension-build:
	bun run extension:build

extension-package:
	bun run extension:package

docker-build:
	docker compose build

docker-up:
	docker compose up -d

docker-down:
	docker compose down

docker-logs:
	docker compose logs -f

docker-shell:
	docker compose exec cutl sh

clean:
	rm -rf apps/web/dist apps/extension/dist apps/cli/dist apps/server/dist cutl-chrome-extension-*.zip cutl-chrome-extension-*.zip.sha256
