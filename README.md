# cutl — self-hosted URL shortener

A minimal, privacy-first URL shortener: HTTP API, CLI, web UI and Chrome
extension. **cutl** runs on Bun + ElysiaJS with **Redis as the only runtime
database** — links expire natively in Redis, and nothing about visitors is
collected.

- Repo: https://github.com/ragilhadi/cutl
- Public API: https://cutl.my.id
- Web UI: https://cutl.my.id/
- License: MIT

## Quick start (Docker, recommended)

```bash
cp .env.example .env          # edit BASE_URL + secrets
# Generate a stable RATE_LIMIT_HMAC_SECRET (e.g. openssl rand -hex 32)
docker compose up -d
# API + web UI on http://localhost:3000 ; Redis on the internal network
```

Set `CUTL_HOST_PORT` in `.env` if port 3000 is occupied. The API binds to
localhost by default. Configure your reverse proxy to route your public origin
to that port, and configure `TRUSTED_PROXY_CIDRS` for your proxy network.
The bundled UI uses the same API origin. Redis stays on the internal network.

For a standalone web UI, build from the repository root:

```bash
docker build -f apps/web/Dockerfile --build-arg VITE_API_BASE_URL=https://cutl.my.id -t cutl-web .
docker run --rm -p 127.0.0.1:3234:3234 cutl-web
```

Allow the separate web UI origin in `CORS_ORIGINS`.

The web build generates search metadata, `/robots.txt`, and `/sitemap.xml`
for `https://cutl.my.id/`. For a different public website origin, set
`VITE_SITE_URL=https://your-domain.example` before running `bun run web:build`
or pass it as a Docker build argument. The source Compose build also reads
`VITE_SITE_URL` from the environment or root `.env`.
After deployment, submit the canonical site's `/sitemap.xml` in Google Search
Console.

## Production deployment (private registry)

On the production host, copy the `deploy/` directory and run:

```bash
cd deploy
cp .env.example .env
# Set BASE_URL and a stable RATE_LIMIT_HMAC_SECRET in .env.
docker login registry.ragilhadi.com
docker compose up -d --wait
```

The production Compose file pulls `registry.ragilhadi.com/cutl:latest` and
`redis:8.2.1-alpine`. The API image contains the Alpine Bun runtime, bundled
server JavaScript, and built web assets. The API and bundled UI bind to `127.0.0.1:3000`
by default (configurable with `CUTL_HOST_PORT`) for your reverse proxy. Redis persists its
data in the `cutl_redis-data` named volume with AOF enabled and no published port.

Run `docker compose up -d --wait` again from `deploy/` to pull and deploy a
new release. Keep the same `.env` and Redis volume across updates.

## Quick start (native)

Requires [Bun](https://bun.sh) 1.4+ and Redis:

```bash
bun install --frozen-lockfile
VITE_API_BASE_URL=same-origin bun run web:build
REDIS_URL=redis://localhost:6379 BASE_URL=http://localhost:3000 \
  NODE_ENV=development WEB_DIST="$PWD/apps/web/dist" bun run --cwd apps/server start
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

Install (Linux/macOS x64 and arm64, Windows x64; no Bun needed):

```bash
curl -fsSL https://raw.githubusercontent.com/ragilhadi/cutl/master/install-from-release.sh | bash
```

Release archives use `.tar.xz` compression with SHA256 checksums. The
installers also support earlier `.tar.gz` releases. Linux systems using GNU
tar may need `xz` (for example, the `xz-utils` package) to extract XZ archives.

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
processing. Build/package with `bun run extension:build` / `bun run extension:package`;
load unpacked from `apps/extension/dist` via `chrome://extensions`.

## Configuration

| Var | Default | Notes |
|---|---|---|
| `CUTL_HOST_PORT` | `3000` | Local host port for Docker Compose |
| `HOST` / `PORT` | `0.0.0.0` / `3000` | `BIND_ADDRESS=host:port` shorthand also accepted (fails on conflict) |
| `BASE_URL` | `https://cutl.my.id` | Public origin for short links |
| `NODE_ENV` | `development` (native), `production` (Docker) | Log environment label |
| `APP_VERSION` | from `version/version` | Log/OpenAPI version |
| `REDIS_URL` | `redis://localhost:6379` | Compose uses `redis://redis:6379` |
| `REDIS_CONNECT_TIMEOUT_MS` | `5000` | Initial connect deadline |
| `REDIS_OPERATION_TIMEOUT_MS` | `1000` | Per-command deadline |
| `AUTH_TOKEN` | _(empty)_ | Protects only `POST /shorten` |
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

For a separate Vite dev server, set `VITE_API_BASE_URL=http://localhost:3000`
and include `http://localhost:3234` in the API's `CORS_ORIGINS`. Extension
packaging requires `zip` or Python 3.

Integration tests need an ephemeral Redis (`REDIS_TEST_URL`, default
`redis://127.0.0.1:16379`) and are skipped when it is unreachable.

## Privacy

No visitor tracking: no IP/referrer/user-agent/geolocation collection, no
visit counters, no tracking anywhere. Public creation is allowed by default —
set `AUTH_TOKEN` to protect `/shorten`. For private deployments, block
public access to `/api/shorten` at the reverse proxy as well and document an abuse
contact. Codes can always be revoked by the operator with Redis access.

## Operations

- Check `/health` for liveness and `/ready` for Redis readiness. Redis outages
  cause link operations to return 503. Inspect `docker compose logs redis` if
  readiness fails.
- Redis uses AOF persistence with `appendfsync everysec` and a named volume.
  A crash can lose recent writes. The memory policy is `noeviction` with a
  256 MB limit. Increase memory or prune expired/obsolete data if writes fail.
- Back up via `docker compose exec redis redis-cli BGSAVE`, wait for completion,
  then copy `cutl-redis:/data/dump.rdb` to a safe location. Test restoration
  against a disposable Redis instance. `docker compose down -v` deletes the data.
- Configure the reverse proxy to avoid caching redirects and logging visitor
  paths/IPs. If using OTLP, choose a single remote logging pipeline.
- Revoking a link requires secured Redis access (`DEL cutl:link:<code>`).
- Release by updating `version/version` on master. CI builds CLI archives and
  checksums, packages the extension, and publishes the server image when
  private registry secrets (`REGISTRY_HOST`, `APP_NAME`, `REGISTRY_USERNAME`,
  and `REGISTRY_PASSWORD`) are configured. Store submission is manual.

## Extension privacy

The extension reads the active tab URL only on invocation and sends the
URL, optional custom code and TTL, and configured bearer token only to your
selected server when you shorten a link. Connection testing sends a health
request after explicit user action. Requests omit cookies and reject redirects.
Settings stay in local browser storage. Tokens default to session storage and
can be explicitly remembered in local storage, which is unencrypted.
The extension stores no browsing history, results, or analytics. Chrome's
`activeTab`, `storage`, and selected API host permissions enable these features.
The server retains link metadata until expiry or operator revocation.

## License

MIT
