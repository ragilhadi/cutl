import { openapi } from '@elysiajs/openapi'
import { Elysia, t } from 'elysia'
import type { AppConfig } from './config'
import type { RedisStore } from './infrastructure/redis'
import type { TelemetryLogger } from './infrastructure/telemetry'
import { healthModule } from './modules/health'
import { type LinkRepository, RedisLinkRepository } from './modules/link/repository'
import { LinkService } from './modules/link/service'
import { corsPlugin } from './plugins/cors'
import { ApiError, errorHandler } from './plugins/error'
import { createCreationGuard } from './plugins/rate-limit'
import { creationLoggingPlugin } from './plugins/request-logger'
import { loadStaticAssets, serveStatic, WEB_PUBLIC_FILES } from './plugins/static-assets'

export interface AppDependencies {
  store: RedisStore
  config: AppConfig
  logger: TelemetryLogger
  /** Test seam: replaces the Redis-backed repository. */
  repository?: LinkRepository
  /** Test seam: fixed clock for deterministic expiry tests. */
  now?: () => number
}

const createBodySchema = t.Object({
  url: t.String(),
  code: t.Optional(t.String()),
  ttl: t.Optional(t.String()),
})

const createResponseSchema = t.Object({
  code: t.String(),
  short_url: t.String(),
  expires_at: t.Number(),
})

const errorResponseSchema = t.Object({ error: t.String() })

function toGuardConfig(config: AppConfig, mode: 'auth' | 'public') {
  return {
    mode,
    enabled: config.rateLimitEnabled,
    max: config.rateLimitMax,
    authMax: config.rateLimitAuthMax,
    windowSeconds: config.rateLimitWindowSeconds,
    hmacSecret: config.rateLimitHmacSecret,
    trustedProxyCidrs: config.trustedProxyCidrs,
    authToken: config.authToken,
    bodyLimitBytes: config.bodyLimitBytes,
  }
}

/**
 * Testable app factory: builds the full route graph against injected
 * dependencies without binding a listener.
 */
export function createApp(deps: AppDependencies) {
  const { store, config, logger } = deps
  const repository = deps.repository ?? new RedisLinkRepository(store)
  const linkService = new LinkService(
    repository,
    {
      baseUrl: config.baseUrl,
      codeLength: config.codeLength,
      defaultTtlSeconds: config.defaultTtlSeconds,
    },
    logger,
    deps.now,
  )
  const authGuard = createCreationGuard(toGuardConfig(config, 'auth'), store, logger)
  const publicGuard = createCreationGuard(toGuardConfig(config, 'public'), store, logger)
  const assets = config.webDist ? loadStaticAssets(config.webDist) : null

  const webAssetsPlugin = assets
    ? new Elysia({ name: 'cutl-web' })
        .get('/', () => serveStatic(assets, '/'))
        .head('/', () => serveStatic(assets, '/', true))
        .get('/assets/*', ({ params }) =>
          serveStatic(
            assets,
            `/assets/${((params as Record<string, string | undefined>)['*'] ?? '').replace(/^\/+/, '')}`,
          ),
        )
    : new Elysia({ name: 'cutl-web-disabled' })

  if (assets) {
    for (const path of WEB_PUBLIC_FILES) {
      webAssetsPlugin.get(path, () => serveStatic(assets, path))
      webAssetsPlugin.head(path, () => serveStatic(assets, path, true))
    }
  }

  const openapiPlugin = config.openapiEnabled
    ? openapi({
        path: '/openapi',
        documentation: { info: { title: 'cutl', version: config.appVersion } },
      })
    : new Elysia({ name: 'cutl-openapi-disabled' })

  const createOptions = {
    body: createBodySchema,
    response: { 200: createResponseSchema, 400: errorResponseSchema, 429: errorResponseSchema },
  } as const

  return new Elysia({ name: 'cutl' })
    .onError(errorHandler(logger))
    .onRequest(async ({ request }) => {
      if (request.method !== 'POST') return
      const path = new URL(request.url).pathname.replace(/\/$/, '')
      if (path !== '/shorten' && path !== '/api/shorten') return
      if (Number(request.headers.get('content-length')) > config.bodyLimitBytes) {
        throw new ApiError(413, 'Request body too large')
      }
      if (request.headers.has('content-length') || !request.body) return
      // Chunked requests have no Content-Length. Check a bounded copy before parsing.
      const reader = request.clone().body?.getReader()
      if (!reader) return
      let bytes = 0
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          bytes += value.byteLength
          if (bytes > config.bodyLimitBytes) {
            void reader.cancel().catch(() => {})
            throw new ApiError(413, 'Request body too large')
          }
        }
      } finally {
        reader.releaseLock()
      }
    })
    .use(corsPlugin(config.corsOrigins))
    .use(healthModule(store, logger))
    .use(openapiPlugin)
    .use(webAssetsPlugin)
    .use(creationLoggingPlugin(logger))
    .post(
      '/shorten',
      async (ctx) => {
        await authGuard(ctx)
        const result = await linkService.create(ctx.body)
        ctx.set.headers['cache-control'] = 'no-store'
        return result
      },
      createOptions,
    )
    .post(
      '/api/shorten',
      async (ctx) => {
        await publicGuard(ctx)
        const result = await linkService.create(ctx.body)
        ctx.set.headers['cache-control'] = 'no-store'
        return result
      },
      createOptions,
    )
    .get('/:code', async (ctx) => {
      ctx.set.headers['cache-control'] = 'no-store'
      const found = await linkService.findByCode(ctx.params.code)
      if (!found) {
        ctx.set.status = 404
        return { error: 'Short link not found' }
      }
      ctx.set.status = 302
      ctx.set.headers.location = found.url
      return
    })
    .head('/:code', async (ctx) => {
      const found = await linkService.findByCode(ctx.params.code)
      return new Response(null, {
        status: found ? 302 : 404,
        headers: {
          'cache-control': 'no-store',
          ...(found ? { location: found.url } : {}),
        },
      })
    })
}
