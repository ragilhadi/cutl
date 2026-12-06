/**
 * Compatibility constants shared by server, CLI, web UI and extension.
 * Min/max TTL and the code alphabet are fixed compatibility values.
 */
export const MIN_TTL_SECONDS = 300
export const MAX_TTL_SECONDS = 2_592_000
export const DEFAULT_TTL = '7d'
export const DEFAULT_TTL_SECONDS = 604_800

export const TTL_REGEX = /^\d+[mhd]$/
export const TTL_MULTIPLIERS: Record<'m' | 'h' | 'd', number> = {
  m: 60,
  h: 3600,
  d: 86400,
}

export const CODE_REGEX = /^[a-zA-Z0-9_-]{1,32}$/
export const MAX_CODE_LENGTH = 32
/** Cryptographically unbiased Base62 alphabet used for generated codes. */
export const BASE62_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
export const DEFAULT_CODE_LENGTH = 8

export const MAX_URL_LENGTH = 4096

/** Route names reserved by the server and unavailable as custom codes. */
export const RESERVED_CODES: readonly string[] = [
  'shorten',
  'health',
  'ready',
  'openapi',
  'analytics',
  'assets',
]

export const DEFAULT_SERVER = 'https://cutl.my.id'

export const DEFAULT_RATE_LIMIT_MAX = 30
export const DEFAULT_RATE_LIMIT_AUTH_MAX = 120
export const DEFAULT_RATE_LIMIT_WINDOW_SECONDS = 60
export const MAX_GENERATION_ATTEMPTS = 10
