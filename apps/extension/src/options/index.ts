import { ValidationError, validateServerUrl } from '@cutl/shared'
import { testConnection } from '../client'
import {
  hasOriginPermission,
  originToPattern,
  releaseOriginPermission,
  requestOriginPermission,
} from '../permissions'
import {
  DEFAULT_SERVER,
  DEFAULT_TTL,
  type ExtensionSettings,
  loadSettings,
  loadToken,
  saveSettings,
  storageAdapters,
  storeToken,
} from '../settings'

const els = {
  server: document.getElementById('server') as HTMLInputElement,
  token: document.getElementById('token') as HTMLInputElement,
  remember: document.getElementById('remember') as HTMLInputElement,
  ttl: document.getElementById('ttl') as HTMLSelectElement,
  saveBtn: document.getElementById('save-btn') as HTMLButtonElement,
  testBtn: document.getElementById('test-btn') as HTMLButtonElement,
  resetBtn: document.getElementById('reset-btn') as HTMLButtonElement,
  status: document.getElementById('status') as HTMLElement,
}

let currentSettings: ExtensionSettings = {
  server: DEFAULT_SERVER,
  defaultTtl: DEFAULT_TTL,
  rememberToken: false,
}

function showStatus(kind: 'error' | 'success' | 'info', message: string): void {
  els.status.textContent = message
  els.status.className = `status ${kind}`
}

const TTL_OPTIONS: string[] = ['5m', '1h', '1d', '3d', '7d', '30d']

async function init(): Promise<void> {
  const { local, session } = storageAdapters()
  currentSettings = await loadSettings(local)
  els.server.value = currentSettings.server
  els.ttl.value = TTL_OPTIONS.includes(currentSettings.defaultTtl)
    ? currentSettings.defaultTtl
    : DEFAULT_TTL
  els.remember.checked = currentSettings.rememberToken
  void loadToken(local, session) // token intentionally not displayed (masked/secret)
  await hasOriginPermission(currentSettings.server).catch(() => false)
}

/**
 * Persists the form. Chrome requires permission requests to happen inside
 * the user gesture, so the request is made within the click handler before
 * any long-running work.
 */
async function save(): Promise<void> {
  const rawServer = els.server.value.trim()
  let server: string
  try {
    server = validateServerUrl(rawServer)
  } catch (error) {
    if (error instanceof ValidationError) {
      showStatus('error', error.message)
      return
    }
    throw error
  }

  const remembers = els.remember.checked
  const newSettings: ExtensionSettings = {
    server,
    defaultTtl: TTL_OPTIONS.includes(els.ttl.value) ? els.ttl.value : DEFAULT_TTL,
    rememberToken: remembers,
  }

  els.saveBtn.disabled = true
  els.testBtn.disabled = true
  try {
    // Request fresh permission for a NEW host only (granted hosts skip the prompt).
    const granted = await requestOriginPermission(server)
    if (!granted) {
      showStatus('error', 'Permission denied — your previous configuration is unchanged.')
      return
    }

    const { local, session } = storageAdapters()
    const previous = { ...currentSettings }
    const { token: existingToken } = await loadToken(local, session)
    await saveSettings(local, session, newSettings, previous)
    currentSettings = { ...newSettings }

    // Apply the token from the form: stored per the remember opt-in.
    const typed = els.token.value
    if (typed.length > 0) {
      await storeToken(local, session, typed, remembers)
      els.token.value = ''
      showStatus('success', 'Settings saved. Host permission granted for this server.')
    } else {
      await storeToken(
        local,
        session,
        previous.server === server ? existingToken : undefined,
        remembers,
      )
      showStatus('success', 'Settings saved.')
    }

    // Release the old host permission when switching servers.
    if (
      originToPattern(previous.server) !== originToPattern(server) &&
      (await hasOriginPermission(previous.server).catch(() => false))
    ) {
      await releaseOriginPermission(previous.server)
    }
  } catch {
    showStatus('error', 'Could not save settings. Check the server and try again.')
  } finally {
    els.saveBtn.disabled = false
    els.testBtn.disabled = false
  }
}

async function test(): Promise<void> {
  const rawServer = els.server.value.trim()
  els.testBtn.disabled = true
  try {
    const result = await testConnection(rawServer)
    showStatus(result.ok ? 'success' : 'error', result.message)
  } finally {
    els.testBtn.disabled = false
  }
}

async function reset(): Promise<void> {
  const previous = currentSettings.server
  await chrome.storage.session.clear()
  await chrome.storage.local.clear()
  if (originToPattern(previous) !== originToPattern(DEFAULT_SERVER)) {
    await releaseOriginPermission(previous)
  }
  currentSettings = { server: DEFAULT_SERVER, defaultTtl: DEFAULT_TTL, rememberToken: false }
  els.server.value = DEFAULT_SERVER
  els.ttl.value = DEFAULT_TTL
  els.token.value = ''
  els.remember.checked = false
  showStatus('info', 'Settings reset to defaults; stored token removed.')
}

els.saveBtn.addEventListener('click', () => {
  void save()
})
els.testBtn.addEventListener('click', () => {
  void test()
})
els.resetBtn.addEventListener('click', () => {
  void reset().catch(() => showStatus('error', 'Could not reset settings. Try again.'))
})

document.addEventListener('DOMContentLoaded', () => {
  void init()
})
