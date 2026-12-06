import { createApp } from './app'
import { loadConfig } from './config'
import { RedisStore } from './infrastructure/redis'
import { createTelemetry } from './infrastructure/telemetry'

const config = loadConfig()
const logger = createTelemetry({
  enabled: config.otel.enabled,
  serviceName: config.otel.serviceName,
  appVersion: config.appVersion,
  nodeEnv: config.nodeEnv,
  logLevel: config.logLevel,
  otlpEndpoint: config.otel.otlpEndpoint,
  logQueueSize: config.otel.logQueueSize,
  logBatchSize: config.otel.logBatchSize,
  logBatchDelayMs: config.otel.logBatchDelayMs,
  otlpTimeoutMs: config.otel.otlpTimeoutMs,
})

const store = new RedisStore({
  url: config.redisUrl,
  connectTimeoutMs: config.redisConnectTimeoutMs,
  operationTimeoutMs: config.redisOperationTimeoutMs,
  onConnect: (reconnect) => {
    logger.info(reconnect ? 'redis.reconnected' : 'redis.connected', 'Redis connected', {
      'db.system.name': 'redis',
    })
  },
  onDisconnect: () => {
    logger.warn('redis.disconnected', 'Redis disconnected', {
      'error.type': 'ConnectionClosed',
    })
  },
})

async function main(): Promise<void> {
  await store.connect()
  logger.info('redis.connected', 'Redis store connected', {})

  const app = createApp({ store, config, logger })

  const server = app.listen({
    hostname: config.host,
    port: config.port,
  })

  logger.info('server.started', 'cutl server started', {
    version: config.appVersion,
    environment: config.nodeEnv,
  })

  let stopping = false
  const shutdown = (signal: string): void => {
    if (stopping) return
    stopping = true
    logger.info('server.stopping', `Received ${signal}, shutting down`, {
      version: config.appVersion,
      environment: config.nodeEnv,
    })
    // Stop accepting new requests, drain in-flight within the deadline.
    server.stop(true)
    const deadline = setTimeout(() => {
      logger.error('server.stopping', 'Graceful shutdown deadline exceeded, forcing exit', {})
      process.exit(1)
    }, 10_000)
    void (async () => {
      try {
        clearTimeout(deadline)
        await logger.shutdown()
        store.close()
        logger.info('server.stopping', 'Shutdown complete', {})
        process.exit(0)
      } catch (error) {
        logger.error('server.stopping', 'Shutdown error', {
          'error.type': error instanceof Error ? error.name : 'UnknownError',
        })
        process.exit(1)
      }
    })()
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'ERROR',
      message: 'Fatal startup error',
      attributes: {
        'error.type': error instanceof Error ? error.name : 'UnknownError',
      },
    }),
  )
  process.exit(1)
})
