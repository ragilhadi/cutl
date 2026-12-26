import type { RedisStore } from '../../infrastructure/redis'
import {
  deserializeLink,
  isExpired,
  type Link,
  linkKey,
  StoredDataError,
  serializeLink,
} from './model'

export interface LinkRepository {
  /**
   * Creates a link if the code is free.
   * Returns 'ok' on success and 'conflict' when the code already exists.
   * Operational failures throw (never mapped to conflict or missing).
   */
  create(link: Link): Promise<'ok' | 'conflict'>
  /**
   * Returns the unexpired link for a code, or null when missing/expired.
   * Corrupted stored records throw StoredDataError.
   */
  get(code: string, nowSeconds: number): Promise<Link | null>
}

export class RedisLinkRepository implements LinkRepository {
  constructor(private readonly store: RedisStore) {}

  async create(link: Link): Promise<'ok' | 'conflict'> {
    return this.store.createNew(linkKey(link.code), serializeLink(link), link.expires_at)
  }

  async get(code: string, nowSeconds: number): Promise<Link | null> {
    const data = await this.store.get(linkKey(code))
    if (data === null) return null
    const link = deserializeLink(data)
    if (link.code !== code) throw new StoredDataError()
    if (isExpired(link, nowSeconds)) return null
    return link
  }
}
