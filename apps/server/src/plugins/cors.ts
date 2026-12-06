import { Elysia } from 'elysia'

const MAX_AGE_SECONDS = 600

/**
 * Configurable CORS: explicit allowlist only, no credentialed wildcard.
 * Extension pages and direct fetches don't need CORS; this supports a
 * separately hosted web origin.
 */
export function corsPlugin(allowedOrigins: string[]) {
  return new Elysia({ name: 'cutl-cors' }).onRequest(function corsHandler(ctx) {
    const origin = ctx.request.headers.get('origin')
    if (origin === null || !allowedOrigins.includes(origin)) return

    ctx.set.headers['access-control-allow-origin'] = origin
    ctx.set.headers.vary = 'Origin'
    if (ctx.request.method === 'OPTIONS') {
      ctx.set.headers['access-control-allow-methods'] = 'GET, HEAD, POST, OPTIONS'
      ctx.set.headers['access-control-allow-headers'] = 'authorization, content-type'
      ctx.set.headers['access-control-max-age'] = String(MAX_AGE_SECONDS)
      ctx.set.headers['cache-control'] = 'no-store'
      ctx.set.status = 204
      return new Response(null, { status: 204 })
    }
  })
}
