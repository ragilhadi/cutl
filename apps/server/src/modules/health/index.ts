import { Elysia } from 'elysia'
import { RedisOperationError, type RedisStore } from '../../infrastructure/redis'
import type { TelemetryLogger } from '../../infrastructure/telemetry'

/**
 * Liveness always answers 200 while the process serves requests.
 * Readiness requires Redis to respond within the operation deadline.
 */
export function healthModule(store: RedisStore | null, logger: TelemetryLogger) {
  const app = new Elysia({ name: 'cutl-health' }).get('/health', () => ({ status: 'ok' }))
  if (store === null) return app
  return app.get('/ready', async ({ set }) => {
    try {
      await store.ping()
      return { status: 'ready' }
    } catch (error) {
      const operation = error instanceof RedisOperationError ? error.operation : 'PING'
      logger.error('redis.operation_failed', 'Readiness check failed', {
        operation,
        'error.type': 'TimeoutError',
        'db.system.name': 'redis',
      })
      set.status = 503
      return { error: 'Service unavailable' }
    }
  })
}
