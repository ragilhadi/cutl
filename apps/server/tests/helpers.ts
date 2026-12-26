import type { AppConfig } from '../src/config'
import { createFakeTelemetry } from '../src/infrastructure/telemetry'
import type { LinkRepository } from '../src/modules/link/repository'
import { LinkService, type LinkServiceConfig } from '../src/modules/link/service'

export function makeServiceConfig(baseUrl = 'https://cutl.my.id'): LinkServiceConfig {
  return { baseUrl, codeLength: 8 }
}

export function makeService(
  repository: LinkRepository,
  logger = createFakeTelemetry(),
  now: () => number = () => 1000,
  generateCode?: (length: number) => string,
): LinkService {
  return new LinkService(repository, makeServiceConfig(), logger, now, generateCode)
}

export function createShortLinkRequest(input: { url: string; code?: string; ttl?: string }) {
  return input
}

/** Config instance for createApp tests, bypassing env parsing. */
export function makeTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    host: '127.0.0.1',
    port: 3999,
    baseUrl: 'https://cutl.my.id',
    nodeEnv: 'test',
    appVersion: '2.0.0',
    redisUrl: 'redis://127.0.0.1:16379',
    redisConnectTimeoutMs: 2000,
    redisOperationTimeoutMs: 300,
    authToken: undefined,
    codeLength: 8,
    defaultTtlSeconds: 604800,
    rateLimitEnabled: false,
    rateLimitMax: 30,
    rateLimitAuthMax: 120,
    rateLimitWindowSeconds: 60,
    rateLimitHmacSecret: crypto.randomUUID(),
    trustedProxyCidrs: [],
    corsOrigins: ['https://web.cutl.my.id'],
    openapiEnabled: false,
    logLevel: 'debug',
    bodyLimitBytes: 16384,
    otel: {
      enabled: false,
      serviceName: 'cutl',
      otlpEndpoint: 'http://127.0.0.1:4318/v1/logs',
      otlpProtocol: 'http/protobuf',
      otlpTimeoutMs: 1000,
      logQueueSize: 64,
      logBatchSize: 16,
      logBatchDelayMs: 500,
    },
    ...overrides,
  }
}
