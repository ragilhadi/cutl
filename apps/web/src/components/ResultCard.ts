import type { ShortenResponse } from '@cutl/shared'
import { copyToClipboard, formatExpirationDate, getTimeRemaining } from '../utils/clipboard'

export function createResultCard(container: HTMLElement, onReset?: () => void) {
  let intervalId: ReturnType<typeof setInterval> | undefined
  let copyTimer: ReturnType<typeof setTimeout> | undefined

  function hide(): void {
    if (intervalId !== undefined) clearInterval(intervalId)
    if (copyTimer !== undefined) clearTimeout(copyTimer)
    intervalId = undefined
    copyTimer = undefined
    container.replaceChildren()
  }

  function show(data: ShortenResponse): void {
    hide()
    container.innerHTML = `
      <section class="result-card" aria-labelledby="result-title">
        <div class="result-header">
          <span class="success-indicator" aria-hidden="true">✓</span>
          <h3 id="result-title" tabindex="-1">Your short link is ready</h3>
        </div>
        <div class="result-link-row">
          <input type="text" id="short-url-input" class="result-url" aria-label="Short URL" readonly />
          <button id="copy-btn" class="copy-result-button" type="button">Copy link</button>
        </div>
        <p id="result-expiry" class="result-expiry"></p>
        <div class="result-actions">
          <a id="open-link" target="_blank" rel="noopener noreferrer">Open link <span aria-hidden="true">↗</span></a>
          ${onReset ? '<button id="reset-btn" type="button">Shorten another</button>' : ''}
        </div>
        <p id="copy-status" class="sr-only" role="status"></p>
      </section>
    `

    const input = container.querySelector<HTMLInputElement>('#short-url-input') as HTMLInputElement
    const openLink = container.querySelector<HTMLAnchorElement>('#open-link') as HTMLAnchorElement
    const expiry = container.querySelector<HTMLElement>('#result-expiry') as HTMLElement
    const copyBtn = container.querySelector<HTMLButtonElement>('#copy-btn') as HTMLButtonElement
    const copyStatus = container.querySelector<HTMLElement>('#copy-status') as HTMLElement
    input.value = data.short_url
    openLink.href = data.short_url

    function updateExpiry(): void {
      const remaining = getTimeRemaining(data.expires_at)
      expiry.textContent =
        remaining === 'Expired'
          ? 'This link has expired.'
          : `Expires ${formatExpirationDate(data.expires_at)} · ${remaining} remaining`
      if (remaining === 'Expired' && intervalId !== undefined) {
        clearInterval(intervalId)
        intervalId = undefined
      }
    }
    updateExpiry()
    intervalId = setInterval(updateExpiry, 30_000)

    copyBtn.addEventListener('click', async () => {
      if (copyTimer !== undefined) clearTimeout(copyTimer)
      try {
        await copyToClipboard(data.short_url)
        if (!copyBtn.isConnected) return
        copyBtn.textContent = 'Copied!'
        copyBtn.dataset.copied = 'true'
        copyStatus.textContent = 'Short link copied to clipboard.'
        copyTimer = setTimeout(() => {
          copyBtn.textContent = 'Copy link'
          delete copyBtn.dataset.copied
        }, 2000)
      } catch {
        input.focus()
        input.select()
        copyBtn.textContent = 'Copy manually'
        copyStatus.textContent = 'Clipboard access failed. The short link is selected.'
      }
    })

    container.querySelector('#reset-btn')?.addEventListener('click', () => onReset?.())
    container.querySelector<HTMLElement>('#result-title')?.focus({ preventScroll: true })
  }

  return { show, hide }
}
