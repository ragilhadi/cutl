import {
  DEFAULT_TTL_SECONDS,
  MAX_TTL_SECONDS,
  MIN_TTL_SECONDS,
  TTL_MULTIPLIERS,
  TTL_REGEX,
} from './constants'

export class TtlError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TtlError'
  }
}

export function isValidTtlString(value: string): boolean {
  return TTL_REGEX.test(value)
}

/**
 * Parses a TTL string ("5m", "3h", "30d") into seconds.
 *
 * Bounds are fixed compatibility constants: 300..=2592000 seconds.
 * The `s` unit is rejected; error texts are part of the documented contract.
 *
 * # Errors
 * Throws `TtlError` for invalid format, empty values, non-safe-integer
 * amounts, or values outside the inclusive bounds.
 */
export function parseTtl(value: string): number {
  if (!isValidTtlString(value)) {
    throw new TtlError('Invalid TTL format')
  }
  const unit = value.charAt(value.length - 1) as 'm' | 'h' | 'd'
  const amountRaw = value.slice(0, -1)
  const amount = Number(amountRaw)
  if (!Number.isSafeInteger(amount)) {
    throw new TtlError(`Invalid TTL number: ${amountRaw}`)
  }
  const seconds = amount * TTL_MULTIPLIERS[unit]
  if (!Number.isSafeInteger(seconds)) {
    throw new TtlError(`Invalid TTL number: ${amountRaw}`)
  }
  if (seconds < MIN_TTL_SECONDS) {
    throw new TtlError('TTL must be at least 300 seconds (5 minutes)')
  }
  if (seconds > MAX_TTL_SECONDS) {
    throw new TtlError('TTL cannot exceed 2592000 seconds (30 days)')
  }
  return seconds
}

/** Formats seconds back into the canonical TTL string, using the largest unit. */
export function formatTtl(seconds: number): string {
  if (seconds % TTL_MULTIPLIERS.d === 0) {
    return `${seconds / TTL_MULTIPLIERS.d}d`
  }
  if (seconds % TTL_MULTIPLIERS.h === 0) {
    return `${seconds / TTL_MULTIPLIERS.h}h`
  }
  return `${seconds / TTL_MULTIPLIERS.m}m`
}

/** Resolves the effective TTL seconds for omitted input (default 7d). */
export function resolveTtlSeconds(value?: string): number {
  if (value === undefined) return DEFAULT_TTL_SECONDS
  return parseTtl(value)
}
