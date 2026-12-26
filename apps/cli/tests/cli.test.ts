import { describe, expect, test } from 'bun:test'
import { resolveServerConfig } from '../src/config'
import { formatExpirationLocal } from '../src/output'

describe('resolveServerConfig', () => {
  test('precedence: flag > env > default', () => {
    expect(resolveServerConfig({ server: 'https://a.example', env: {} }).server).toBe(
      'https://a.example',
    )
    expect(resolveServerConfig({ env: { CUTL_SERVER: 'https://b.example' } }).server).toBe(
      'https://b.example',
    )
    expect(resolveServerConfig({ env: {} }).server).toBe('https://cutl.my.id')
    // flag beats env
    expect(
      resolveServerConfig({
        server: 'https://a.example',
        env: { CUTL_SERVER: 'https://b.example' },
      }).server,
    ).toBe('https://a.example')
  })

  test('rejects non-HTTP(S) and remote HTTP servers', () => {
    expect(() => resolveServerConfig({ server: 'ftp://x', env: {} })).toThrow()
    expect(() => resolveServerConfig({ server: 'http://short.example.org', env: {} })).toThrow()
  })

  test('allows loopback HTTP', () => {
    expect(resolveServerConfig({ server: 'http://127.0.0.1:3233', env: {} }).server).toBe(
      'http://127.0.0.1:3233',
    )
  })

  test('token comes only from CUTL_TOKEN', () => {
    expect(resolveServerConfig({ env: { CUTL_TOKEN: 'tok' } }).token).toBe('tok')
    expect(resolveServerConfig({ env: { CUTL_TOKEN: '' } }).token).toBeUndefined()
    expect(resolveServerConfig({ env: {} }).token).toBeUndefined()
  })
})

describe('formatExpirationLocal', () => {
  test('renders RFC3339 with seconds and numeric offset', () => {
    const formatted = formatExpirationLocal(1800000000)
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/)
    // Round-trips to the same instant regardless of the local zone.
    expect(new Date(formatted).getTime() / 1000).toBe(1800000000)
  })
})
