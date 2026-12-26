import { RedisOperationError } from '../infrastructure/redis'
import type { SafeAttributes, TelemetryLogger } from '../infrastructure/telemetry'

/** HTTP-facing error carrying a status code and safe client message. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export const badRequest = (message: string) => new ApiError(400, message)
export const unauthorized = (message: string) => new ApiError(401, message)
export const notFound = (message: string) => new ApiError(404, message)
export const conflict = (message: string) => new ApiError(409, message)
export const internal = (message: string) => new ApiError(500, message)
export const unavailable = (message: string) => new ApiError(503, message)

export class RateLimitError extends ApiError {
  constructor(
    readonly retryAfterSeconds: number,
    readonly scope: string,
  ) {
    super(429, 'Too Many Requests')
    this.name = 'RateLimitError'
  }
}

/** Allowlisted error.type values safe to publish in log attributes. */
type SafeErrorType = 'TimeoutError' | 'ConnectionClosed' | 'UnknownError'

function errorType(message: string): SafeErrorType {
  if (message.includes('timed out')) return 'TimeoutError'
  if (message.includes('closed') || message.includes('connect')) return 'ConnectionClosed'
  return 'UnknownError'
}

/**
 * Centralized error mapping: every thrown error becomes the
 * {"error": "<message>"} JSON shape or a safe fallback. Never leaks stack
 * traces, tokens, or input URLs. Attach via `.onError` on the root Elysia
 * instance so it covers every route, including unmatched paths.
 */
export function errorHandler(logger: TelemetryLogger) {
  const logFailure = (
    event: 'request.failed' | 'redis.operation_failed',
    status: number,
    attrs?: SafeAttributes,
  ): void => {
    logger.error(event, 'Request failed', {
      'http.response.status_code': status,
      ...attrs,
    })
  }

  return function onError(ctx: {
    error: unknown
    code: string | number
    set: { status?: number | string; headers: Record<string, unknown> }
  }) {
    const { error, set, code } = ctx
    set.headers['cache-control'] = 'no-store'
    if (error instanceof RateLimitError) {
      logger.warn('rate_limit.exceeded', 'Rate limit exceeded', {})
      set.headers['retry-after'] = String(error.retryAfterSeconds)
      set.status = 429
      return { error: error.message }
    }
    if (error instanceof RedisOperationError) {
      logFailure('redis.operation_failed', 503, {
        operation: error.operation,
        'error.type': errorType(error.message),
        'db.system.name': 'redis',
      })
      set.status = 503
      return { error: 'Service unavailable' }
    }
    if (error instanceof ApiError) {
      if (error.status >= 500) {
        logFailure('request.failed', error.status)
      }
      set.status = error.status
      return { error: error.message }
    }
    if (code === 'NOT_FOUND') {
      set.headers['cache-control'] = 'no-store'
      set.status = 404
      return { error: 'Short link not found' }
    }
    if (code === 'VALIDATION' || code === 'PARSE') {
      set.status = 400
      return { error: 'Invalid request' }
    }
    logFailure('request.failed', 500, { 'error.type': 'UnknownError' })
    set.status = 500
    return { error: 'Internal server error' }
  }
}
