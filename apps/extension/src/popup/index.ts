import {
  ClientError,
  type ShortenRequest,
  ValidationError,
  validateCode,
  validateUrl,
} from '@cutl/shared'
import { ExtensionClientError, shorten } from '../client'
import { hasOriginPermission } from '../permissions'
import { loadSettings, loadToken, storageAdapters } from '../settings'

const els = {
  serverHost: document.getElementById('server-host') as HTMLElement,
  destination: document.getElementById('destination') as HTMLInputElement,
  customCode: document.getElementById('custom-code') as HTMLInputElement,
  codeCount: document.getElementById('code-count') as HTMLElement,
  ttl: document.getElementById('ttl') as HTMLSelectElement,
  shortenBtn: document.getElementById('shorten-btn') as HTMLButtonElement,
  status: document.getElementById('status') as HTMLElement,
  result: document.getElementById('result') as HTMLElement,
  shortUrl: document.getElementById('short-url') as HTMLInputElement,
  expires: document.getElementById('expires') as HTMLElement,
  copyBtn: document.getElementById('copy-btn') as HTMLButtonElement,
}

function showStatus(kind: 'error' | 'info', message: string): void {
  els.status.textContent = message
  els.status.className = `status ${kind}`
}

function clearStatus(): void {
  els.status.textContent = ''
  els.status.className = 'status'
}

function showHintForUnsupportedUrl(tabUrl: string | undefined): void {
  if (!tabUrl) return
  const unsupported =
    /^chrome:/i.test(tabUrl) ||
    /^about:/i.test(tabUrl) ||
    /^file:/i.test(tabUrl) ||
    /^chrome-extension:/i.test(tabUrl) ||
    /^edge:/i.test(tabUrl)
  if (unsupported) {
    showStatus('info', 'This page type cannot be shortened — type or paste a web URL instead.')
  }
}

async function showMissingHostPermission(serverOrigin: string): Promise<void> {
  showStatus(
    'error',
    'Missing host permission for this server. Open Settings and save the configuration to grant access.',
  )
  // Keep the exact origin visible so the user understands what to authorize.
  els.serverHost.textContent = serverOrigin.replace(/^https?:\/\//i, '')
}

async function init(): Promise<void> {
  const { session, local } = storageAdapters()
  const settings = await loadSettings(local)
  const { token } = await loadToken(local, session)

  els.serverHost.textContent = new URL(settings.server).host.replace(/^www\./, '')
  els.ttl.value = settings.defaultTtl
  await hasOriginPermission(settings.server).catch(() => false)

  // Prefill from the active tab. Only HTTP(S) tabs are used; page content is
  // never read. The destination remains editable in all cases.
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const url = tabs[0]?.url
    if (url && /^https?:\/\//i.test(url)) {
      els.destination.value = url
    }
    showHintForUnsupportedUrl(url)
  })

  els.customCode.addEventListener('input', () => {
    const remaining = 32 - els.customCode.value.length
    els.codeCount.textContent = remaining < 32 ? `${remaining} chars left` : ''
  })

  els.shortenBtn.addEventListener('click', () => {
    void shortenClicked(settings, token)
  })
}

async function shortenClicked(
  settings: Awaited<ReturnType<typeof loadSettings>>,
  token: string | undefined,
): Promise<void> {
  clearStatus()
  els.result.classList.add('hidden')

  const destination = els.destination.value.trim()
  const request: ShortenRequest = { url: destination, ttl: els.ttl.value }
  try {
    request.url = validateUrl(destination)
  } catch (error) {
    if (error instanceof ValidationError) {
      showStatus('error', error.message.replace(/^Invalid URL: /, ''))
      return
    }
    throw error
  }

  const code = els.customCode.value.trim()
  if (code) {
    try {
      request.code = validateCode(code)
    } catch {
      showStatus('error', 'Invalid code: use 1-32 letters, digits, - or _.')
      return
    }
  }

  els.shortenBtn.disabled = true
  try {
    if (!(await hasOriginPermission(settings.server))) {
      await showMissingHostPermission(settings.server)
      return
    }
    const result = await shorten(settings.server, request, token)
    els.shortUrl.value = result.short_url
    els.expires.textContent = `Expires: ${formatDate(result.expires_at)}`
    els.result.classList.remove('hidden')
    showStatus('info', 'Short URL ready. Copy it any time while the link is live.')
  } catch (error) {
    if (error instanceof ExtensionClientError && error.kind === 'no-host-permission') {
      await showMissingHostPermission(settings.server)
      return
    }
    // Errors keep the form inputs so the user can correct or retry manually.
    showStatus('error', describeClientError(error))
  } finally {
    els.shortenBtn.disabled = false
  }
}

/** Human-readable, safe error text; the in-flight request is never retried. */
function describeClientError(error: unknown): string {
  if (error instanceof ExtensionClientError && error.kind === 'no-host-permission') {
    return 'Missing host permission for this server.'
  }
  if (error instanceof ClientError) {
    if (error.kind === 'timeout')
      return 'Request timed out. Check the server and try again manually.'
    if (error.kind === 'network') return 'Network error. Check the server and try again manually.'
    if (error.kind === 'rate_limit' && error.retryAfter) {
      return `Rate limited. Try again in ${error.retryAfter}s.`
    }
    return error.message
  }
  return 'Unexpected response from the server. No retry was attempted.'
}

function formatDate(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000)
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

els.copyBtn.addEventListener('click', () => {
  void navigator.clipboard.writeText(els.shortUrl.value).then(
    () => {
      els.copyBtn.textContent = 'Copied'
      setTimeout(() => {
        els.copyBtn.textContent = 'Copy'
      }, 2000)
    },
    () => {
      // Manual fallback: the input is readonly and selectable.
      els.shortUrl.focus()
      els.shortUrl.select()
      showStatus('info', 'Copy blocked — the short URL is selected, press Ctrl/Cmd+C.')
    },
  )
})

document.addEventListener('DOMContentLoaded', () => {
  void init()
})
