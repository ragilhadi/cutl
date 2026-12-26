import {
  BASE62_ALPHABET,
  DEFAULT_TTL_SECONDS,
  isReservedCode,
  MAX_GENERATION_ATTEMPTS,
  resolveTtlSeconds,
  type ValidationError,
  validateCode,
  validateUrl,
} from '@cutl/shared'
import type { SafeAttributes, TelemetryLogger } from '../../infrastructure/telemetry'
import { badRequest, conflict, unavailable } from '../../plugins/error'
import type { LinkRepository } from './repository'

export interface LinkServiceConfig {
  /** Validated HTTP(S) origin prefixes, e.g. "https://cutl.my.id". */
  baseUrl: string
  codeLength: number
  defaultTtlSeconds?: number
}

export interface CreateLinkInput {
  url: string
  code?: string
  ttl?: string
}

export interface CreateLinkResult {
  code: string
  short_url: string
  expires_at: number
}

/** Cryptographically unbiased Base62 code generation via rejection sampling. */
export function randomCode(length: number): string {
  let out = ''
  const buffer = new Uint8Array(length * 4)
  while (out.length < length) {
    crypto.getRandomValues(buffer)
    for (let i = 0; i < buffer.length && out.length < length; i++) {
      const value = buffer[i] as number
      // 62 * 4 = 248 values keep the distribution unbiased.
      if (value < 248) {
        out += BASE62_ALPHABET[value % 62]
      }
    }
  }
  return out
}

export function shortUrlFor(baseUrl: string, code: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${code}`
}

export class LinkService {
  constructor(
    private readonly repository: LinkRepository,
    private readonly config: LinkServiceConfig,
    private readonly logger: TelemetryLogger,
    private readonly now: () => number = () => Math.floor(Date.now() / 1000),
    private readonly generateCode: (length: number) => string = randomCode,
  ) {}

  /**
   * Validates input and creates the link.
   *
   * # Errors
   * 400 invalid URL/TTL/code, 409 reserved or taken code, 503 when unique
   * code generation exhausts its attempt budget, operational Redis errors
   * propagate as RedisOperationError (mapped to 503 by the error plugin).
   */
  async create(input: CreateLinkInput): Promise<CreateLinkResult> {
    let url: string
    try {
      url = validateUrl(input.url)
    } catch (error) {
      throw badRequest((error as ValidationError).message)
    }

    let ttlSeconds: number
    try {
      ttlSeconds =
        input.ttl === undefined
          ? (this.config.defaultTtlSeconds ?? DEFAULT_TTL_SECONDS)
          : resolveTtlSeconds(input.ttl)
    } catch (error) {
      throw badRequest(`Invalid TTL: ${(error as Error).message}`)
    }

    if (input.code !== undefined) {
      let code: string
      try {
        code = validateCode(input.code)
      } catch (error) {
        throw badRequest((error as ValidationError).message)
      }
      if (isReservedCode(code)) {
        throw conflict(`Code '${code}' is reserved`)
      }
      const result = await this.tryCreate(code, url, ttlSeconds, true)
      if (result === null) {
        throw conflict(`Code '${code}' already exists`)
      }
      return result
    }

    for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt++) {
      const code = this.generateCode(this.config.codeLength)
      if (isReservedCode(code)) continue
      const result = await this.tryCreate(code, url, ttlSeconds, false)
      if (result !== null) return result
    }
    throw unavailable('Failed to generate unique code after multiple attempts')
  }

  /** Fetches the unexpired link for redirect responses. */
  async findByCode(code: string): Promise<{ url: string } | null> {
    if (code.length === 0 || code.length > 32) return null
    const link = await this.repository.get(code, this.now())
    if (!link) return null
    // Location headers require byte-safe URLs. Preserve exact ASCII destinations,
    // including signed query strings, and encode internationalized URLs for HTTP.
    const url = /[^\x21-\x7e]/.test(link.original_url)
      ? new URL(link.original_url).href
      : link.original_url
    return { url }
  }

  /**
   * Attempts creation; returns null on a code collision. The caller decides
   * whether a collision is fatal (custom) or triggers a retry (generated).
   */
  private async tryCreate(
    code: string,
    url: string,
    ttlSeconds: number,
    custom: boolean,
  ): Promise<CreateLinkResult | null> {
    const created = this.now()
    const link = {
      code,
      original_url: url,
      created_at: created,
      expires_at: created + ttlSeconds,
    }
    const outcome = await this.repository.create(link)
    if (outcome === 'conflict') {
      if (custom) {
        throw conflict(`Code '${code}' already exists`)
      }
      return null
    }
    const attrs: SafeAttributes = {
      'link.ttl_seconds': ttlSeconds,
      'link.custom_code': custom,
    }
    this.logger.info('link.created', 'Short link created', attrs)
    return {
      code,
      short_url: shortUrlFor(this.config.baseUrl, code),
      expires_at: link.expires_at,
    }
  }
}
