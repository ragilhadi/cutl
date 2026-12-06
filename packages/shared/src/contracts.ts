/** Wire contracts shared across server, CLI, web and extension. */

export interface ShortenRequest {
  url: string
  code?: string
  ttl?: string
}

/** Successful create response field names. */
export interface ShortenResponse {
  code: string
  short_url: string
  expires_at: number
}

/** Legend error envelope: {"error": "<message>"} */
export interface ApiErrorResponse {
  error: string
}

export interface Link {
  code: string
  original_url: string
  created_at: number
  expires_at: number
}

/** Semantic client error kinds shared by all clients. */
export type ClientErrorKind =
  | 'validation'
  | 'unauthorized'
  | 'conflict'
  | 'rate_limit'
  | 'not_found'
  | 'unavailable'
  | 'server'
  | 'timeout'
  | 'network'
  | 'malformed_response'

export class ClientError extends Error {
  readonly kind: ClientErrorKind
  readonly status?: number
  /** Suggested retry delay in seconds (429 responses). */
  readonly retryAfter?: number

  constructor(
    kind: ClientErrorKind,
    message: string,
    options: { status?: number; retryAfter?: number } = {},
  ) {
    super(message)
    this.name = 'ClientError'
    this.kind = kind
    this.status = options.status
    this.retryAfter = options.retryAfter
  }
}

export function statusToErrorKind(status: number): ClientErrorKind {
  if (status === 400) return 'validation'
  if (status === 401) return 'unauthorized'
  if (status === 404) return 'not_found'
  if (status === 409) return 'conflict'
  if (status === 429) return 'rate_limit'
  if (status === 503) return 'unavailable'
  return 'server'
}
