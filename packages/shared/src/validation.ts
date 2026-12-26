import { CODE_REGEX, MAX_CODE_LENGTH, MAX_URL_LENGTH, RESERVED_CODES } from './constants'

export class ValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ValidationError'
  }
}

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/

/**
 * Validates a destination URL and returns the original string unchanged.
 *
 * Rules: HTTP(S) only, reject credentials, control characters, malformed
 * hosts, and loopback destinations (substring match on localhost/127.0.0.1).
 * Max length 4096 characters. The validated original string is preserved,
 * never re-normalized.
 *
 * # Errors
 * Throws `ValidationError` with the documented message.
 */
export function validateUrl(raw: string): string {
  if (raw.length === 0 || raw.length > MAX_URL_LENGTH) {
    throw new ValidationError('Invalid URL: URL must start with http:// or https://')
  }
  if (CONTROL_CHARS.test(raw) || raw.includes('\\')) {
    throw new ValidationError('Invalid URL: URL format is invalid')
  }
  const lower = raw.toLowerCase()
  if (!lower.startsWith('http://') && !lower.startsWith('https://')) {
    throw new ValidationError('Invalid URL: URL must start with http:// or https://')
  }
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) {
    throw new ValidationError('Invalid URL: URL cannot point to localhost or 127.0.0.1')
  }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new ValidationError('Invalid URL: URL format is invalid')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('Invalid URL: URL must start with http:// or https://')
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new ValidationError('Invalid URL: URL must not contain credentials')
  }
  if (isLoopbackServerHost(parsed.hostname) || parsed.hostname.startsWith('127.')) {
    throw new ValidationError('Invalid URL: URL cannot point to localhost or 127.0.0.1')
  }
  return raw
}

/**
 * Validates a custom short code: case-sensitive ASCII [a-zA-Z0-9_-]{1,32}.
 * Does not check reserved names; callers decide the reservation policy.
 */
export function isValidCode(code: string): boolean {
  return CODE_REGEX.test(code)
}

export function validateCode(code: string): string {
  if (code.length === 0) {
    throw new ValidationError('Invalid code: Code cannot be empty')
  }
  if (code.length > MAX_CODE_LENGTH) {
    throw new ValidationError('Invalid code: Code cannot exceed 32 characters')
  }
  if (!CODE_REGEX.test(code)) {
    throw new ValidationError(
      'Invalid code: Code can only contain letters, numbers, hyphens, and underscores',
    )
  }
  return code
}

export function isReservedCode(code: string): boolean {
  const lower = code.toLowerCase()
  return RESERVED_CODES.some((reserved) => lower === reserved)
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/** True for loopback literal or *.localhost hostnames (development-only policy). */
export function isLoopbackServerHost(host: string): boolean {
  const lower = host.toLowerCase()
  const bare = lower.startsWith('[')
    ? lower.slice(0, lower.indexOf(']') + 1)
    : lower.includes(':') && lower.indexOf(':') !== lower.lastIndexOf(':')
      ? lower
      : lower.replace(/:\d+$/, '')
  return LOOPBACK_HOSTS.has(bare) || bare.endsWith('.localhost')
}

/**
 * Validates an API server origin used by clients (CLI, extension).
 *
 * Rules: HTTP(S), no credentials, no query, no fragment. Remote HTTP is
 * rejected; HTTP is only allowed for explicit loopback development hosts.
 *
 * # Errors
 * Throws `ValidationError` with a message safe to display (no credentials echoed).
 */
export function validateServerUrl(raw: string): string {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new ValidationError('Invalid server URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('Server URL must use http or https')
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new ValidationError('Server URL must not contain credentials')
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new ValidationError('Server URL must not contain query or fragment')
  }
  if (parsed.protocol === 'http:' && !isLoopbackServerHost(parsed.hostname)) {
    throw new ValidationError(
      'HTTP is only allowed for loopback development servers (localhost, 127.0.0.1, ::1)',
    )
  }
  return parsed.origin
}
