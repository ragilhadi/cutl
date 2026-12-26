import { describe, expect, test } from 'bun:test'
import { loadConfig } from '../src/config'

const baseEnv: Record<string, string | undefined> = {}

describe('loadConfig', () => {
  test('applies documented defaults', () => {
    const config = loadConfig(baseEnv)
    expect(config.host).toBe('0.0.0.0')
    expect(config.port).toBe(3000)
    expect(config.baseUrl).toBe('https://cutl.my.id')
    expect(config.nodeEnv).toBe('development')
    expect(config.redisUrl).toBe('redis://localhost:6379')
    expect(config.codeLength).toBe(8)
    expect(config.rateLimitMax).toBe(30)
    expect(config.rateLimitAuthMax).toBe(120)
    expect(config.rateLimitWindowSeconds).toBe(60)
    expect(config.openapiEnabled).toBe(false)
    expect(config.otel.enabled).toBe(false)
    expect(config.corsOrigins).toEqual(['https://web.cutl.my.id'])
  })

  test('BASE_URL must be a valid HTTP(S) origin', () => {
    expect(() => loadConfig({ ...baseEnv, BASE_URL: 'not a url' })).toThrow()
    expect(() => loadConfig({ ...baseEnv, BASE_URL: 'ftp://x' })).toThrow()
    expect(() => loadConfig({ ...baseEnv, BASE_URL: 'https://user:pass@cutl.my.id' })).toThrow()
  })

  test('BIND_ADDRESS fallback and conflict detection', () => {
    const bound = loadConfig({ ...baseEnv, BIND_ADDRESS: '127.0.0.1:5000' })
    expect(bound.host).toBe('127.0.0.1')
    expect(bound.port).toBe(5000)
    expect(() => loadConfig({ ...baseEnv, BIND_ADDRESS: '0.0.0.0:3000', PORT: '4000' })).toThrow(
      'BIND_ADDRESS conflicts with HOST/PORT; configure only one',
    )
  })

  test('rate-limit secret is required in production', () => {
    expect(() =>
      loadConfig({ ...baseEnv, NODE_ENV: 'production', RATE_LIMIT_ENABLED: 'true' }),
    ).toThrow('RATE_LIMIT_HMAC_SECRET is required in production when RATE_LIMIT_ENABLED=true')
    const prod = loadConfig({
      ...baseEnv,
      NODE_ENV: 'production',
      RATE_LIMIT_ENABLED: 'true',
      RATE_LIMIT_HMAC_SECRET: 'stable',
    })
    expect(prod.rateLimitHmacSecret).toBe('stable')
    // Disabled limiting does not require a secret.
    loadConfig({ ...baseEnv, NODE_ENV: 'production', RATE_LIMIT_ENABLED: 'false' })
  })

  test('dev generates a transient secret when unset', () => {
    const dev = loadConfig({ ...baseEnv })
    expect(dev.rateLimitHmacSecret.length).toBeGreaterThan(0)
  })

  test('CODE_LENGTH bounds', () => {
    expect(() => loadConfig({ ...baseEnv, CODE_LENGTH: '0' })).toThrow()
    expect(() => loadConfig({ ...baseEnv, CODE_LENGTH: '33' })).toThrow()
    expect(loadConfig({ ...baseEnv, CODE_LENGTH: '6' }).codeLength).toBe(6)
  })

  test('APP_VERSION falls back to repository version file', () => {
    const config = loadConfig({ ...baseEnv })
    expect(config.appVersion).toMatch(/^\d+\.\d+/)
    expect(loadConfig({ ...baseEnv, APP_VERSION: '9.9.9' }).appVersion).toBe('9.9.9')
  })

  test('OTLP protocol alignment enforced', () => {
    expect(() => loadConfig({ ...baseEnv, OTEL_EXPORTER_OTLP_LOGS_PROTOCOL: 'http/json' })).toThrow(
      'Only OTEL_EXPORTER_OTLP_LOGS_PROTOCOL=http/protobuf is supported',
    )
    expect(() => loadConfig({ ...baseEnv, OTEL_ENABLED: 'true' })).not.toThrow()
  })

  test('AUTH_TOKEN empty string means no auth', () => {
    expect(loadConfig({ ...baseEnv, AUTH_TOKEN: '' }).authToken).toBeUndefined()
    expect(loadConfig({ ...baseEnv, AUTH_TOKEN: 'x' }).authToken).toBe('x')
  })

  test('CORS origins list validated', () => {
    expect(loadConfig({ CORS_ORIGINS: '' }).corsOrigins).toEqual([])
    expect(
      loadConfig({ ...baseEnv, CORS_ORIGINS: 'https://a.example, https://b.example' }).corsOrigins,
    ).toEqual(['https://a.example', 'https://b.example'])
    expect(() => loadConfig({ ...baseEnv, CORS_ORIGINS: 'nonsense' })).toThrow()
  })

  test('rejects out-of-range ports and honors the default TTL', () => {
    expect(() => loadConfig({ PORT: '65536' })).toThrow()
    expect(() => loadConfig({ BIND_ADDRESS: 'localhost:0' })).toThrow()
    expect(loadConfig({ DEFAULT_TTL: '1h' }).defaultTtlSeconds).toBe(3600)
  })
})
