import { Elysia } from 'elysia'
import type { SafeAttributes, TelemetryLogger } from '../infrastructure/telemetry'

const CREATION_ROUTES = new Set(['/shorten', '/api/shorten'])

/**
 * Emits per-request log events for creation routes only:
 * - creation.request_completed (DEBUG) on 2xx
 * - request.invalid (WARN) for other 4xx (401/429 have their own events)
 * 5xx failures are logged by the error plugin to avoid duplicates.
 * Health probes and redirects stay quiet; no URL, code, or IP data is logged.
 */
export function creationLoggingPlugin(logger: TelemetryLogger) {
  const startTimes: WeakMap<Request, number> = new WeakMap()
  return new Elysia({ name: 'cutl-logging' })
    .onRequest(function onRequestTime({ request }): void {
      startTimes.set(request, Date.now())
    })
    .onAfterResponse({ as: 'global' }, function onCreationDone({ request, set }): void {
      let path = ''
      try {
        path = new URL(request.url).pathname
      } catch {
        return
      }
      const base = path.replace(/\/$/, '')
      if (!CREATION_ROUTES.has(base)) return
      if (request.method.toUpperCase() !== 'POST') return

      const status = typeof set.status === 'number' ? set.status : 200
      const started = startTimes.get(request)
      const durationAttrs: SafeAttributes = {}
      if (started !== undefined) {
        durationAttrs.duration_ms = Date.now() - started
      }
      const attrs: SafeAttributes = {
        'http.request.method': 'POST',
        'http.route': base,
        'http.response.status_code': status,
        ...durationAttrs,
      }
      if (status < 400) {
        logger.debug('creation.request_completed', 'Creation request completed', attrs)
        return
      }
      if (status === 401 || status === 429 || status >= 500) return
      logger.warn('request.invalid', 'Invalid request', attrs)
    })
}
