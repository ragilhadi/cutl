import { RedisClient } from 'bun'

export class RedisOperationError extends Error {
  readonly operation: string

  constructor(operation: string, message: string) {
    super(message)
    this.name = 'RedisOperationError'
    this.operation = operation
  }
}

export interface RedisStoreOptions {
  url: string
  connectTimeoutMs: number
  operationTimeoutMs: number
  /** Fired on first connect (reconnect=false) and after each reconnect (true). */
  onConnect?: (reconnect: boolean) => void
  onDisconnect?: () => void
}

const RATE_LIMIT_SCRIPT = `
local value = redis.call('INCR', KEYS[1])
if value == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
return {value, ttl}
`

async function withDeadline<T>(
  operation: string,
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new RedisOperationError(operation, 'operation timed out')),
      timeoutMs,
    )
  })
  try {
    return await Promise.race([promise, timeout])
  } catch (error) {
    if (error instanceof RedisOperationError) throw error
    throw new RedisOperationError(operation, error instanceof Error ? error.message : 'failed')
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Thin bounded wrapper around Bun's native RedisClient.
 *
 * Single reusable connection per process, offline queue disabled (commands
 * fail fast instead of piling up), every operation bounded by a deadline.
 * No commands are issued at import time; `connect()` is explicit.
 */
export class RedisStore {
  private readonly client: RedisClient
  private readonly operationTimeoutMs: number
  private readonly connectTimeoutMs: number
  private hasConnected = false

  constructor(options: RedisStoreOptions) {
    this.operationTimeoutMs = options.operationTimeoutMs
    this.connectTimeoutMs = options.connectTimeoutMs
    this.client = new RedisClient(options.url, {
      connectionTimeout: options.connectTimeoutMs,
      autoReconnect: true,
      maxRetries: 20,
      enableOfflineQueue: false,
      enableAutoPipelining: true,
    })
    this.client.onconnect = () => {
      const reconnect = this.hasConnected
      this.hasConnected = true
      options.onConnect?.(reconnect)
    }
    this.client.onclose = () => {
      options.onDisconnect?.()
    }
  }

  /** Establishes the connection within a bounded deadline. */
  async connect(): Promise<void> {
    await withDeadline('connect', this.client.connect(), this.connectTimeoutMs).catch((error) => {
      if (error instanceof RedisOperationError) throw error
      throw new RedisOperationError('connect', error instanceof Error ? error.message : 'failed')
    })
  }

  get isReady(): boolean {
    return this.client.connected
  }

  async get(key: string): Promise<string | null> {
    const value = await withDeadline(
      'GET',
      Promise.resolve().then(() => this.client.get(key)),
      this.operationTimeoutMs,
    )
    return typeof value === 'string' ? value : null
  }

  /**
   * Atomic `SET key value EXAT <ts> NX`.
   * Returns 'ok' when created, 'conflict' when the key already exists,
   * throws RedisOperationError on operational failure.
   */
  async createNew(key: string, value: string, expiresAt: number): Promise<'ok' | 'conflict'> {
    const result = await withDeadline(
      'SET',
      Promise.resolve().then(() =>
        this.client.send('SET', [key, value, 'EXAT', String(expiresAt), 'NX']),
      ),
      this.operationTimeoutMs,
    )
    return result === null ? 'conflict' : 'ok'
  }

  async ping(): Promise<void> {
    await withDeadline(
      'PING',
      Promise.resolve().then(() => this.client.send('PING', [])),
      this.operationTimeoutMs,
    )
  }

  /** Atomic fixed-window INCR + EXPIRE via Lua; returns count and remaining TTL. */
  async incrWindow(
    key: string,
    windowSeconds: number,
  ): Promise<{ count: number; ttlSeconds: number }> {
    const raw = await withDeadline(
      'EVAL',
      Promise.resolve().then(() =>
        this.client.send('EVAL', [RATE_LIMIT_SCRIPT, '1', key, String(windowSeconds)]),
      ),
      this.operationTimeoutMs,
    )
    if (Array.isArray(raw) && typeof raw[0] === 'number' && typeof raw[1] === 'number') {
      return { count: raw[0], ttlSeconds: raw[1] }
    }
    throw new RedisOperationError('EVAL', 'unexpected EVAL reply shape')
  }

  /** Raw command escape hatch for integration tests only. */
  async raw(command: string, args: string[]): Promise<unknown> {
    return withDeadline(
      command,
      Promise.resolve().then(() => this.client.send(command, args)),
      this.operationTimeoutMs,
    )
  }

  close(): void {
    this.client.close()
  }
}
