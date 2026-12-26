import { describe, expect, test } from 'bun:test'
import {
  clearToken,
  DEFAULT_SERVER,
  DEFAULT_TTL,
  loadSettings,
  loadToken,
  type StorageLike,
  saveSettings,
  storeToken,
} from '../src/settings'

function memoryStorage(): StorageLike & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {}
  return {
    data,
    async get(keys) {
      const wanted = typeof keys === 'string' ? [keys] : (keys ?? Object.keys(data))
      const out: Record<string, unknown> = {}
      for (const key of wanted) {
        if (key in data) out[key] = data[key]
      }
      return out
    },
    async set(items) {
      Object.assign(data, items)
    },
    async remove(keys) {
      const wanted = typeof keys === 'string' ? [keys] : keys
      for (const key of wanted) delete data[key]
    },
    async clear() {
      for (const key of Object.keys(data)) delete data[key]
    },
  }
}

describe('extension settings', () => {
  test('defaults are the public server and 7d', async () => {
    const { local } = { local: memoryStorage() }
    const settings = await loadSettings(local)
    expect(settings.server).toBe(DEFAULT_SERVER)
    expect(settings.defaultTtl).toBe(DEFAULT_TTL)
    expect(settings.rememberToken).toBe(false)
  })

  test('token defaults to session storage', async () => {
    const session = memoryStorage()
    const local = memoryStorage()
    await storeToken(local, session, 'secret', false)
    expect(await loadToken(local, session)).toEqual({ token: 'secret', remembered: false })
    expect(session.data.token).toBe('secret')
    expect(local.data.token).toBeUndefined()
  })

  test('remember opt-in stores locally and survives session clear', async () => {
    const session = memoryStorage()
    const local = memoryStorage()
    await storeToken(local, session, 'secret', true)
    expect(await loadToken(local, session)).toEqual({ token: 'secret', remembered: true })
    expect((await loadSettings(local)).rememberToken).toBe(true)
    await session.clear()
    expect(await loadToken(local, session)).toEqual({ token: 'secret', remembered: true })
  })

  test('token never appears in plain settings', async () => {
    const session = memoryStorage()
    const local = memoryStorage()
    await saveSettings(local, session, {
      server: DEFAULT_SERVER,
      defaultTtl: DEFAULT_TTL,
      rememberToken: false,
    })
    await storeToken(local, session, 'secret', false)
    const settingsJson = JSON.stringify(local.data)
    expect(settingsJson.includes('secret')).toBe(false)
  })

  test('changing server origin clears the stored token', async () => {
    const session = memoryStorage()
    const local = memoryStorage()
    await storeToken(local, session, 'secret', true)
    const previous = await loadSettings(local)
    await saveSettings(
      local,
      session,
      { server: 'https://short.example.org', defaultTtl: DEFAULT_TTL, rememberToken: true },
      previous,
    )
    expect(await loadToken(local, session)).toEqual({ token: undefined, remembered: false })
  })

  test('reset clears both token stores', async () => {
    const session = memoryStorage()
    const local = memoryStorage()
    await storeToken(local, session, 'secret', true)
    await clearToken(local, session)
    expect(await loadToken(local, session)).toEqual({ token: undefined, remembered: false })
  })

  test('storing undefined token removes it entirely', async () => {
    const session = memoryStorage()
    const local = memoryStorage()
    await storeToken(local, session, 'secret', false)
    await storeToken(local, session, undefined, false)
    expect(await loadToken(local, session)).toEqual({ token: undefined, remembered: false })
  })
})
