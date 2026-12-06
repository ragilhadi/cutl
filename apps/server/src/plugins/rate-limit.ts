import { createHmac } from 'node:crypto'
import type { RedisStore } from '../infrastructure/redis'
import type { TelemetryLogger } from '../infrastructure/telemetry'
import { ApiError, RateLimitError, unauthorized } from './error'

export interface GuardConfig {
  enabled: boolean
  max: number
  authMax: number
  windowSeconds: number
  hmacSecret: string
  trustedProxyCidrs: string[]
  authToken?: string
  bodyLimitBytes: number
  /** 'auth' validates token and applies auth-scope limit; 'public' skips both. */
  mode: 'auth' | 'public'
}

interface RequestLike {
  server: unknown
  request: Request
  headers: Record<string, string | undefined>
}

/** IPv4 CIDR match; IPv6 entries are compared as exact literals. */
export function addressInCidrs(ip: string, cidrs: string[]): boolean {
  const value = ip.toLowerCase()
  for (const cidr of cidrs) {
    if (cidr.includes(':')) {
      if (value === cidr.toLowerCase()) return true
      continue
    }
    const [networkRaw, prefixRaw] = cidr.split('/')
    if (!networkRaw || !prefixRaw) continue
    const prefix = Number(prefixRaw)
    const networkParts = networkRaw.split('.').map(Number)
    const ipParts = value.split('.').map(Number)
    if (networkParts.length !== 4 || ipParts.length !== 4) continue
    if (networkParts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) continue
    if (ipParts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) continue
    if (Number.isNaN(prefix) || prefix < 0 || prefix > 32) continue
    let match = true
    for (let i = 0; i < 4; i++) {
      const bits = prefix - i * 8
      if (bits <= 0) return true
      const mask = bits >= 8 ? 0xff : (0xff << (8 - bits)) & 0xff
      if (((networkParts[i] as number) & mask) !== ((ipParts[i] as number) & mask)) {
        match = false
        break
      }
    }
    if (match) return true
  }
  return false
}

/** Identity label HMACed into the rate-limit key; raw identities never stored. */
export function hmacIdentity(secret: string, identity: string): string {
  return createHmac('sha256', secret).update(identity).digest('hex')
}

export function bearerToken(headers: Record<string, string | undefined>): string | undefined {
  const raw = (headers.authorization ?? '').trim()
  if (!raw.toLowerCase().startsWith('bearer ')) return undefined
  const token = raw.slice(7).trim()
  return token.length > 0 ? token : undefined
}

/** Length-gated constant-time byte comparison for token secrets. */
export function tokensMatch(configured: string, presented: string): boolean {
  const expected = new TextEncoder().encode(configured)
  const actual = new TextEncoder().encode(presented)
  if (expected.length !== actual.length) return false
  let result = 0
  for (let i = 0; i < expected.length; i++) {
    result |= (expected[i] as number) ^ (actual[i] as number)
  }
  return result === 0
}

interface ClientInfo {
  ip: string
  peer: string | null
  trusted: boolean
}

function resolveClientIp(
  server: unknown,
  request: Request,
  headers: Record<string, string | undefined>,
  trustedProxyCidrs: string[],
): ClientInfo {
  let peer: string | null = null
  try {
    const bunServer = server as
      | { requestIP?: (req: Request) => { address?: string } | null }
      | null
      | undefined
    peer = bunServer?.requestIP?.(request)?.address?.toLowerCase() ?? null
  } catch {
    peer = null
  }
  const trusted = peer !== null && addressInCidrs(peer, trustedProxyCidrs)
  if (trusted) {
    // Fallback order: X-Forwarded-For (first entry) -> X-Real-IP -> Forwarded.
    const xff = headers['x-forwarded-for']
    if (xff) {
      const first = xff.split(',')[0]?.trim().toLowerCase()
      if (first) return { ip: first, peer, trusted }
    }
    const realIp = headers['x-real-ip']
    if (realIp) return { ip: realIp.trim().toLowerCase(), peer, trusted }
    const forwarded = headers.forwarded
    if (forwarded) {
      const match = /for\s*=\s*"?([^;, "]+)"?/i.exec(forwarded)
      const ip = match?.[1]?.toLowerCase().replace(/^\[|\](:\d+)?$/g, '')
      if (ip) return { ip, peer, trusted }
    }
  }
  return { ip: peer ?? '', peer, trusted }
}

function identityFor(info: ClientInfo, headers: Record<string, string | undefined>): string {
  if (info.ip !== '') return `ip:${info.ip}`
  // Unresolvable peer (rare): fall back to a bounded client-provided bucket.
  const fwd = headers['x-forwarded-for'] ?? headers['user-agent'] ?? 'unknown'
  return `untrusted:${fwd.slice(0, 64)}`
}

/**
 * Builds the per-request guard for creation routes.
 * Order: body size bound -> IP fixed window -> token check (mode 'auth')
 * -> authenticated-token fixed window. Redis errors fail closed (503).
 */
export function createCreationGuard(
  config: GuardConfig,
  store: RedisStore,
  logger: TelemetryLogger,
): (ctx: RequestLike) => Promise<{ authenticated: boolean }> {
  async function check(scope: 'ip' | 'auth', identity: string, max: number): Promise<void> {
    const hashed = hmacIdentity(config.hmacSecret, identity)
    const key = `cutl:rl:${scope}:${hashed}`
    const { count, ttlSeconds } = await store.incrWindow(key, config.windowSeconds)
    if (count > max) {
      throw new RateLimitError(ttlSeconds > 0 ? ttlSeconds : config.windowSeconds, scope)
    }
  }

  const invalidAuth = (): never => {
    logger.warn('auth.failed', 'Invalid or missing authorization token', {})
    throw unauthorized('Invalid or missing authorization token')
  }

  return async function guard(ctx: RequestLike): Promise<{ authenticated: boolean }> {
    const headerMap: Record<string, string | undefined> = {}
    for (const [name, value] of Object.entries(ctx.headers)) {
      headerMap[name.toLowerCase()] = value
    }
    const contentLength = headerMap['content-length']
    if (contentLength && Number(contentLength) > config.bodyLimitBytes) {
      throw new ApiError(413, 'Request body too large')
    }

    if (config.enabled) {
      const info = resolveClientIp(ctx.server, ctx.request, headerMap, config.trustedProxyCidrs)
      await check('ip', identityFor(info, headerMap), config.max)
    }

    if (config.mode === 'auth') {
      if (config.authToken === undefined) return { authenticated: false }
      const token = bearerToken(headerMap)
      if (token === undefined) invalidAuth()
      if (!tokensMatch(config.authToken as string, token as string)) invalidAuth()
      if (config.enabled) {
        await check('auth', `token:${token as string}`, config.authMax)
      }
      return { authenticated: true }
    }
    return { authenticated: false }
  }
}
