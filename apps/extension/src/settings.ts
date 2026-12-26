/**
 * Settings storage for the Cutl extension.
 *
 * The bearer token defaults to chrome.storage.session (cleared when the
 * browser closes). "Remember token on this device" opt-in moves it to
 * chrome.storage.local, which is unencrypted — the user is warned in the UI.
 * chrome.storage.sync is never used. Token is cleared when the server
 * origin changes or the settings reset.
 */

export interface ExtensionSettings {
  /** Validated server origin; only HTTPS custom hosts or loopback HTTP. */
  server: string
  defaultTtl: string
  rememberToken: boolean
}

export interface TokenState {
  token: string | undefined
  remembered: boolean
}

/** chrome.storage.StorageArea-compatible seam for testability. */
export type StorageLike = {
  get: (keys?: string | string[] | null) => Promise<Record<string, unknown>>
  set: (items: Record<string, unknown>) => Promise<void>
  remove: (keys: string | string[]) => Promise<void>
  clear: () => Promise<void>
}

export const DEFAULT_SERVER = 'https://cutl.my.id'
export const DEFAULT_TTL = '7d'

export function storageAdapters(): { session: StorageLike; local: StorageLike } {
  return {
    session: chrome.storage.session as unknown as StorageLike,
    local: chrome.storage.local as unknown as StorageLike,
  }
}

export async function loadSettings(local: StorageLike): Promise<ExtensionSettings> {
  const stored = await local.get(['server', 'defaultTtl', 'rememberToken'])
  return {
    server:
      typeof stored.server === 'string' && stored.server
        ? (stored.server as string)
        : DEFAULT_SERVER,
    defaultTtl:
      typeof stored.defaultTtl === 'string' && stored.defaultTtl
        ? (stored.defaultTtl as string)
        : DEFAULT_TTL,
    rememberToken: stored.rememberToken === true,
  }
}

export async function saveSettings(
  local: StorageLike,
  sessionStorage: StorageLike,
  settings: ExtensionSettings,
  previous?: ExtensionSettings,
): Promise<void> {
  // Changing the server origin invalidates any stored token: never forward
  // credentials to a host the user did not originally authorize.
  const oldServer = previous?.server ?? (await loadSettings(local)).server
  if (oldServer !== settings.server) {
    await clearToken(local, sessionStorage)
  }
  await local.set({
    server: settings.server,
    defaultTtl: settings.defaultTtl,
    rememberToken: settings.rememberToken,
  })
}

export async function loadToken(local: StorageLike, session: StorageLike): Promise<TokenState> {
  const remembered = await local.get(['rememberToken', 'token'])
  if (remembered.rememberToken === true && typeof remembered.token === 'string') {
    return { token: remembered.token as string, remembered: true }
  }
  const sessionToken = await session.get(['token'])
  const token = typeof sessionToken.token === 'string' ? (sessionToken.token as string) : undefined
  return { token, remembered: false }
}

export async function storeToken(
  local: StorageLike,
  session: StorageLike,
  token: string | undefined,
  remember: boolean,
): Promise<void> {
  // Clear both stores first so a token never lingers in the wrong area.
  await session.remove(['token'])
  await local.remove(['token'])
  if (token === undefined || token.length === 0) return
  if (remember) {
    await local.set({ token, rememberToken: true })
  } else {
    await session.set({ token })
    await local.set({ rememberToken: false })
  }
}

export async function clearToken(local: StorageLike, session: StorageLike): Promise<void> {
  await session.remove(['token'])
  await local.remove(['token'])
  await local.set({ rememberToken: false })
}
