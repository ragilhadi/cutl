# cutl — self-hosted URL shortener

A minimal, privacy-first URL shortener: HTTP API, CLI, web UI and Chrome
extension. **cutl** runs on Bun + ElysiaJS with **Redis as the only runtime
database** — links expire natively in Redis, and nothing about visitors is
collected.

- Repo: https://github.com/ragilhadi/cutl
- Public API: https://cutl.my.id
- Web UI: https://web.cutl.my.id
- License: MIT

## Quick start (Docker, recommended)

```bash
cp .env.example .env          # edit BASE_URL + secrets
docker compose up -d
# API + web UI on http://localhost:3000 ; Redis on the internal network
```

See [DOCKER.md](./DOCKER.md) for images, health checks and backups.

## Quick start (native)

Requires [Bun](https://bun.sh) 1.4+ and Redis:

```bash
bun install --frozen-lockfile
REDIS_URL=redis://localhost:6379 BASE_URL=http://localhost:3000 bun run --cwd apps/server start
# Web UI is served when WEB_DIST points to apps/web/dist (built with bun run web:build)
```

## HTTP API

### POST /shorten

Bearer auth **if** the server sets `AUTH_TOKEN` (send
`Authorization: Bearer <token>`). Rate limited: 30/min per IP, 120/min per
authenticated token by default (configurable).

```bash
curl -X POST https://cutl.my.id/shorten \
  -H 'content-type: application/json' \
  -H 'authorization: Bearer <token>' \
  -d '{"url":"https://example.com/docs","code":"docs","ttl":"7d"}'
```

```json
{"code":"docs","short_url":"https://cutl.my.id/docs","expires_at":1797120000}
```

- `url` — required, http(s) only
- `code` — optional custom code, `[a-zA-Z0-9_-]{1,32}`, case-sensitive
- `ttl` — optional, `5m`..`30d` (default `7d`)

### Other routes

| Method | Route | Behavior |
|---|---|---|
| POST | `/api/shorten` | Same as `/shorten` without auth |
| GET | `/{code}` | `302` redirect (`Cache-Control: no-store`), `404` when missing/expired |
| HEAD | `/{code}` | Matching redirect with no body |
| GET | `/health` | `200` while the process serves requests |
| GET | `/ready` | `200` while Redis responds, else `503` |
| GET | `/openapi` | API docs when `OPENAPI_ENABLED=true` |
| GET | `/` | Web UI when bundled |


Errors are `{"error": "<message>"}`: 400 invalid request, 401 bad token,
409 taken/reserved code, 429 `Too Many Requests` (+`Retry-After`), 503
service unavailable, 500 internal.

Redis deletes expired keys automatically: a previously issued code can later
point to a different destination; there is no permanent code ownership.

## CLI

```bash
cutl https://example.com
cutl https://example.com --code docs --ttl 7d
CUTL_SERVER=https://short.example.org CUTL_TOKEN=secret cutl https://example.com
cutl https://example.com --json     # exact API object
cutl https://example.com --quiet    # short URL only
```

Install (Linux/macOS/Windows x64 + arm64 standalone binaries, no Bun needed):

```bash
curl -fsSL https://raw.githubusercontent.com/ragilhadi/cutl/master/install-from-release.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/ragilhadi/cutl/master/install-from-release.ps1 | iex
```

Environment: `CUTL_SERVER` (default `https://cutl.my.id`), `CUTL_TOKEN`.
Precedence: `--server` flag > environment > default.

## Chrome extension

MV3 extension to shorten the active tab or any URL without opening the site.
Active-tab URL is read only when you open the popup; nothing is sent until
you explicitly press "Shorten URL". No tracking, no history, no background
processing. See [docs/extension-privacy.md](./docs/extension-privacy.md) and
build/package with `bun run extension:build` / `bun run extension:package`;
load unpacked from `apps/extension/dist` via `chrome://extensions`.

## Configuration

| Var | Default | Notes |
|---|---|---|
| `HOST` / `PORT` | `0.0.0.0` / `3000` | `BIND_ADDRESS=host:port` shorthand also accepted (fails on conflict) |
| `BASE_URL` | `https://cutl.my.id` | Public origin for short links |
| `NODE_ENV` | `production` | Log environment label |
| `APP_VERSION` | from `version/version` | Log/OpenAPI version |
| `REDIS_URL` | `redis://redis:6379` | `redis://localhost:6379` for native dev |
| `REDIS_CONNECT_TIMEOUT_MS` | `5000` | Initial connect deadline |
| `REDIS_OPERATION_TIMEOUT_MS` | `1000` | Per-command deadline |
| `AUTH_TOKEN` | _(empty)_ | Empty = public creation |
| `DEFAULT_TTL` | `7d` | 5m..30d bounds are fixed |
| `CODE_LENGTH` | `8` | Generated code length |
| `RATE_LIMIT_ENABLED` | `true` | Redis fixed window |
| `RATE_LIMIT_MAX` | `30` | Per client IP / minute |
| `RATE_LIMIT_AUTH_MAX` | `120` | Per authenticated token / minute |
| `RATE_LIMIT_WINDOW_SECONDS` | `60` | Window size |
| `RATE_LIMIT_HMAC_SECRET` | _(empty)_ | Required in production when limiting enabled |
| `TRUSTED_PROXY_CIDRS` | _(empty)_ | CIDRs allowed to set forwarded client IPs |
| `CORS_ORIGINS` | `https://web.cutl.my.id` | Comma-separated allowlist |
| `OPENAPI_ENABLED` | `false` | Enables `/openapi` |
| `LOG_LEVEL` | `info` | `debug`/`info`/`warn`/`error` |
| `OTEL_ENABLED` | `false` | Remote OTLP logs (stdout JSON always on) |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` | `http://alloy:4318/v1/logs` | Only when `OTEL_ENABLED=true` |
| `OTEL_EXPORTER_OTLP_LOGS_PROTOCOL` | `http/protobuf` | The exporter used is HTTP/protobuf — do not change |


## Observability

Structured JSON logs go to stdout always. Optional remote OTLP log export
(see `deploy/observability/config.alloy.example`, Loki/Grafana optional).
No traces/metrics, no per-visitor logging, no codes/URLs in log attributes.

## Repository layout

```
apps/server     Elysia API on Bun (+ bundled web UI)
apps/cli        CLI client (bun build --compile)
apps/web        Vanilla TS + Vite + Tailwind web UI
apps/extension  Chrome MV3 popup/options extension
packages/shared Browser-safe contracts, validation, TTL, HTTP client
docs            operations, extension privacy
deploy          optional observability config example
```

## Development

Root scripts (Bun workspaces):

```bash
bun install --frozen-lockfile
bun run lint            # Biome
bun run format:check
bun run typecheck       # tsc --noEmit per workspace
bun run test            # bun test (unit + integration)
bun run test:integration
REDIS_TEST_URL=... bun run test:integration
bun run web:build       # build web UI bundle
bun run extension:package  # build + zip + sha256
```

Integration tests need an ephemeral Redis (`REDIS_TEST_URL`, default
`redis://127.0.0.1:16379`) and are skipped when it is unreachable.

## Privacy

No visitor tracking: no IP/referrer/user-agent/geolocation collection, no
visit counters, no tracking anywhere. Public creation is allowed by default —
protect with `AUTH_TOKEN` for private deployments and document an abuse
contact. Codes can always be revoked by the operator with Redis access.

## License

MIT
