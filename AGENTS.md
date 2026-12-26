# AGENTS.md - Agent Development Guide

## Project Overview

`cutl` is a self-hosted URL shortener: Bun + TypeScript workspace with four
clients sharing one API and one browser-safe package.

- **`apps/server`** — ElysiaJS API server on Bun, Redis (native runtime database)
- **`apps/cli`** — CLI client (`cutl`), compiled standalone via `bun build --compile`
- **`apps/web`** — Vanilla TypeScript + Vite + Tailwind web UI (served by Elysia or standalone)
- **`apps/extension`** — Chrome MV3 popup/options extension
- **`packages/shared`** — Browser-safe contracts, validation, TTL parser, HTTP client
  (must never import Bun, Node APIs, Redis, or server secrets)

Tooling: Bun 1.4, TypeScript strict, **Biome** for lint/format, `tsc --noEmit`
for type checking (Bun transpilation is not type checking). Minimum Bun: 1.4.

## Architecture

```
CLI ──HTTP──► Elysia API (Bun) ──► Redis (links + rate limits)
Web UI ──HTTP──┘          │
Extension ──HTTP──┘       └─ optional OTLP logs → Alloy → Loki → Grafana
```

### Server modules (`apps/server/src/`)

| File | Responsibility |
|---|---|
| `app.ts` | Testable Elysia app factory (no implicit listen) |
| `index.ts` | Startup, Redis connect, graceful shutdown (drain → flush logs → close Redis) |
| `config.ts` | Env parsing/validation (see README config table) |
| `modules/link/{model,service,repository}.ts` | Link entity, validation + creation, Redis `SET ... EXAT NX` |
| `modules/health/index.ts` | `/health` liveness, `/ready` Redis readiness |
| `plugins/error.ts` | `ApiError` + `{"error": "..."}` mapping (attach via `.onError` on root) |
| `plugins/rate-limit.ts` | Fixed-window INCR+EXPIRE (Lua), HMAC identity, trusted-proxy CIDRs |
| `plugins/auth` (in guard) | Bearer token, length-gated constant-time compare |
| `plugins/request-logger.ts` | OTel events for creation routes only |
| `plugins/cors.ts` | Explicit allowlist CORS |
| `plugins/static-assets.ts` | Serves `apps/web/dist` under `/` and `/assets/*` |
| `infrastructure/redis.ts` | Bounded native `Bun.RedisClient` wrapper (single connection) |
| `infrastructure/telemetry/{logger}.ts` | OTel logs (`exporter-logs-otlp-proto`, batch 2048/512/5000ms) + stdout JSON |

### API routes

| Method | Path | Auth | Rate limited |
|---|---|---|---|
| `POST` | `/shorten` | Bearer (if `AUTH_TOKEN` set) | Yes |
| `POST` | `/api/shorten` | None | Yes |
| `GET` | `/{code}` | None, `302` + `Cache-Control: no-store` | No |
| `HEAD` | `/{code}` | None | No |
| `GET` | `/health` `/ready` `/openapi` `/` | None | No |

Request: `{ "url": "...", "code": "optional", "ttl": "5m..30d" } Response:
`{"code","short_url","expires_at"}`. Error shape: `{"error": "Code 'x' already exists"}` etc.

## Build, Lint, Test Commands

```bash
bun install --frozen-lockfile
bun run lint                  # biome check
bun run lint:fix
bun run format:check          # biome format
bun run typecheck             # tsc --noEmit per workspace
bun run test                  # bun test (unit; integration needs Redis)
bun run test:integration      # REDIS_TEST_URL default redis://127.0.0.1:16379
bun run web:build             # build web bundle to apps/web/dist
bun run cli:compile           # standalone CLI for current platform
bun run extension:build       # extension into apps/extension/dist
bun run extension:package     # + zip/sha256 at repo root
bun run server:dev            # API dev server (bun --watch)
bun run web:dev               # Vite dev server (port 3234)
```

`make help` mirrors the common targets. CI (`.github/workflows/test.yml`)
runs lint, format check, typecheck, tests (with a Redis service container),
and build smoke; release (`.github/workflows/release.yml`) triggers on
changes to `version/version` and publishes `cutl-<platform>.tar.xz`
(+sha256) CLI binaries and the extension zip. Installers also support
legacy `.tar.gz` releases.

## Code Style Guidelines

- Biome: 2-space indent, 100-char lines, single quotes, trailing commas, no semicolons
- Strict TypeScript everywhere; no `any` without a comment explaining why
- Shared package imports only from `@cutl/shared` (no Bun/Node APIs)
- Server-only modules may use `node:crypto`, `Bun.*`
- Errors: `ApiError` + `errorHandler` at the HTTP boundary; `ClientError` typed by kind in shared
- Never log: URLs, codes, IPs, tokens, request bodies, raw exceptions
- Tests: `bun test`; files in `tests/` of each workspace; integration tests
  self-skip without an ephemeral Redis (never hit production Redis)

## Behavioral invariants

- Response field names and error messages are canonical — do not reword
- Redirects are `302` with `no-store`
- TTL bounds 300..2592000 s are fixed; the `s` unit is rejected
- Generated codes: unbiased Base62, fixed length `CODE_LENGTH=8`
- Redis is authoritative for expiry; defensive client-side expiry check on read
- Creating uses `SET EXAT NX` atomically; never pre-check with GET
