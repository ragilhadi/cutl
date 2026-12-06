import { SeverityNumber } from '@opentelemetry/api-logs'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'
/** Only values that are safe to publish on logs across all transports. */
export type SafeAttributes = Record<string, string | number | boolean>

export interface TelemetryLogger {
  debug(event: string, message: string, attrs?: SafeAttributes): void
  info(event: string, message: string, attrs?: SafeAttributes): void
  warn(event: string, message: string, attrs?: SafeAttributes): void
  error(event: string, message: string, attrs?: SafeAttributes): void
  /** Flushes buffered records; bounded in time, never fails the caller. */
  shutdown(): Promise<void>
}

const LEVELS: LogLevel[] = ['debug', 'info', 'warn', 'error']
const SEVERITY: Record<LogLevel, SeverityNumber> = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
}
const SEVERITY_TEXT: Record<LogLevel, string> = {
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARN',
  error: 'ERROR',
}

export interface TelemetryConfig {
  enabled: boolean
  serviceName: string
  appVersion: string
  nodeEnv: string
  logLevel: LogLevel
  otlpEndpoint?: string
  logQueueSize: number
  logBatchSize: number
  logBatchDelayMs: number
  otlpTimeoutMs: number
}

/** Min interval between repeated emissions of the same (event, level) pair. */
const THROTTLE_INTERVAL_MS = 1000

/**
 * Explicit logger wrapper: owns a private LoggerProvider (never registered
 * globally to avoid provider conflicts) plus always-on structured stdout.
 * Fails open: telemetry export problems never affect request handling.
 */
export function createTelemetry(config: TelemetryConfig): TelemetryLogger {
  const thresholdIndex = LEVELS.indexOf(config.logLevel)
  let otelLogger: {
    emit(record: {
      eventName?: string
      severityNumber?: SeverityNumber
      severityText?: string
      body?: string
      attributes?: Record<string, string | number | boolean>
    }): void
  } | null = null
  let provider: {
    shutdown(): Promise<void>
    getLogger(name: string): { emit(record: unknown): void }
  } | null = null

  if (config.enabled) {
    try {
      // Imported dynamically so a broken collector path cannot break startup;
      // failures here degrade to stdout-only logging.
      const { LoggerProvider, BatchLogRecordProcessor } = require('@opentelemetry/sdk-logs')
      const { OTLPLogExporter } = require('@opentelemetry/exporter-logs-otlp-proto')
      const { resourceFromAttributes } = require('@opentelemetry/resources')
      const processor = new BatchLogRecordProcessor(
        new OTLPLogExporter({
          url: config.otlpEndpoint,
          timeoutMillis: config.otlpTimeoutMs,
        }),
        {
          maxQueueSize: config.logQueueSize,
          maxExportBatchSize: config.logBatchSize,
          scheduledDelayMillis: config.logBatchDelayMs,
          exportTimeoutMillis: config.otlpTimeoutMs,
        },
      )
      const created = new LoggerProvider({
        resource: resourceFromAttributes({
          'service.name': config.serviceName,
          'service.version': config.appVersion,
          'deployment.environment.name': config.nodeEnv,
        }),
        processors: [processor],
      })
      provider = created
      otelLogger = created.getLogger(config.serviceName)
    } catch (error) {
      // Fail open: emit a throttled local diagnostic, keep stdout logging.
      console.warn(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'WARN',
          message: 'OpenTelemetry logger unavailable, stdout only',
          attributes: { 'error.type': error instanceof Error ? error.name : 'Unknown' },
        }),
      )
    }
  }

  const throttledUntil = new Map<string, number>()

  const write = (level: LogLevel, event: string, message: string, attrs?: SafeAttributes): void => {
    if (LEVELS.indexOf(level) < thresholdIndex) return
    const throttleKey = `${event}:${level}`
    const now = Date.now()
    const blockedUntil = throttledUntil.get(throttleKey) ?? 0
    if (now < blockedUntil) return
    throttledUntil.set(throttleKey, now + THROTTLE_INTERVAL_MS)

    const attributes: Record<string, string | number | boolean> = {
      'event.name': event,
      ...attrs,
    }
    const envelope = {
      timestamp: new Date(now).toISOString(),
      level: SEVERITY_TEXT[level],
      message,
      attributes,
    }
    try {
      console.log(JSON.stringify(envelope))
    } catch {
      // Never let stdout serialization failures propagate.
    }
    if (otelLogger) {
      try {
        otelLogger.emit({
          eventName: event,
          severityNumber: SEVERITY[level],
          severityText: SEVERITY_TEXT[level],
          body: message,
          attributes,
        })
      } catch {
        // Fail open: dropped telemetry must never block request handling.
      }
    }
  }

  return {
    debug: (event, message, attrs) => write('debug', event, message, attrs),
    info: (event, message, attrs) => write('info', event, message, attrs),
    warn: (event, message, attrs) => write('warn', event, message, attrs),
    error: (event, message, attrs) => write('error', event, message, attrs),
    async shutdown(): Promise<void> {
      if (!provider) return
      try {
        await Promise.race([
          provider.shutdown(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('telemetry shutdown timeout')), 5000),
          ),
        ])
      } catch {
        // Bounded shutdown; logs may be lost during outages.
      }
    },
  }
}

/** In-memory fake for service-level tests. */
export interface CapturedLog {
  level: LogLevel
  event: string
  message: string
  attrs?: SafeAttributes
}

export function createFakeTelemetry(): TelemetryLogger & { records: CapturedLog[] } {
  const records: CapturedLog[] = []
  return {
    records,
    debug: (event, message, attrs) => records.push({ level: 'debug', event, message, attrs }),
    info: (event, message, attrs) => records.push({ level: 'info', event, message, attrs }),
    warn: (event, message, attrs) => records.push({ level: 'warn', event, message, attrs }),
    error: (event, message, attrs) => records.push({ level: 'error', event, message, attrs }),
    async shutdown(): Promise<void> {},
  }
}
