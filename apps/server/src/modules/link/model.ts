import { validateCode } from '@cutl/shared'

/** Link entity stored at `cutl:link:<code>` as JSON with absolute expiry. */
export interface Link {
  code: string
  original_url: string
  created_at: number
  expires_at: number
}

export const LINK_KEY_PREFIX = 'cutl:link:'

export function linkKey(code: string): string {
  return `${LINK_KEY_PREFIX}${code}`
}

export class StoredDataError extends Error {
  constructor() {
    super('corrupted link record')
    this.name = 'StoredDataError'
  }
}

/** Serialized form contains exactly the four link fields. */
export function serializeLink(link: Link): string {
  return JSON.stringify({
    code: link.code,
    original_url: link.original_url,
    created_at: link.created_at,
    expires_at: link.expires_at,
  })
}

/**
 * Validates a deserialized stored record; invalid data is data corruption,
 * not a Redis operational error, so it maps to a distinct error type.
 */
export function deserializeLink(data: string): Link {
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    throw new StoredDataError()
  }
  const record = value as Record<string, unknown> | null
  const code = record?.code
  const originalUrl = record?.original_url
  const createdAt = record?.created_at
  const expiresAt = record?.expires_at
  if (
    typeof code !== 'string' ||
    typeof originalUrl !== 'string' ||
    !Number.isSafeInteger(createdAt) ||
    !Number.isSafeInteger(expiresAt) ||
    (createdAt as number) < 0 ||
    (expiresAt as number) <= (createdAt as number)
  ) {
    throw new StoredDataError()
  }
  try {
    validateCode(code)
    const url = new URL(originalUrl)
    if (!['http:', 'https:'].includes(url.protocol) || /[\r\n]/.test(originalUrl)) {
      throw new StoredDataError()
    }
  } catch {
    throw new StoredDataError()
  }
  return {
    code,
    original_url: originalUrl,
    created_at: createdAt as number,
    expires_at: expiresAt as number,
  }
}

/** Defensive expiry check: the Redis clock is authoritative for deletion. */
export function isExpired(link: Link, nowSeconds: number): boolean {
  return nowSeconds >= link.expires_at
}
