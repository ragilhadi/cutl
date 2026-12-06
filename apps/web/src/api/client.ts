import {
  ClientError,
  createShortLink,
  type ShortenRequest,
  type ShortenResponse,
} from '@cutl/shared'
import { API_SERVER } from '../config'

/**
 * Creates a short link through the shared browser-safe client.
 * The bearer token stays in memory only and is never persisted by this app.
 */
export async function shortenUrl(
  request: ShortenRequest,
  token?: string,
): Promise<ShortenResponse> {
  return createShortLink({ server: API_SERVER, token }, request)
}

export { ClientError as ApiError }
