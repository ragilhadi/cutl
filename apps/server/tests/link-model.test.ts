import { describe, expect, test } from 'bun:test'
import {
  deserializeLink,
  isExpired,
  type Link,
  linkKey,
  StoredDataError,
  serializeLink,
} from '../src/modules/link/model'
import { randomCode } from '../src/modules/link/service'

function makeLink(overrides: Partial<Link> = {}): Link {
  return {
    code: 'test-code',
    original_url: 'https://example.com',
    created_at: 1000,
    expires_at: 2000,
    ...overrides,
  }
}

describe('linkKey', () => {
  test('uses the documented prefix', () => {
    expect(linkKey('docs')).toBe('cutl:link:docs')
  })
})

describe('serializeLink/deserializeLink', () => {
  test('round-trips exactly four fields', () => {
    const link = makeLink()
    expect(JSON.parse(serializeLink(link))).toEqual(link)
    expect(JSON.parse(serializeLink(link)).extra).toBeUndefined()
  })

  test('rejects corrupted payloads', () => {
    expect(() => deserializeLink('not json')).toThrow(StoredDataError)
    expect(() => deserializeLink('{}')).toThrow(StoredDataError)
    expect(() => deserializeLink(JSON.stringify({ code: 'x' }))).toThrow(StoredDataError)
    expect(() =>
      deserializeLink(
        JSON.stringify({ code: 'x', original_url: 'u', created_at: 'a', expires_at: 2 }),
      ),
    ).toThrow(StoredDataError)
    expect(() =>
      deserializeLink(
        JSON.stringify({ code: 'x', original_url: 'u', created_at: 10, expires_at: 10 }),
      ),
    ).toThrow(StoredDataError)
  })

  test('accepts valid payloads', () => {
    const link = makeLink({ created_at: 0 })
    expect(deserializeLink(serializeLink(link))).toEqual(link)
  })
})

describe('isExpired', () => {
  test('expires exactly at the boundary', () => {
    const link = makeLink()
    expect(isExpired(link, 1999)).toBe(false)
    expect(isExpired(link, 2000)).toBe(true)
    expect(isExpired(link, 3000)).toBe(true)
  })
})

describe('randomCode generation', () => {
  test('uses the requested length and Base62 alphabet', () => {
    for (let i = 0; i < 100; i++) {
      expect(randomCode(8)).toMatch(/^[0-9A-Za-z]{8}$/)
    }
  })
})
