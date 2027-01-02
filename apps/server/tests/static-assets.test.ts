import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/app'
import { RedisStore } from '../src/infrastructure/redis'
import { createFakeTelemetry } from '../src/infrastructure/telemetry'
import { makeTestConfig } from './helpers'

test('serves crawler and favicon files without intercepting short links', async () => {
  const webDist = mkdtempSync(join(tmpdir(), 'cutl-web-'))
  const store = new RedisStore({
    url: 'redis://127.0.0.1:16379',
    connectTimeoutMs: 100,
    operationTimeoutMs: 100,
  })
  try {
    const files = [
      ['index.html', 'text/html', '<h1>cutl</h1>'],
      ['robots.txt', 'text/plain', 'User-agent: *'],
      ['sitemap.xml', 'application/xml', '<urlset/>'],
      ['favicon.svg', 'image/svg+xml', '<svg/>'],
      ['favicon.ico', 'image/x-icon', 'icon'],
      ['favicon.png', 'image/png', 'icon'],
      ['apple-touch-icon.png', 'image/png', 'icon'],
      ['social-preview.png', 'image/png', 'preview'],
    ] as const
    for (const [filename, , content] of files) {
      await Bun.write(join(webDist, filename), content)
    }
    const app = createApp({
      store,
      config: makeTestConfig({ webDist }),
      logger: createFakeTelemetry(),
      repository: {
        async create() {
          return 'ok'
        },
        async get(code) {
          if (code !== 'robots') return null
          return {
            code,
            original_url: 'https://example.com/',
            created_at: 1000,
            expires_at: 2000,
          }
        },
      },
      now: () => 1500,
    })

    for (const [filename, contentType, content] of files) {
      const url = `https://test.local/${filename === 'index.html' ? '' : filename}`
      for (const method of ['GET', 'HEAD']) {
        const response = await app.handle(new Request(url, { method }))
        expect(response.status).toBe(200)
        expect(response.headers.get('content-type')).toStartWith(contentType)
        expect(await response.text()).toBe(method === 'HEAD' ? '' : content)
      }
    }

    for (const method of ['GET', 'HEAD']) {
      const redirect = await app.handle(new Request('https://test.local/robots', { method }))
      expect(redirect.status).toBe(302)
      expect(redirect.headers.get('location')).toBe('https://example.com/')
      expect(redirect.headers.get('cache-control')).toBe('no-store')
    }
    const missing = await app.handle(new Request('https://test.local/unknown.xml'))
    expect(missing.status).toBe(404)
  } finally {
    store.close()
    rmSync(webDist, { recursive: true, force: true })
  }
})
