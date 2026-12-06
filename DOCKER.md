# Docker deployment

cutl ships as **one API container plus one Redis container**. The API
serves the web UI from `/` when built in. Redis is the only runtime database:
links expire natively (AOF persistence keeps them across restarts).

## Files

- `apps/server/Dockerfile` — multi-stage Bun build (pinned image), non-root
  runtime, exec-form entrypoint so SIGTERM reaches the process.
- `docker-compose.yml` — `cutl` (port 127.0.0.1:3000) + `redis:8.2.1-alpine`
  (AOF `appendfsync everysec`, `maxmemory 256mb`, `maxmemory-policy
  noeviction`, persistent `redis-data` volume, healthchecks).

## Quick start

```bash
cp .env.example .env
#   BASE_URL      -> your public origin (used to build short links)
#   AUTH_TOKEN    -> set to require a bearer token on /shorten
#   RATE_LIMIT_HMAC_SECRET -> required when rate limiting is on in production
docker compose up -d
curl http://127.0.0.1:3000/health   # liveness
curl http://127.0.0.1:3000/ready    # readiness (checks Redis)
```

Behind a reverse proxy (Cloudflare, Nginx, Traefik): route `cutl.my.id` to
the API and configure `TRUSTED_PROXY_CIDRS` to the proxy network so forwarded
client IPs are honored only from trusted sources; keep the API off the public
interface (`127.0.0.1:3000` binding is intentional). Do not cache redirects
or keep visitor access logs if privacy matters; a separate web host
(`web.cutl.my.id`) also works — add it to `CORS_ORIGINS`.

## Health and troubleshooting

- `/health` — process liveness (always `200` when serving).
- `/ready` — `503` means Redis is not answering: check the redis container,
  `docker compose logs redis`, memory (`maxmemory 256mb`, noeviction will
  cause writes to fail instead of evicting links).
- Redis outage returns `503` for link operations; it never falls back to a
  false `404`.

## Persistence and backups

Redis persists via AOF (`appendfsync everysec`). Writes within the last
second can be lost on a crash. Schedule backups:

```bash
docker compose exec redis redis-cli BGSAVE
docker cp cutl-redis:/data/dump.rdb backup/dump-$(date +%F).rdb
```

Verify restore drills on a disposable Redis before relying on them. Never
run `docker compose down -v` on production — it deletes the data volume.

## Observability

Container stdout is structured JSON (Bun log rotation recommended, e.g.
`--log-driver json-file --log-opt max-size=10m --log-opt max-file=3`). To
export OTLP logs, set `OTEL_ENABLED=true` and point
`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` at a private-network Alloy instance (see
`deploy/observability/config.alloy.example`). Choose **one** remote pipeline
(OTLP push or stdout tailing) to avoid duplicate ingestion.

## Building the image

```bash
docker build -f apps/server/Dockerfile -t cutl-server:latest .
# multiarch:
docker buildx build --platform linux/amd64,linux/arm64 -t cutl-server:latest .
```

## Notes

- Resource notes: Redis at 256mb with container headroom ~512-768 MiB
  (measure AOF rewrite overhead in your environment).
- Redis is not exposed publicly. If it must be remote, use ACL/password +
  TLS and never log `REDIS_URL`.
