import {
  type ClientError,
  createShortLink,
  type ShortenRequest,
  type ShortenResponse,
  validateServerUrl,
} from '@cutl/shared'
import { isLoopbackOrigin } from './permissions'

export class ExtensionClientError extends Error {
  constructor(
    readonly kind: 'invalid-origin' | 'no-host-permission' | ClientError['kind'],
    message: string,
  ) {
    super(message)
    this.name = 'ExtensionClientError'
  }
}

/**
 * Sends the shortening request to exactly the configured origin.
 *
 * The shared client already uses credentials:omit and redirect:error, so a
 * bearer token can never follow a redirect to another host. The exact origin
 * is enforced here because Chrome match patterns are host-wide, not per-path.
 */
export async function shorten(
  serverOrigin: string,
  request: ShortenRequest,
  token: string | undefined,
): Promise<ShortenResponse> {
  let origin: string
  try {
    origin = validateServerUrl(serverOrigin)
  } catch {
    throw new ExtensionClientError(
      'invalid-origin',
      'Configured server origin is invalid. Open Settings and fix it.',
    )
  }
  return createShortLink({ server: origin, token }, request)
}

/** Test connection: GET /health needs no token and proves host reachability. */
export async function testConnection(
  serverOrigin: string,
): Promise<{ ok: boolean; message: string }> {
  let origin: string
  try {
    origin = validateServerUrl(serverOrigin)
  } catch {
    return { ok: false, message: 'Invalid server origin' }
  }
  try {
    const ok = await fetch(`${origin}/health`, {
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    }).then((r) => r.ok)
    return ok
      ? { ok: true, message: 'Connection successful' }
      : { ok: false, message: 'Server responded with an error' }
  } catch {
    const hint = isLoopbackOrigin(origin)
      ? 'Server unreachable.'
      : 'Server unreachable, or host permission missing. Save the configuration to request access.'
    return { ok: false, message: hint }
  }
}
