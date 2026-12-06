import {
  type ApiErrorResponse,
  ClientError,
  type ShortenRequest,
  type ShortenResponse,
  statusToErrorKind,
} from './contracts'
import { validateServerUrl } from './validation'

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface HttpClientConfig {
  /** Validated server origin, e.g. "https://cutl.my.id". */
  server: string
  /** Optional bearer token; never sent across redirects. */
  token?: string
  /** Request timeout in milliseconds. Default 30000. */
  timeoutMs?: number
  /** Test seam. Defaults to global fetch. */
  fetchImpl?: FetchLike
}

const DEFAULT_TIMEOUT_MS = 30_000

function endpoint(config: HttpClientConfig, path: string): string {
  const origin = validateServerUrl(config.server)
  const url = new URL(path, origin)
  if (url.origin !== origin) {
    throw new ClientError('validation', `Server URL must be an origin: ${origin}`)
  }
  return url.toString()
}

async function requestWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: FetchLike,
): Promise<Response> {
  const controller = new AbortController()
  let rejectOperation: ((error: ClientError) => void) | undefined
  const operationDeadline = new Promise<never>((_, reject) => {
    rejectOperation = reject
  })
  const timer = setTimeout(() => {
    controller.abort()
    rejectOperation?.(new ClientError('timeout', 'Request timed out'))
  }, timeoutMs)
  try {
    return await Promise.race([
      fetchImpl(url, {
        ...init,
        redirect: 'error' as const,
        credentials: 'omit' as const,
        signal: controller.signal,
      }),
      operationDeadline,
    ])
  } catch (error) {
    if (error instanceof ClientError) throw error
    throw new ClientError(
      'network',
      `Network error: ${error instanceof Error ? error.name : 'unknown'}`,
    )
  } finally {
    clearTimeout(timer)
  }
}

function readRetryAfter(response: Response): number | undefined {
  const header = response.headers.get('retry-after')
  if (header === null) return undefined
  const seconds = Number(header)
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined
}

async function toApiError(response: Response): Promise<ClientError> {
  const kind = statusToErrorKind(response.status)
  const retryAfter = readRetryAfter(response)
  let message = `Request failed with status ${response.status}`
  if (kind === 'rate_limit' && retryAfter !== undefined) {
    message = `Rate limited, retry in ${retryAfter} seconds`
  }
  try {
    const body = (await response.json()) as Partial<ApiErrorResponse>
    if (typeof body.error === 'string' && body.error.length > 0) {
      message = body.error
    }
  } catch {
    // Keep the fallback message for non-JSON or malformed bodies.
  }
  return new ClientError(kind, message, { status: response.status, retryAfter })
}

function validateShortenResponse(body: unknown): ShortenResponse {
  if (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as ShortenResponse).code === 'string' &&
    typeof (body as ShortenResponse).short_url === 'string' &&
    Number.isSafeInteger((body as ShortenResponse).expires_at)
  ) {
    return body as ShortenResponse
  }
  throw new ClientError('malformed_response', 'Malformed response from server')
}

/**
 * Creates a short link via POST /shorten.
 * Never retried automatically: an ambiguous network failure could duplicate links.
 */
export async function createShortLink(
  config: HttpClientConfig,
  request: ShortenRequest,
): Promise<ShortenResponse> {
  const fetchImpl = config.fetchImpl ?? fetch
  const response = await requestWithTimeout(
    endpoint(config, '/shorten'),
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(config.token ? { authorization: `Bearer ${config.token}` } : {}),
      },
      body: JSON.stringify(request),
    },
    config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    fetchImpl,
  )
  if (!response.ok) {
    throw await toApiError(response)
  }
  const body: unknown = await response.json().catch(() => {
    throw new ClientError('malformed_response', 'Malformed response from server')
  })
  return validateShortenResponse(body)
}

/** GET /health: verifies the process serves requests. */
export async function checkHealth(
  config: Pick<HttpClientConfig, 'server' | 'timeoutMs' | 'fetchImpl'>,
): Promise<boolean> {
  const fetchImpl = config.fetchImpl ?? fetch
  try {
    const response = await requestWithTimeout(
      endpoint(config, '/health'),
      { method: 'GET' },
      config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      fetchImpl,
    )
    return response.ok
  } catch {
    return false
  }
}
