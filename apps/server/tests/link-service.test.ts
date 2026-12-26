import { beforeEach, describe, expect, test } from 'bun:test'
import {
  type CapturedLog,
  createFakeTelemetry,
  type TelemetryLogger,
} from '../src/infrastructure/telemetry'
import type { LinkRepository } from '../src/modules/link/repository'
import { LinkService } from '../src/modules/link/service'
import { createShortLinkRequest, makeService } from './helpers'

describe('LinkService.create with fake repository', () => {
  let logger: TelemetryLogger & { records: CapturedLog[] }
  let repo: { store: Map<string, string>; created: number }

  beforeEach(() => {
    logger = createFakeTelemetry()
    repo = { store: new Map(), created: 0 }
  })

  function makeRepoWith(conflictCodes: Set<string> = new Set()): LinkRepository {
    return {
      async create(link) {
        repo.created += 1
        if (conflictCodes.has(link.code) || repo.store.has(link.code)) return 'conflict'
        repo.store.set(link.code, JSON.stringify(link))
        return 'ok'
      },
      async get(code) {
        const raw = repo.store.get(code)
        return raw ? JSON.parse(raw) : null
      },
    }
  }

  test('creates a link with default TTL 7d and the documented response shape', async () => {
    const service = makeService(makeRepoWith(), logger, () => 1000)
    const result = await service.create(createShortLinkRequest({ url: 'https://example.com/docs' }))
    expect(result.code).toHaveLength(8)
    expect(result.short_url).toBe(`https://cutl.my.id/${result.code}`)
    expect(result.expires_at).toBe(1000 + 604_800)
    expect(repo.created).toBe(1)
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'link.created',
        attrs: { 'link.ttl_seconds': 604_800, 'link.custom_code': false },
      }),
    ])
  })

  test('rejects invalid URL with the documented message and never touches repository', async () => {
    const service = makeService(makeRepoWith(), logger)
    const promise = service.create(createShortLinkRequest({ url: 'nope' }))
    expect(promise).rejects.toMatchObject({
      status: 400,
      message: 'Invalid URL: URL must start with http:// or https://',
    })
    const caught = await promise.catch((e) => e)
    expect(caught.status).toBe(400)
    expect(repo.created).toBe(0)
  })

  test('uses the configured default TTL and skips generated reserved codes', async () => {
    const codes = ['HEALTH', 'usable']
    const service = new LinkService(
      makeRepoWith(),
      { baseUrl: 'https://cutl.my.id', codeLength: 6, defaultTtlSeconds: 3600 },
      logger,
      () => 1000,
      () => codes.shift() ?? 'second',
    )
    const result = await service.create({ url: 'https://example.com' })
    expect(result.code).toBe('usable')
    expect(result.expires_at).toBe(4600)
    expect(repo.created).toBe(1)
  })

  test('rejects loopback destination', async () => {
    const service = makeService(makeRepoWith(), logger)
    const promise = service.create(createShortLinkRequest({ url: 'http://localhost:3000' }))
    const caught = await promise.catch((e) => e)
    expect(caught.status).toBe(400)
  })

  test('rejects invalid TTL with documented message composition', async () => {
    const service = makeService(makeRepoWith(), logger)
    const caught = await service
      .create(createShortLinkRequest({ url: 'https://example.com', ttl: '4m' }))
      .catch((e) => e)
    expect(caught.status).toBe(400)
    expect(caught.message).toBe('Invalid TTL: TTL must be at least 300 seconds (5 minutes)')
  })

  test('rejects invalid code with the documented message', async () => {
    const service = makeService(makeRepoWith(), logger)
    const caught = await service
      .create(createShortLinkRequest({ url: 'https://example.com', code: 'a b!' }))
      .catch((e) => e)
    expect(caught.status).toBe(400)
    expect(caught.message).toBe(
      'Invalid code: Code can only contain letters, numbers, hyphens, and underscores',
    )
  })

  test('rejected reserved code case-insensitively', async () => {
    const service = makeService(makeRepoWith(), logger)
    const caught = await service
      .create(createShortLinkRequest({ url: 'https://example.com', code: 'HEALTH' }))
      .catch((e) => e)
    expect(caught.status).toBe(409)
  })

  test('custom code conflict is 409, never overwritten', async () => {
    const service = makeService(makeRepoWith(new Set(['docs'])), logger)
    const caught = await service
      .create(createShortLinkRequest({ url: 'https://example.com', code: 'docs' }))
      .catch((e) => e)
    expect(caught.status).toBe(409)
    expect(caught.message).toBe("Code 'docs' already exists")
  })

  test('generated collisions retry up to 10 attempts then 503', async () => {
    const sequence = [
      'AAAAAAAA',
      'BBBBBBBB',
      'CCCCCCCC',
      'DDDDDDDD',
      'EEEEEEEE',
      'FFFFFFFF',
      'GGGGGGGG',
      'HHHHHHHH',
      'IIIIIIII',
      'JJJJJJJJ',
    ]
    let index = 0
    const service = makeService(
      makeRepoWith(new Set(sequence)),
      logger,
      undefined,
      (length: number) => {
        const value = sequence[index % sequence.length] as string
        index += 1
        return value.slice(0, length)
      },
    )
    const caught = await service
      .create(createShortLinkRequest({ url: 'https://example.com' }))
      .catch((e) => e)
    expect(caught.status).toBe(503)
    expect(caught.message).toBe('Failed to generate unique code after multiple attempts')
    expect(repo.created).toBe(10)
  })

  test('generated collision recovers on a later attempt', async () => {
    const repository = makeRepoWith()
    const first = makeService(repository, logger, undefined, () => 'AAAAAAAA')
    await first.create(createShortLinkRequest({ url: 'https://example.com' }))
    logger.records.length = 0
    const sequence = ['AAAAAAAA', 'BBBBBBBB']
    let index = 0
    const second = makeService(repository, logger, undefined, () => sequence[index++] as string)
    const result = await second.create(createShortLinkRequest({ url: 'https://example.com' }))
    expect(result.code).toBe('BBBBBBBB')
    expect(repo.created).toBe(3)
  })

  test('preserves exact custom code and provided TTL', async () => {
    const service = makeService(makeRepoWith(), logger, () => 5000)
    const result = await service.create(
      createShortLinkRequest({ url: 'https://example.com', code: 'docs', ttl: '1h' }),
    )
    expect(result.code).toBe('docs')
    expect(result.expires_at).toBe(5000 + 3600)
  })

  test('operational repository failures propagate (not mapped to conflict/missing)', async () => {
    const failing: LinkRepository = {
      create: async () => {
        throw new Error('redis down')
      },
      get: async () => null,
    }
    const service = makeService(failing, logger)
    const caught = await service
      .create(createShortLinkRequest({ url: 'https://example.com' }))
      .catch((e) => e)
    expect(caught.name).toBe('Error')
    expect(caught.message).toBe('redis down')
  })
})
