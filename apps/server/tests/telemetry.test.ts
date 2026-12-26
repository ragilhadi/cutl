import { describe, expect, test } from 'bun:test'
import { createFakeTelemetry, createTelemetry } from '../src/infrastructure/telemetry'

function captureConsole(): { lines: string[]; restore: () => void } {
  const lines: string[] = []
  const original = console.log
  console.log = (...args: unknown[]) => {
    lines.push(String(args[0]))
  }
  return {
    lines,
    restore: () => {
      console.log = original
    },
  }
}

describe('telemetry: stdout structured logs', () => {
  test('emits JSON envelopes with event.name and safe attributes', () => {
    const capture = captureConsole()
    const logger = createTelemetry({
      enabled: false,
      serviceName: 'cutl',
      appVersion: '2.0.0',
      nodeEnv: 'test',
      logLevel: 'debug',
      logQueueSize: 64,
      logBatchSize: 16,
      logBatchDelayMs: 100,
      otlpTimeoutMs: 1000,
    })
    logger.info('link.created', 'Short link created', {
      'link.ttl_seconds': 604_800,
      'link.custom_code': true,
    })
    logger.shutdown()
    capture.restore()
    expect(capture.lines.length).toBe(1)
    const envelope = JSON.parse(capture.lines[0] as string) as {
      timestamp: string
      level: string
      message: string
      attributes: Record<string, string | number | boolean>
    }
    expect(envelope.level).toBe('INFO')
    expect(envelope.message).toBe('Short link created')
    expect(envelope.attributes['event.name']).toBe('link.created')
    expect(envelope.attributes['link.ttl_seconds']).toBe(604_800)
    expect(envelope.attributes['link.custom_code']).toBe(true)
    expect(new Date(envelope.timestamp).toISOString()).toBe(envelope.timestamp)
  })

  test('applies severity threshold to stdout', () => {
    const capture = captureConsole()
    const logger = createTelemetry({
      enabled: false,
      serviceName: 'cutl',
      appVersion: '2.0.0',
      nodeEnv: 'test',
      logLevel: 'warn',
      logQueueSize: 64,
      logBatchSize: 16,
      logBatchDelayMs: 100,
      otlpTimeoutMs: 1000,
    })
    logger.debug('creation.request_completed', 'quiet', {})
    logger.info('link.created', 'quiet', {})
    logger.warn('request.invalid', 'loud', {})
    logger.error('request.failed', 'louder', {})
    logger.shutdown()
    capture.restore()
    expect(capture.lines.length).toBe(2)
  })

  test('throttles repeated events within the interval', () => {
    const capture = captureConsole()
    const logger = createTelemetry({
      enabled: false,
      serviceName: 'cutl',
      appVersion: '2.0.0',
      nodeEnv: 'test',
      logLevel: 'debug',
      logQueueSize: 64,
      logBatchSize: 16,
      logBatchDelayMs: 100,
      otlpTimeoutMs: 1000,
    })
    for (let i = 0; i < 5; i++) {
      logger.error('redis.operation_failed', 'storm', { operation: 'GET' })
    }
    logger.shutdown()
    capture.restore()
    expect(capture.lines.length).toBe(1)
  })

  test('fake telemetry captures records for service tests', () => {
    const logger = createFakeTelemetry()
    logger.warn('link.conflict', 'Conflict', {})
    expect(logger.records.length).toBe(1)
    expect(logger.records[0]?.event).toBe('link.conflict')
  })
})

describe('telemetry: OTLP http/protobuf smoke', () => {
  test('exports protobuf records to a local OTLP receiver and fails open', async () => {
    const received: { contentType: string | null; bodyLength: number }[] = []
    const server = Bun.serve({
      port: 0,
      async fetch(request: Request) {
        const contentType = request.headers.get('content-type')
        const body = await request.text()
        received.push({ contentType, bodyLength: body.length })
        return new Response(null, { status: 200 })
      },
    })

    const logger = createTelemetry({
      enabled: true,
      serviceName: 'cutl',
      appVersion: '2.0.0',
      nodeEnv: 'test',
      logLevel: 'info',
      otlpEndpoint: `http://127.0.0.1:${server.port}/v1/logs`,
      logQueueSize: 64,
      logBatchSize: 4,
      logBatchDelayMs: 200,
      otlpTimeoutMs: 2000,
    })
    logger.info('server.started', 'cutl server started', { version: '2.0.0', environment: 'test' })
    await logger.shutdown() // bounded flush must deliver the record
    await Bun.sleep(200)
    server.stop(true)

    expect(received.length).toBeGreaterThanOrEqual(1)
    expect(received[0]?.bodyLength ?? 0).toBeGreaterThan(0)
    expect(received[0]?.contentType ?? '').toContain('application/x-protobuf')
  })

  test('disabled telemetry requires no endpoint and never exports', () => {
    const logger = createTelemetry({
      enabled: false,
      serviceName: 'cutl',
      appVersion: '2.0.0',
      nodeEnv: 'test',
      logLevel: 'info',
      otlpEndpoint: undefined,
      logQueueSize: 64,
      logBatchSize: 16,
      logBatchDelayMs: 100,
      otlpTimeoutMs: 1000,
    })
    expect(() => logger.info('link.created', 'created', {})).not.toThrow()
    logger.shutdown()
  })
})
