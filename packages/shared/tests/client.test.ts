import { describe, expect, test } from 'bun:test'
import { checkHealth, createShortLink, type FetchLike, type HttpClientConfig } from '../src/client'
import { ClientError, statusToErrorKind } from '../src/contracts'

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

const baseConfig: HttpClientConfig = {
  server: 'https://cutl.my.id',
  fetchImpl: async () =>
    jsonResponse({
      code: 'abc12345',
      short_url: 'https://cutl.my.id/abc12345',
      expires_at: 1797120000,
    }),
}

describe('createShortLink', () => {
  test('returns the exact documented response object', async () => {
    let seenUrl = ''
    let seenInit: RequestInit = {}
    const impl: FetchLike = async (url, init) => {
      seenUrl = url.toString()
      seenInit = init ?? {}
      return jsonResponse({
        code: 'abc12345',
        short_url: 'https://cutl.my.id/abc12345',
        expires_at: 1797120000,
      })
    }
    const result = await createShortLink(
      { ...baseConfig, fetchImpl: impl },
      { url: 'https://example.com' },
    )
    expect(result).toEqual({
      code: 'abc12345',
      short_url: 'https://cutl.my.id/abc12345',
      expires_at: 1797120000,
    })
    expect(seenUrl).toBe('https://cutl.my.id/shorten')
    expect(seenInit.method).toBe('POST')
    expect(seenInit.redirect).toBe('error')
    expect(seenInit.credentials).toBe('omit')
  })

  test('sends bearer token only when configured', async () => {
    const impl: FetchLike = async (_url, init) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer secret')
      return jsonResponse({ code: 'x', short_url: 'https://cutl.my.id/x', expires_at: 1 })
    }
    await createShortLink(
      { ...baseConfig, token: 'secret', fetchImpl: impl },
      { url: 'https://example.com' },
    )
  })

  test('maps error statuses to typed errors with server messages', async () => {
    const impl: FetchLike = async () => jsonResponse({ error: "Code 'docs' already exists" }, 409)
    expect(
      createShortLink({ ...baseConfig, fetchImpl: impl }, { url: 'https://example.com' }),
    ).rejects.toMatchObject({
      kind: 'conflict',
      status: 409,
      message: "Code 'docs' already exists",
    })
  })

  test('includes retry-after for 429', async () => {
    const impl: FetchLike = async () =>
      new Response(JSON.stringify({ error: 'Too Many Requests' }), {
        status: 429,
        headers: { 'retry-after': '42', 'content-type': 'application/json' },
      })
    const promise = createShortLink(
      { ...baseConfig, fetchImpl: impl },
      { url: 'https://example.com' },
    )
    const caught = await promise.catch((e) => e)
    expect(caught).toBeInstanceOf(ClientError)
    expect((caught as ClientError).retryAfter).toBe(42)
    expect((caught as ClientError).kind).toBe('rate_limit')
  })

  test('does not retry POST on network failure', async () => {
    let calls = 0
    const impl: FetchLike = async () => {
      calls += 1
      throw new TypeError('network down')
    }
    const promise = createShortLink(
      { ...baseConfig, fetchImpl: impl },
      { url: 'https://example.com' },
    )
    const caught = await promise.catch((e) => e)
    expect(calls).toBe(1)
    expect((caught as ClientError).kind).toBe('network')
  })

  test('maps timeout to typed error', async () => {
    const impl: FetchLike = async () => {
      await Bun.sleep(200)
      return jsonResponse({ code: 'x', short_url: 'x', expires_at: 1 })
    }
    const caught = await createShortLink(
      { ...baseConfig, fetchImpl: impl, timeoutMs: 50 },
      { url: 'https://example.com' },
    ).catch((e) => e)
    expect((caught as ClientError).kind).toBe('timeout')
  })

  test('rejects malformed success payloads', async () => {
    const impl: FetchLike = async () => jsonResponse({ code: 'x' })
    const caught = await createShortLink(
      { ...baseConfig, fetchImpl: impl },
      { url: 'https://example.com' },
    ).catch((e) => e)
    expect((caught as ClientError).kind).toBe('malformed_response')
  })

  test('rejects unsafe short URL schemes', async () => {
    const fetchImpl: FetchLike = async () =>
      jsonResponse({ code: 'x', short_url: 'javascript:alert(1)', expires_at: 1 })
    await expect(
      createShortLink({ ...baseConfig, fetchImpl }, { url: 'https://example.com' }),
    ).rejects.toMatchObject({ kind: 'malformed_response' })
  })

  test('times out while reading a stalled response body', async () => {
    const fetchImpl: FetchLike = async () => new Response(new ReadableStream())
    await expect(
      createShortLink({ ...baseConfig, fetchImpl, timeoutMs: 20 }, { url: 'https://example.com' }),
    ).rejects.toMatchObject({ kind: 'timeout' })
  })

  test('rejects non-origin server URLs', async () => {
    expect(() =>
      createShortLink(
        { ...baseConfig, server: 'https://user:pass@cutl.my.id' },
        { url: 'https://example.com' },
      ),
    ).toThrow()
  })
})

describe('checkHealth', () => {
  test('true on 2xx', async () => {
    const ok = await checkHealth({
      server: 'https://cutl.my.id',
      fetchImpl: async () => jsonResponse({ status: 'ok' }),
    })
    expect(ok).toBe(true)
  })

  test('false on network/timeout errors', async () => {
    const failing: FetchLike = async () => {
      throw new TypeError('down')
    }
    expect(await checkHealth({ server: 'https://cutl.my.id', fetchImpl: failing })).toBe(false)
  })
})

describe('statusToErrorKind', () => {
  test('maps statuses', () => {
    expect(statusToErrorKind(400)).toBe('validation')
    expect(statusToErrorKind(401)).toBe('unauthorized')
    expect(statusToErrorKind(404)).toBe('not_found')
    expect(statusToErrorKind(409)).toBe('conflict')
    expect(statusToErrorKind(429)).toBe('rate_limit')
    expect(statusToErrorKind(503)).toBe('unavailable')
    expect(statusToErrorKind(500)).toBe('server')
  })
})
