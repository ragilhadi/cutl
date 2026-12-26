import { describe, expect, test } from 'bun:test'
import { addressInCidrs, bearerToken, hmacIdentity, tokensMatch } from '../src/plugins/rate-limit'

describe('addressInCidrs', () => {
  test('ipv4 prefix matching', () => {
    expect(addressInCidrs('10.1.2.3', ['10.0.0.0/8'])).toBe(true)
    expect(addressInCidrs('11.1.2.3', ['10.0.0.0/8'])).toBe(false)
    expect(addressInCidrs('10.1.2.3', ['10.1.2.0/24'])).toBe(true)
    expect(addressInCidrs('10.1.3.3', ['10.1.2.0/24'])).toBe(false)
    expect(addressInCidrs('192.168.1.1', ['192.168.1.0/24'])).toBe(true)
  })

  test('ipv6 exact matching', () => {
    expect(addressInCidrs('::1', ['::1'])).toBe(true)
    expect(addressInCidrs('::2', ['::1'])).toBe(false)
    expect(addressInCidrs('::1', ['fd00::1/48'])).toBe(false)
    expect(addressInCidrs('fd00::1234', ['fd00::/48'])).toBe(true)
  })

  test('empty list matches nothing', () => {
    expect(addressInCidrs('127.0.0.1', [])).toBe(false)
  })
})

describe('hmacIdentity', () => {
  test('stable and identity hiding', () => {
    expect(hmacIdentity('secret', 'ip:1.2.3.4')).toBe(hmacIdentity('secret', 'ip:1.2.3.4'))
    expect(hmacIdentity('secret', 'ip:1.2.3.4')).not.toContain('1.2.3.4')
    expect(hmacIdentity('secret', 'ip:1.2.3.4')).not.toBe(hmacIdentity('other', 'ip:1.2.3.4'))
  })
})

describe('tokensMatch', () => {
  test('constant-time safe comparison semantics', () => {
    expect(tokensMatch('secret', 'secret')).toBe(true)
    expect(tokensMatch('secret', 'secreT')).toBe(false)
    expect(tokensMatch('secret', 'secret2')).toBe(false)
    expect(tokensMatch('secret', '')).toBe(false)
  })
})

describe('bearerToken', () => {
  test('parses bearer scheme', () => {
    expect(bearerToken({ authorization: 'Bearer abc' })).toBe('abc')
    expect(bearerToken({ authorization: 'bearer abc' })).toBe('abc')
    expect(bearerToken({ authorization: 'Basic abc' })).toBeUndefined()
    expect(bearerToken({ authorization: 'Bearer ' })).toBeUndefined()
    expect(bearerToken({})).toBeUndefined()
  })
})
