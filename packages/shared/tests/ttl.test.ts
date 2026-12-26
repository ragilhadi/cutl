import { describe, expect, test } from 'bun:test'
import { formatTtl, parseTtl, resolveTtlSeconds, TtlError } from '../src/ttl'

describe('parseTtl', () => {
  test('accepts documented bound cases', () => {
    expect(parseTtl('5m')).toBe(300)
    expect(parseTtl('30d')).toBe(2_592_000)
    expect(parseTtl('1h')).toBe(3600)
    expect(parseTtl('7d')).toBe(604_800)
    expect(parseTtl('60m')).toBe(3600)
  })

  test('rejects invalid formats with documented messages', () => {
    expect(() => parseTtl('')).toThrow(TtlError)
    expect(() => parseTtl('m')).toThrow('Invalid TTL format')
    expect(() => parseTtl('abc')).toThrow('Invalid TTL format')
    expect(() => parseTtl('1x')).toThrow('Invalid TTL format')
    expect(() => parseTtl('1.5h')).toThrow('Invalid TTL format')
    expect(() => parseTtl('  5m')).toThrow('Invalid TTL format')
    expect(() => parseTtl('5m ')).toThrow('Invalid TTL format')
  })

  test('rejects the s unit', () => {
    expect(() => parseTtl('300s')).toThrow('Invalid TTL format')
    expect(() => parseTtl('30s')).toThrow('Invalid TTL format')
  })

  test('rejects below minimum with documented message', () => {
    expect(() => parseTtl('4m')).toThrow('TTL must be at least 300 seconds (5 minutes)')
  })

  test('rejects above maximum with documented message', () => {
    expect(() => parseTtl('31d')).toThrow('TTL cannot exceed 2592000 seconds (30 days)')
    expect(() => parseTtl('43201m')).toThrow('TTL cannot exceed 2592000 seconds (30 days)')
  })

  test('rejects unsafe overflow amounts', () => {
    expect(() => parseTtl(`${Number.MAX_SAFE_INTEGER}d`)).toThrow()
    expect(() => parseTtl('99999999999999999999d')).toThrow()
    expect(() => parseTtl('0d')).toThrow('TTL must be at least 300 seconds (5 minutes)')
    expect(() => parseTtl('0m')).toThrow('TTL must be at least 300 seconds (5 minutes)')
  })
})

describe('resolveTtlSeconds', () => {
  test('defaults to 7d', () => {
    expect(resolveTtlSeconds()).toBe(604_800)
    expect(resolveTtlSeconds(undefined)).toBe(604_800)
  })

  test('parses provided values', () => {
    expect(resolveTtlSeconds('5m')).toBe(300)
    expect(resolveTtlSeconds('1d')).toBe(86_400)
  })
})

describe('formatTtl', () => {
  test('uses the largest clean unit', () => {
    expect(formatTtl(300)).toBe('5m')
    expect(formatTtl(3600)).toBe('1h')
    expect(formatTtl(604_800)).toBe('7d')
    expect(formatTtl(86_400)).toBe('1d')
  })
})
