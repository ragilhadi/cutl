# Operations runbook

## Topology

- One API container (`cutl`) + one Redis container (`redis`).
- Redis sole runtime database; keys: `cutl:link:<code>` (JSON link, absolute
  expiry), `cutl:rl:<scope>:<hmac>` (fixed-window counters, ~1 TTL min).
- Web UI served from the API at `/`; a separate web hostname still works via
  `CORS_ORIGINS`.

## Health

| Check | Endpoint | Healthy |
|---|---|---|
| Liveness | `GET /health` | `200` always while serving |
| Readiness | `GET /ready` | `200` while Redis answers; `503` otherwise |

- Redis outage: link creation/redirects return `503` (never a false 404).
  Do not restart the API to "fix" Redis: fix Redis.
- `maxmemory 256mb` + `noeviction`: if Redis is full, writes fail loudly —
  increase memory or prune; never enable eviction of link keys.

## Logs

- stdout JSON always: `{"timestamp","level","message","attributes"}`.
- Events: `server.started/stopping`, `redis.connected/reconnected/disconnected`,
  `redis.operation_failed`, `link.created`, `link.conflict`,
  `request.invalid`, `auth.failed`, `rate_limit.exceeded`,
  `creation.request_completed` (debug).
- No URLs, codes, IPs, tokens, bodies, or raw exceptions in attributes.
- Severity threshold: `LOG_LEVEL` gates stdout and OTLP both.
- OTLP export (optional): `OTEL_ENABLED=true` + endpoint; fail-open, bounded
  queue (2048), batch 512 / 5000ms; logs may be lost during outages.

## Rate limits and abuse

- Defaults: 30/min per client IP, 120/min per authenticated token, fixed
  Redis window with atomic INCR+EXPIRE; identities stored as HMAC keys only.
- Invalid-auth attempts are IP-throttled; redirects are never quota-blocked.
- Public creation is allowed when `AUTH_TOKEN` is empty. Publish an abuse
  contact. To revoke a known code, use secured Redis access:
  `DEL cutl:link:<code>` — there is intentionally no public delete endpoint.
  For private deployments, set `AUTH_TOKEN` and TLS everywhere.

## Proxy trust

- Without `TRUSTED_PROXY_CIDRS`, the direct peer IP identifies the client.
- With `TRUSTED_PROXY_CIDRS` set to the proxy CIDRs, `X-Forwarded-For`
  (first hop), then `X-Real-IP`, then `Forwarded` are honored — only from
  trusted peers. Cloudflare/Nginx/Traefik: add their network addresses.
- Disable proxy caching of redirects (`Cache-Control: no-store` is sent) and
  avoid keeping visitor path/IP access logs when privacy matters.

## Backups

- Redis AOF `appendfsync everysec`: last-second writes can be lost on crash.
- Backup: `redis-cli BGSAVE`, copy `dump.rdb`; rehearse restores on a
  disposable Redis. Never `docker compose down -v` in production.

## Graceful shutdown

SIGTERM/SIGINT: stop accepting requests → drain → flush OTel logs (bounded
5s) → close Redis. Compose `stop_grace_period: 20s` accommodates this.

## Release checklist

1. Update `version/version` (single `vX.Y.Z` line); push to master triggers
   the release workflow: CLI binaries, sha256 sidecars, extension zip.
2. Verify CI test job green; artifacts present on the GitHub release.
3. Chrome Web Store submission remains a manual owner action.
