import { createHmac, timingSafeEqual } from 'node:crypto'
import { BlockList, isIP } from 'node:net'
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

/** Matches IPv4 and IPv6 addresses against CIDRs or exact IP literals. */
export function addressInCidrs(ip: string, cidrs: string[]): boolean {
  const version = isIP(ip)
  if (!version) return false
  const blockList = new BlockList()
  for (const cidr of cidrs) {
    const [network, prefixRaw, extra] = cidr.split('/')
    if (!network || extra !== undefined) continue
    const networkVersion = isIP(network)
    if (!networkVersion) continue
    const family = networkVersion === 4 ? 'ipv4' : 'ipv6'
    if (prefixRaw === undefined) {
      blockList.addAddress(network, family)
      continue
    }
    if (!/^\d+$/.test(prefixRaw)) continue
    const prefix = Number(prefixRaw)
    if (prefix > (networkVersion === 4 ? 32 : 128)) continue
    blockList.addSubnet(network, prefix, family)
  }
  return blockList.check(ip, version === 4 ? 'ipv4' : 'ipv6')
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
  return timingSafeEqual(expected, actual)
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
    // Walk X-Forwarded-For from the nearest proxy toward the client.
    // Ignore entries preceding the first untrusted hop.
    const xff = headers['x-forwarded-for']
    if (xff) {
      const hops = xff.split(',').map((hop) => hop.trim().toLowerCase())
      if (hops.every((hop) => isIP(hop) !== 0)) {
        const client = hops.findLast((hop) => !addressInCidrs(hop, trustedProxyCidrs)) ?? hops[0]
        if (client) return { ip: client, peer, trusted }
      }
    }
    const realIp = headers['x-real-ip']
    if (realIp && isIP(realIp.trim())) return { ip: realIp.trim().toLowerCase(), peer, trusted }
    const forwarded = headers.forwarded
    if (forwarded) {
      const match = /for\s*=\s*"?([^;, "]+)"?/i.exec(forwarded)
      const ip = match?.[1]?.toLowerCase().replace(/^\[|\](:\d+)?$/g, '')
      if (ip && isIP(ip)) return { ip, peer, trusted }
    }
  }
  return { ip: peer ?? '', peer, trusted }
}

function identityFor(info: ClientInfo): string {
  if (info.ip !== '') return `ip:${info.ip}`
  // Missing peer information must not let clients choose their own bucket.
  return 'untrusted:unknown'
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
      await check('ip', identityFor(info), config.max)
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
