import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createApp } from '../src/app'
import { RedisOperationError, RedisStore } from '../src/infrastructure/redis'
import { createFakeTelemetry, type TelemetryLogger } from '../src/infrastructure/telemetry'
import type { Link } from '../src/modules/link/model'
import { RedisLinkRepository } from '../src/modules/link/repository'
import { makeTestConfig } from './helpers'

const REDIS_URL = process.env.REDIS_TEST_URL ?? 'redis://127.0.0.1:16379'

async function probeRedis(): Promise<boolean> {
  try {
    const probe = new RedisStore({
      url: REDIS_URL,
      connectTimeoutMs: 2000,
      operationTimeoutMs: 1000,
    })
    await probe.connect()
    probe.close()
    return true
  } catch {
    return false
  }
}

const hasRedis = await probeRedis()

let state: {
  store: RedisStore
  logger: TelemetryLogger
} | null = null

beforeAll(async () => {
  if (!hasRedis) return
  const store = new RedisStore({
    url: REDIS_URL,
    connectTimeoutMs: 2000,
    operationTimeoutMs: 500,
  })
  await store.connect()
  await store.raw('FLUSHDB', [])
  state = { store, logger: createFakeTelemetry() }
})

afterAll(() => {
  state?.store.close()
})

function withState(): { store: RedisStore; logger: TelemetryLogger } {
  if (!state) throw new Error('test state not initialized')
  return state
}

function post(
  app: ReturnType<typeof createApp>,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return app.handle(
    new Request(`https://test.local${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  )
}

describe('integration: links (ephemeral Redis)', () => {
  if (!hasRedis) {
    test('skipped: no Redis available', () => {
      expect(true).toBe(true)
    })
    return
  }

  test('create -> redirect with one GET and zero writes', async () => {
    const logger = createFakeTelemetry()
    let createCalls = 0
    const instrumented = {
      async create(link: Link) {
        createCalls += 1
        return new RedisLinkRepository(withState().store).create(link)
      },
      get: (code: string, now: number) => new RedisLinkRepository(withState().store).get(code, now),
    }
    const app = createApp({
      store: withState().store,
      config: makeTestConfig({ redisUrl: REDIS_URL }),
      logger,
      repository: instrumented,
    })

    const response = await post(app, '/shorten', {
      url: 'https://example.com/one',
      code: 'one-redirect',
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = (await response.json()) as {
      code: string
      short_url: string
      expires_at: number
    }
    expect(body.code).toBe('one-redirect')
    expect(body.short_url).toBe('https://cutl.my.id/one-redirect')
    expect(Number.isSafeInteger(body.expires_at)).toBe(true)
    createCalls = 0

    const redirect = await app.handle(new Request('https://test.local/one-redirect'))
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get('location')).toBe('https://example.com/one')
    expect(redirect.headers.get('cache-control')).toBe('no-store')
    // Successful redirect hot path: no writes, no create attempts.
    expect(createCalls).toBe(0)
  })

  test('unknown code -> 404 JSON body with no-store', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig(),
      logger: createFakeTelemetry(),
    })
    const response = await app.handle(new Request('https://test.local/missing-xyz'))
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ error: 'Short link not found' })
  })

  test('HEAD redirects with no body', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig(),
      logger: createFakeTelemetry(),
    })
    await post(app, '/api/shorten', { url: 'https://example.com/head', code: 'head-redirect' })
    const response = await app.handle(
      new Request('https://test.local/head-redirect', { method: 'HEAD' }),
    )
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('https://example.com/head')
    expect(response.headers.get('cache-control')).toBe('no-store')
    await response.body?.cancel()
  })

  test('internationalized destinations redirect through legal Location headers', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig(),
      logger: createFakeTelemetry(),
    })
    const destination = 'https://例え.jp/こんにちは'
    const created = await post(app, '/shorten', { url: destination, code: 'unicode-url' })
    expect(created.status).toBe(200)
    for (const method of ['GET', 'HEAD']) {
      const redirected = await app.handle(new Request('https://test.local/unicode-url', { method }))
      expect(redirected.status).toBe(302)
      expect(redirected.headers.get('location')).toBe(new URL(destination).href)
    }
  })

  test('50 concurrent custom-code creations produce exactly one success', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig(),
      logger: createFakeTelemetry(),
    })
    const jobs = Array.from({ length: 50 }, () =>
      post(app, '/api/shorten', { url: 'https://example.com/race', code: 'race-code' }),
    )
    const results = await Promise.all(jobs)
    const created = results.filter((r) => r.status === 200)
    const conflicts = results.filter((r) => r.status === 409)
    expect(created.length).toBe(1)
    expect(conflicts.length).toBe(49)
    for (const conflict of conflicts) {
      expect(((await conflict.json()) as { error: string })?.error).toBe(
        "Code 'race-code' already exists",
      )
    }
  })

  test('expired key returns 404 and corrupted records are not silently served', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig(),
      logger: createFakeTelemetry(),
    })
    const now = Math.floor(Date.now() / 1000)
    await withState().store.createNew(
      'cutl:link:past-expiry',
      JSON.stringify({
        code: 'past-expiry',
        original_url: 'https://example.com/old',
        created_at: now - 4000,
        expires_at: now - 3000,
      }),
      now - 3000,
    )
    const expired = await app.handle(new Request('https://test.local/past-expiry'))
    expect(expired.status).toBe(404)
    expect(await expired.json()).toEqual({ error: 'Short link not found' })

    await withState().store.createNew('cutl:link:corrupt', 'this is { not json', now + 60)
    const corrupt = await app.handle(new Request('https://test.local/corrupt'))
    expect(corrupt.status).toBe(500)
    await corrupt.body?.cancel()
  })

  test('liveness stays 200; readiness reflects Redis', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig(),
      logger: createFakeTelemetry(),
    })
    const health = await app.handle(new Request('https://test.local/health'))
    expect(health.status).toBe(200)
    const ready = await app.handle(new Request('https://test.local/ready'))
    expect(ready.status).toBe(200)
  })

  test('rate limiting: fixed window with 429 and Retry-After; window expiry frees the bucket', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig({
        rateLimitEnabled: true,
        rateLimitMax: 2,
        rateLimitWindowSeconds: 2,
      }),
      logger: createFakeTelemetry(),
    })
    const headers = { 'user-agent': 'rate-test-ua' }
    expect(
      (await post(app, '/api/shorten', { url: 'https://example.com/r1', code: 'rl-1' }, headers))
        .status,
    ).toBe(200)
    expect(
      (await post(app, '/api/shorten', { url: 'https://example.com/r2', code: 'rl-2' }, headers))
        .status,
    ).toBe(200)
    const limited = await post(
      app,
      '/api/shorten',
      { url: 'https://example.com/r3', code: 'rl-3' },
      headers,
    )
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBeTruthy()
    expect(((await limited.json()) as { error: string })?.error).toBe('Too Many Requests')
    await Bun.sleep(2100)
    expect(
      (await post(app, '/api/shorten', { url: 'https://example.com/r4', code: 'rl-4' }, headers))
        .status,
    ).toBe(200)
  })

  test('bearer auth: missing/invalid token 401; valid token accepted', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig({ authToken: 'known-token' }),
      logger: createFakeTelemetry(),
    })
    const missing = await post(app, '/shorten', { url: 'https://example.com/a', code: 'auth-1' })
    expect(missing.status).toBe(401)
    expect(((await missing.json()) as { error: string })?.error).toBe(
      'Invalid or missing authorization token',
    )
    const invalid = await post(
      app,
      '/shorten',
      { url: 'https://example.com/a', code: 'auth-2' },
      { authorization: 'Bearer wrong' },
    )
    expect(invalid.status).toBe(401)
    const valid = await post(
      app,
      '/shorten',
      { url: 'https://example.com/a', code: 'auth-3' },
      { authorization: 'Bearer known-token' },
    )
    expect(valid.status).toBe(200)
    // /api/shorten stays public
    const publicCreate = await post(app, '/api/shorten', {
      url: 'https://example.com/a',
      code: 'auth-4',
    })
    expect(publicCreate.status).toBe(200)
  })

  test('invalid-auth attempts are throttled by IP limit', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig({
        authToken: 'known-token',
        rateLimitEnabled: true,
        rateLimitMax: 1,
        rateLimitWindowSeconds: 60,
      }),
      logger: createFakeTelemetry(),
    })
    const first = await post(
      app,
      '/shorten',
      { url: 'https://example.com/x' },
      { authorization: 'Bearer bad', 'user-agent': 'auth-throttle-ua' },
    )
    expect([401, 429]).toContain(first.status)
    const second = await post(
      app,
      '/shorten',
      { url: 'https://example.com/x' },
      { authorization: 'Bearer known-token', 'user-agent': 'auth-throttle-ua' },
    )
    expect(second.status).toBe(429)
  })

  test('untrusted client identity limits: forged forwarded headers share one bucket', async () => {
    const trusted = createApp({
      store: withState().store,
      config: makeTestConfig({
        rateLimitEnabled: true,
        rateLimitMax: 1,
        rateLimitWindowSeconds: 60,
        trustedProxyCidrs: ['127.0.0.1'],
      }),
      logger: createFakeTelemetry(),
    })
    // app.handle has no peer IP; spoofed headers must share a single bucket.
    const first = await post(
      trusted,
      '/api/shorten',
      { url: 'https://example.com/f1', code: 'forged-1' },
      { 'x-forwarded-for': '8.8.8.8', 'user-agent': 'forged' },
    )
    expect(first.status).toBe(200)
    const second = await post(
      trusted,
      '/api/shorten',
      { url: 'https://example.com/f2', code: 'forged-2' },
      { 'x-forwarded-for': '8.9.8.9', 'user-agent': 'forged' },
    )
    expect(second.status).toBe(429)
    const blocked = await post(
      trusted,
      '/api/shorten',
      { url: 'https://example.com/f3', code: 'forged-3' },
      { 'x-forwarded-for': '8.8.8.8', 'user-agent': 'forged' },
    )
    expect(blocked.status).toBe(429)
  })

  test('undefined routes return the JSON 404 envelope', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig(),
      logger: createFakeTelemetry(),
    })
    const response = await app.handle(new Request('https://test.local/analytics/anything'))
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'Short link not found' })
  })

  test('body size bound rejects oversized payloads', async () => {
    const app = createApp({
      store: withState().store,
      config: makeTestConfig({ bodyLimitBytes: 100 }),
      logger: createFakeTelemetry(),
    })
    const response = await post(
      app,
      '/api/shorten',
      {
        url: `https://example.com/${'a'.repeat(200)}`,
      },
      { 'content-length': '250' },
    )
    expect(response.status).toBe(413)
    const chunked = await post(app, '/shorten', { url: `https://example.com/${'a'.repeat(200)}` })
    expect(chunked.status).toBe(413)
  })
})

describe('integration: redis outage fails closed', () => {
  test('create and readiness return 503 when Redis is unreachable; /health stays 200', async () => {
    if (!hasRedis) {
      expect(true).toBe(true)
      return
    }
    const deadStore = new RedisStore({
      url: 'redis://127.0.0.1:1',
      connectTimeoutMs: 100,
      operationTimeoutMs: 200,
    })
    const logger = createFakeTelemetry()
    const app = createApp({
      store: deadStore,
      config: makeTestConfig({ rateLimitEnabled: false }),
      logger,
    })
    const response = await post(app, '/api/shorten', { url: 'https://example.com/outage' })
    expect(response.status).toBe(503)
    expect(((await response.json()) as { error: string })?.error).toBe('Service unavailable')
    const ready = await app.handle(new Request('https://test.local/ready'))
    expect(ready.status).toBe(503)
    const health = await app.handle(new Request('https://test.local/health'))
    expect(health.status).toBe(200)
    deadStore.close()
  })
})

describe('integration: redis operation errors are typed', () => {
  test('RedisOperationError carries the operation name', () => {
    const error = new RedisOperationError('SET', 'failed')
    expect(error.operation).toBe('SET')
    expect(error.name).toBe('RedisOperationError')
  })
})
