import {
  DEFAULT_TTL,
  parseTtl,
  type ShortenRequest,
  TtlError,
  ValidationError,
  validateCode,
  validateUrl,
} from '@cutl/shared'

interface ShortenFormOptions {
  onSubmit: (request: ShortenRequest, token?: string) => void
}

const TTL_PRESETS = [
  { label: '5 min', value: '5m' },
  { label: '1 hr', value: '1h' },
  { label: '1 day', value: '1d' },
  { label: '3 days', value: '3d' },
  { label: '7 days', value: '7d' },
  { label: '30 days', value: '30d' },
]

export function createShortenForm(container: HTMLElement, options: ShortenFormOptions) {
  container.innerHTML = `
    <form id="shorten-form" class="shorten-form" novalidate>
      <div class="form-field">
        <label for="url" class="field-label">Destination URL</label>
        <div class="input-group">
          <input type="url" id="url" name="url" required autocomplete="url" spellcheck="false"
            placeholder="https://example.com/long-url"
            aria-describedby="url-error" />
          <button type="button" id="paste-btn" class="inline-button">Paste</button>
        </div>
        <p id="url-error" class="field-error" role="alert" hidden></p>
        <p id="paste-status" class="field-hint" role="status" hidden></p>
      </div>

      <div class="form-field">
        <label for="code" class="field-label">Custom code <span class="optional-label">optional</span></label>
        <div class="input-group code-group">
          <span class="code-prefix" aria-hidden="true">/</span>
          <input type="text" id="code" name="code" placeholder="my-link" maxlength="32"
            autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="code-hint code-error" />
          <span id="code-counter" class="character-count" aria-label="Characters used">0 / 32</span>
        </div>
        <p id="code-hint" class="field-hint">Letters, numbers, hyphens and underscores.</p>
        <p id="code-error" class="field-error" role="alert" hidden></p>
      </div>

      <fieldset class="form-field expiration-field">
        <legend class="field-label">Expiration</legend>
        <div class="ttl-presets" role="group" aria-label="Expiration presets">
          ${TTL_PRESETS.map(
            ({ label, value }) =>
              `<button type="button" class="ttl-preset" data-ttl="${value}" aria-pressed="${value === DEFAULT_TTL}">${label}</button>`,
          ).join('')}
          <button type="button" class="ttl-preset" id="custom-ttl-btn" aria-pressed="false"
            aria-controls="custom-ttl-field">Custom</button>
        </div>
        <div id="custom-ttl-field" class="custom-ttl-field" hidden>
          <label for="ttl" class="sr-only">Custom expiration</label>
          <input type="text" id="ttl" name="ttl" value="${DEFAULT_TTL}" placeholder="e.g. 12h"
            class="field-input" spellcheck="false" aria-describedby="ttl-hint ttl-error" />
        </div>
        <p id="ttl-hint" class="field-hint">Links expire automatically. Choose 5 minutes to 30 days.</p>
        <p id="ttl-error" class="field-error" role="alert" hidden></p>
      </fieldset>

      <details id="token-details" class="token-details">
        <summary>Access token <span class="optional-label">optional</span></summary>
        <div class="token-content">
          <label for="token" class="sr-only">Bearer token</label>
          <input type="password" id="token" name="token" placeholder="For protected Cutl instances"
            class="field-input" autocomplete="off" aria-describedby="token-hint" />
          <p id="token-hint" class="field-hint">Your token is kept in memory until you reload the page.</p>
        </div>
      </details>

      <button type="submit" id="submit-btn" class="primary-button submit-button">
        <span id="btn-icon" class="button-spinner" aria-hidden="true" hidden></span>
        <span id="btn-text">Shorten URL</span>
        <span id="submit-arrow" class="button-arrow" aria-hidden="true">→</span>
      </button>
    </form>
  `

  const form = container.querySelector<HTMLFormElement>('#shorten-form') as HTMLFormElement
  const urlInput = form.querySelector<HTMLInputElement>('#url') as HTMLInputElement
  const codeInput = form.querySelector<HTMLInputElement>('#code') as HTMLInputElement
  const ttlInput = form.querySelector<HTMLInputElement>('#ttl') as HTMLInputElement
  const tokenInput = form.querySelector<HTMLInputElement>('#token') as HTMLInputElement
  const codeCounter = form.querySelector<HTMLElement>('#code-counter') as HTMLElement
  const submitBtn = form.querySelector<HTMLButtonElement>('#submit-btn') as HTMLButtonElement
  const btnText = form.querySelector<HTMLElement>('#btn-text') as HTMLElement
  const btnIcon = form.querySelector<HTMLElement>('#btn-icon') as HTMLElement
  const submitArrow = form.querySelector<HTMLElement>('#submit-arrow') as HTMLElement
  const pasteBtn = form.querySelector<HTMLButtonElement>('#paste-btn') as HTMLButtonElement
  const pasteStatus = form.querySelector<HTMLElement>('#paste-status') as HTMLElement
  const tokenDetails = form.querySelector<HTMLDetailsElement>(
    '#token-details',
  ) as HTMLDetailsElement
  const presetBtns = form.querySelectorAll<HTMLButtonElement>('[data-ttl]')
  const customBtn = form.querySelector<HTMLButtonElement>('#custom-ttl-btn') as HTMLButtonElement
  const customField = form.querySelector<HTMLElement>('#custom-ttl-field') as HTMLElement
  const ttlHint = form.querySelector<HTMLElement>('#ttl-hint') as HTMLElement

  function showFieldError(input: HTMLInputElement, errorId: string, message: string): void {
    input.setAttribute('aria-invalid', 'true')
    const error = form.querySelector<HTMLElement>(`#${errorId}`)
    if (error) {
      error.textContent = message
      error.hidden = false
    }
  }

  function clearFieldError(input: HTMLInputElement, errorId: string): void {
    input.removeAttribute('aria-invalid')
    const error = form.querySelector<HTMLElement>(`#${errorId}`)
    if (error) {
      error.hidden = true
      error.textContent = ''
    }
  }

  function selectPreset(value: string | null): void {
    presetBtns.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.ttl === value))
    })
    customBtn.setAttribute('aria-pressed', String(value === null))
    customField.hidden = value !== null
    ttlHint.textContent =
      value === null
        ? 'Use m, h or d (e.g. 12h). Range: 5 minutes to 30 days.'
        : 'Links expire automatically. Choose 5 minutes to 30 days.'
    if (value !== null) ttlInput.value = value
    clearFieldError(ttlInput, 'ttl-error')
  }

  pasteBtn.addEventListener('click', async () => {
    urlInput.focus()
    try {
      const text = (await navigator.clipboard.readText()).trim()
      if (text) {
        urlInput.value = text
        clearFieldError(urlInput, 'url-error')
        pasteStatus.hidden = true
      } else {
        pasteStatus.textContent = 'Your clipboard is empty.'
        pasteStatus.hidden = false
      }
    } catch {
      pasteStatus.textContent = 'Use Ctrl+V or ⌘V to paste your link.'
      pasteStatus.hidden = false
    }
  })

  urlInput.addEventListener('input', () => {
    clearFieldError(urlInput, 'url-error')
    pasteStatus.hidden = true
  })

  codeInput.addEventListener('input', () => {
    codeCounter.textContent = `${codeInput.value.length} / 32`
    clearFieldError(codeInput, 'code-error')
  })

  presetBtns.forEach((button) => {
    button.addEventListener('click', () => selectPreset(button.dataset.ttl ?? DEFAULT_TTL))
  })

  customBtn.addEventListener('click', () => {
    selectPreset(null)
    ttlInput.focus()
    ttlInput.select()
  })
  ttlInput.addEventListener('input', () => clearFieldError(ttlInput, 'ttl-error'))

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (submitBtn.disabled) return

    let invalidField: HTMLInputElement | undefined
    const url = urlInput.value.trim()
    const code = codeInput.value.trim()
    const ttl = ttlInput.value.trim()

    try {
      validateUrl(url)
      clearFieldError(urlInput, 'url-error')
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error
      showFieldError(urlInput, 'url-error', error.message)
      invalidField ??= urlInput
    }

    try {
      if (code) validateCode(code)
      clearFieldError(codeInput, 'code-error')
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error
      showFieldError(codeInput, 'code-error', error.message)
      invalidField ??= codeInput
    }

    try {
      parseTtl(ttl)
      clearFieldError(ttlInput, 'ttl-error')
    } catch (error) {
      if (!(error instanceof TtlError)) throw error
      selectPreset(null)
      showFieldError(ttlInput, 'ttl-error', error.message)
      invalidField ??= ttlInput
    }

    if (invalidField) {
      invalidField.focus()
      return
    }

    const request: ShortenRequest = { url, ttl }
    if (code) request.code = code
    options.onSubmit(request, tokenInput.value.trim() || undefined)
  })

  return {
    setLoading(loading: boolean) {
      submitBtn.disabled = loading
      form.setAttribute('aria-busy', String(loading))
      btnIcon.hidden = !loading
      submitArrow.hidden = loading
      btnText.textContent = loading ? 'Shortening…' : 'Shorten URL'
    },
    revealToken() {
      tokenDetails.open = true
      tokenInput.focus()
    },
    reset() {
      form.reset()
      clearFieldError(urlInput, 'url-error')
      clearFieldError(codeInput, 'code-error')
      codeCounter.textContent = '0 / 32'
      pasteStatus.hidden = true
      tokenDetails.open = false
      selectPreset(DEFAULT_TTL)
      urlInput.focus()
    },
  }
}
