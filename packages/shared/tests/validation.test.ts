import { describe, expect, test } from 'bun:test'
import {
  isLoopbackServerHost,
  isReservedCode,
  isValidCode,
  validateCode,
  validateServerUrl,
  validateUrl,
} from '../src/validation'

describe('validateUrl', () => {
  test('accepts http(s) destinations and preserves the original string', () => {
    const url = 'https://example.com/docs?a=1&sig=keep'
    expect(validateUrl(url)).toBe(url)
    expect(validateUrl('http://example.com')).toBe('http://example.com')
  })

  test('rejects non-http schemes with documented message', () => {
    expect(() => validateUrl('ftp://example.com')).toThrow(
      'Invalid URL: URL must start with http:// or https://',
    )
    expect(() => validateUrl('example.com')).toThrow(
      'Invalid URL: URL must start with http:// or https://',
    )
    expect(() => validateUrl('')).toThrow('Invalid URL: URL must start with http:// or https://')
  })

  test('rejects the localhost substring rule', () => {
    expect(() => validateUrl('http://127.1')).toThrow()
    expect(() => validateUrl('http://2130706433')).toThrow()
    expect(() => validateUrl('http://[::1]')).toThrow()
    expect(() => validateUrl('http://localhost:3000/x')).toThrow(
      'Invalid URL: URL cannot point to localhost or 127.0.0.1',
    )
    expect(() => validateUrl('http://127.0.0.1:8080')).toThrow(
      'Invalid URL: URL cannot point to localhost or 127.0.0.1',
    )
    expect(() => validateUrl('https://localhost.example.com')).toThrow(
      'Invalid URL: URL cannot point to localhost or 127.0.0.1',
    )
  })

  test('rejects credentials inside the URL', () => {
    expect(() => validateUrl('https://user:pass@example.com')).toThrow()
  })

  test('rejects control characters and oversized URLs', () => {
    expect(() => validateUrl('https://example.com/\u0001')).toThrow()
    expect(() => validateUrl(`https://example.com/${'a'.repeat(5000)}`)).toThrow()
  })

  test('rejects malformed URLs', () => {
    expect(() => validateUrl('http://')).toThrow()
  })
})

describe('validateCode', () => {
  test('accepts 1-32 chars of [a-zA-Z0-9_-]', () => {
    expect(validateCode('docs')).toBe('docs')
    expect(validateCode('A_b-C9')).toBe('A_b-C9')
  })

  test('matches documented error messages', () => {
    expect(() => validateCode('')).toThrow('Invalid code: Code cannot be empty')
    expect(() => validateCode('a'.repeat(33))).toThrow(
      'Invalid code: Code cannot exceed 32 characters',
    )
    expect(() => validateCode('a b')).toThrow(
      'Invalid code: Code can only contain letters, numbers, hyphens, and underscores',
    )
    expect(() => validateCode('ünï')).toThrow(
      'Invalid code: Code can only contain letters, numbers, hyphens, and underscores',
    )
  })

  test('length limits agree with the regex', () => {
    expect(isValidCode('')).toBe(false)
    expect(isValidCode('a'.repeat(32))).toBe(true)
    expect(isValidCode('a'.repeat(33))).toBe(false)
  })
})

describe('isReservedCode', () => {
  test('case-insensitive reserved names', () => {
    expect(isReservedCode('shorten')).toBe(true)
    expect(isReservedCode('HEALTH')).toBe(true)
    expect(isReservedCode('OpenAPI')).toBe(true)
    expect(isReservedCode('analytics')).toBe(true)
    expect(isReservedCode('regular-word')).toBe(false)
  })
})

describe('validateServerUrl', () => {
  test('accepts https origins', () => {
    expect(validateServerUrl('https://cutl.my.id')).toBe('https://cutl.my.id')
    expect(validateServerUrl('https://short.example.org:8443/api')).toBe(
      'https://short.example.org:8443',
    )
  })

  test('allows loopback http for development', () => {
    expect(validateServerUrl('http://[::1]:3000')).toBe('http://[::1]:3000')
    expect(validateServerUrl('http://localhost:3000')).toBe('http://localhost:3000')
    expect(validateServerUrl('http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000')
  })

  test('rejects remote http', () => {
    expect(() => validateServerUrl('http://short.example.org')).toThrow(
      'HTTP is only allowed for loopback development servers (localhost, 127.0.0.1, ::1)',
    )
  })

  test('rejects credentials, query and fragment', () => {
    expect(() => validateServerUrl('https://user:pass@cutl.my.id')).toThrow(
      'Server URL must not contain credentials',
    )
    expect(() => validateServerUrl('https://cutl.my.id/?x=1')).toThrow(
      'Server URL must not contain query or fragment',
    )
    expect(() => validateServerUrl('https://cutl.my.id/#frag')).toThrow(
      'Server URL must not contain query or fragment',
    )
  })
})

describe('isLoopbackServerHost', () => {
  test('identifies loopback hosts', () => {
    expect(isLoopbackServerHost('localhost')).toBe(true)
    expect(isLoopbackServerHost('127.0.0.1')).toBe(true)
    expect(isLoopbackServerHost('localhost:3000')).toBe(true)
    expect(isLoopbackServerHost('api.example.com')).toBe(false)
  })
})
