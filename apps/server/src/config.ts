import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseTtl, ValidationError, validateServerUrl } from '@cutl/shared'
import type { LogLevel } from './infrastructure/telemetry/logger'

export type NodeEnv = 'development' | 'production' | 'test'

const LOG_LEVELS: LogLevel[] = ['debug', 'info', 'warn', 'error']

export interface AppConfig {
  host: string
  port: number
  baseUrl: string
  nodeEnv: NodeEnv
  appVersion: string
  redisUrl: string
  redisConnectTimeoutMs: number
  redisOperationTimeoutMs: number
  authToken?: string
  codeLength: number
  defaultTtlSeconds: number
  rateLimitEnabled: boolean
  rateLimitMax: number
  rateLimitAuthMax: number
  rateLimitWindowSeconds: number
  rateLimitHmacSecret: string
  trustedProxyCidrs: string[]
  corsOrigins: string[]
  openapiEnabled: boolean
  logLevel: LogLevel
  bodyLimitBytes: number
  webDist?: string
  otel: {
    enabled: boolean
    serviceName: string
    otlpEndpoint?: string
    otlpProtocol: 'http/protobuf'
    otlpTimeoutMs: number
    logQueueSize: number
    logBatchSize: number
    logBatchDelayMs: number
  }
}

function readBool(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value === '') return defaultValue
  const normalized = value.toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false
  throw new Error(`Invalid boolean value: ${value}`)
}

function readInt(value: string | undefined, defaultValue: number, name: string): number {
  if (value === undefined || value === '') return defaultValue
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid integer for ${name}: ${value}`)
  }
  return parsed
}

function readList(value: string | undefined): string[] {
  if (value === undefined || value === '') return []
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

/** Reads APP_VERSION or falls back to the repository `version/version` convention. */
function readVersion(env: Record<string, string | undefined>): string {
  if (env.APP_VERSION) return env.APP_VERSION
  const candidates = [
    join(process.cwd(), 'version/version'),
    join(process.cwd(), '../version/version'),
    join(process.cwd(), '../../version/version'),
  ]
  for (const candidate of candidates) {
    try {
      const raw = readFileSync(candidate, 'utf8').trim().replace(/^v/, '')
      if (raw.length > 0) return raw
    } catch {}
  }
  return '0.0.0-dev'
}

function validateOrigin(name: string, value: string): string {
  try {
    return validateServerUrl(value)
  } catch (error) {
    if (error instanceof ValidationError) {
      throw new Error(`Invalid ${name}: ${error.message}`)
    }
    throw error
  }
}

/** Resolves HOST/PORT from BIND_ADDRESS (host:port shorthand); fails on conflicting values. */
function resolveBind(env: Record<string, string | undefined>): { host: string; port: number } {
  const host = env.HOST || '0.0.0.0'
  const port = readInt(env.PORT, 3000, 'PORT')
  const bindAddress = env.BIND_ADDRESS
  if (!bindAddress) {
    if (port > 65535) throw new Error('PORT must be between 1 and 65535')
    return { host, port }
  }
  const match = /^(.+):(\d+)$/.exec(bindAddress)
  if (!match) throw new Error(`Invalid BIND_ADDRESS: ${bindAddress}`)
  const [, bindHost, bindPortRaw] = match
  const bindPort = Number(bindPortRaw)
  if (bindPort < 1 || bindPort > 65535) throw new Error('PORT must be between 1 and 65535')
  const conflicting =
    (env.HOST && env.HOST !== bindHost) || (env.PORT && Number.parseInt(env.PORT, 10) !== bindPort)
  if (conflicting) {
    throw new Error('BIND_ADDRESS conflicts with HOST/PORT; configure only one')
  }
  return { host: bindHost ?? host, port: bindPort }
}

/**
 * Loads and validates the complete configuration contract.
 *
 * # Errors
 * Throws with a descriptive message when any value is invalid or required
 * values (e.g. a rate-limit secret in production) are missing.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const { host, port } = resolveBind(env)
  const nodeEnv: NodeEnv =
    env.NODE_ENV === 'production' ? 'production' : env.NODE_ENV === 'test' ? 'test' : 'development'

  const baseUrl = validateOrigin('BASE_URL', env.BASE_URL || 'https://cutl.my.id')

  const logLevelValue = env.LOG_LEVEL || 'info'
  if (!LOG_LEVELS.includes(logLevelValue as LogLevel)) {
    throw new Error(`Invalid LOG_LEVEL: ${logLevelValue}`)
  }

  const defaultTtlSeconds = parseTtl(env.DEFAULT_TTL || '7d')
  if (env.DEFAULT_TTL && (defaultTtlSeconds < 300 || defaultTtlSeconds > 2592000)) {
    throw new Error('DEFAULT_TTL must be between 5m and 30d')
  }

  const codeLength = readInt(env.CODE_LENGTH, 8, 'CODE_LENGTH')
  if (codeLength < 1 || codeLength > 32) {
    throw new Error('CODE_LENGTH must be between 1 and 32')
  }

  const rateLimitEnabled = readBool(env.RATE_LIMIT_ENABLED, true)
  let rateLimitHmacSecret = env.RATE_LIMIT_HMAC_SECRET ?? ''
  if (rateLimitEnabled && rateLimitHmacSecret === '') {
    if (nodeEnv === 'production') {
      throw new Error(
        'RATE_LIMIT_HMAC_SECRET is required in production when RATE_LIMIT_ENABLED=true',
      )
    }
    rateLimitHmacSecret = randomBytes(32).toString('hex')
  }

  const corsOrigins = readList(env.CORS_ORIGINS ?? 'https://web.cutl.my.id').map((origin) =>
    validateOrigin('CORS_ORIGINS entry', origin),
  )

  const otlpProtocolValue = env.OTEL_EXPORTER_OTLP_LOGS_PROTOCOL || 'http/protobuf'
  if (otlpProtocolValue !== 'http/protobuf') {
    throw new Error(
      'Only OTEL_EXPORTER_OTLP_LOGS_PROTOCOL=http/protobuf is supported by this exporter',
    )
  }

  const otelEnabled = readBool(env.OTEL_ENABLED, false)
  const otlpEndpoint = env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT || 'http://alloy:4318/v1/logs'
  if (otelEnabled && otlpEndpoint === '') {
    throw new Error('OTEL_EXPORTER_OTLP_LOGS_ENDPOINT is required when OTEL_ENABLED=true')
  }

  const webDist = env.WEB_DIST
  if (webDist !== undefined && webDist !== '' && !existsSync(webDist)) {
    throw new Error(`WEB_DIST directory does not exist: ${webDist}`)
  }

  return {
    host,
    port,
    baseUrl,
    nodeEnv,
    appVersion: readVersion(env),
    redisUrl: env.REDIS_URL || 'redis://localhost:6379',
    redisConnectTimeoutMs: readInt(env.REDIS_CONNECT_TIMEOUT_MS, 5000, 'REDIS_CONNECT_TIMEOUT_MS'),
    redisOperationTimeoutMs: readInt(
      env.REDIS_OPERATION_TIMEOUT_MS,
      1000,
      'REDIS_OPERATION_TIMEOUT_MS',
    ),
    authToken: env.AUTH_TOKEN && env.AUTH_TOKEN.length > 0 ? env.AUTH_TOKEN : undefined,
    codeLength,
    defaultTtlSeconds,
    rateLimitEnabled,
    rateLimitMax: readInt(env.RATE_LIMIT_MAX, 30, 'RATE_LIMIT_MAX'),
    rateLimitAuthMax: readInt(env.RATE_LIMIT_AUTH_MAX, 120, 'RATE_LIMIT_AUTH_MAX'),
    rateLimitWindowSeconds: readInt(env.RATE_LIMIT_WINDOW_SECONDS, 60, 'RATE_LIMIT_WINDOW_SECONDS'),
    rateLimitHmacSecret,
    trustedProxyCidrs: readList(env.TRUSTED_PROXY_CIDRS),
    corsOrigins,
    openapiEnabled: readBool(env.OPENAPI_ENABLED, false),
    logLevel: logLevelValue as LogLevel,
    bodyLimitBytes: readInt(env.BODY_LIMIT_BYTES, 16384, 'BODY_LIMIT_BYTES'),
    webDist: webDist && webDist.length > 0 ? webDist : undefined,
    otel: {
      enabled: otelEnabled,
      serviceName: env.OTEL_SERVICE_NAME || 'cutl',
      otlpEndpoint,
      otlpProtocol: 'http/protobuf',
      otlpTimeoutMs: readInt(env.OTEL_EXPORTER_OTLP_TIMEOUT, 3000, 'OTEL_EXPORTER_OTLP_TIMEOUT'),
      logQueueSize: readInt(env.OTEL_LOG_QUEUE_SIZE, 2048, 'OTEL_LOG_QUEUE_SIZE'),
      logBatchSize: readInt(env.OTEL_LOG_BATCH_SIZE, 512, 'OTEL_LOG_BATCH_SIZE'),
      logBatchDelayMs: readInt(env.OTEL_LOG_BATCH_DELAY_MS, 5000, 'OTEL_LOG_BATCH_DELAY_MS'),
    },
  }
}
