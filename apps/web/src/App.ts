import type { ShortenRequest } from '@cutl/shared'
import { ApiError, shortenUrl } from './api/client'
import { createInstallGuide } from './components/InstallGuide'
import { createResultCard } from './components/ResultCard'
import { createShortenForm } from './components/ShortenForm'

type Theme = 'dark' | 'light'

const THEME_KEY = 'cutl-theme'

function getTheme(): Theme {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    if (stored === 'dark' || stored === 'light') return stored
  } catch {
    // The interface still works when browser storage is unavailable.
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#141621' : '#f6f7fb')
}

function themeIcon(theme: Theme): string {
  return theme === 'dark'
    ? `<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="19" height="19" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="4"/><path d="M12 2v2M20 12h2M12 20v2M2 12h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4"/>
      </svg>`
    : `<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="19" height="19" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M20.9 13.1A9 9 0 0 1 10.9 3.1a9 9 0 1 0 10 10Z"/>
      </svg>`
}

export class App {
  private readonly appElement: HTMLElement
  private formControls: ReturnType<typeof createShortenForm> | null = null
  private resultCard: ReturnType<typeof createResultCard> | null = null
  private submitting = false

  constructor() {
    this.appElement = document.getElementById('app') as HTMLElement
    if (!this.appElement) throw new Error('App container not found')
    applyTheme(getTheme())
  }

  init(): void {
    this.appElement.innerHTML = `
      <div class="site">
        <header class="site-header">
          <div class="shell header-inner">
            <a class="brand" href="/" aria-label="cutl home">
              <span class="brand-mark" aria-hidden="true"></span>
              <span class="brand-name">cutl<span>.</span></span>
            </a>
            <nav class="header-nav" aria-label="Main navigation">
              <a href="#shortener">Shorten</a>
              <a href="#tools">Tools</a>
            </nav>
            <div class="header-actions">
              <a class="header-github" href="https://github.com/ragilhadi/cutl" target="_blank" rel="noopener noreferrer">
                GitHub <span aria-hidden="true">↗</span>
              </a>
              <button type="button" id="theme-toggle" class="icon-button theme-toggle"></button>
            </div>
          </div>
        </header>

        <main class="shell main-layout">
          <section class="hero" id="shortener" aria-labelledby="hero-title">
            <div class="hero-intro">
              <h1 id="hero-title">Long URLs.<br><span>Short links.</span></h1>
              <p class="hero-description">Create a shareable URL with a custom code and automatic expiry.</p>

              <div class="link-example" aria-label="Example of a shortened link">
                <div class="example-label">Example</div>
                <div class="example-original">https://example.com/articles/better-links</div>
                <div class="example-connector" aria-hidden="true"><span>↓</span></div>
                <div class="example-short"><span class="example-link-mark" aria-hidden="true">↗</span><span>cutl.my.id/<strong>my-link</strong></span></div>
              </div>

              <div class="hero-trust">
                <span><span class="trust-check" aria-hidden="true">✓</span> Open source</span>
                <span><span class="trust-check" aria-hidden="true">✓</span> No visitor tracking</span>
              </div>
            </div>

            <div class="shortener-panel">
              <div class="panel-heading">
                <h2>Create a short link</h2>
              </div>
              <div id="error-banner" class="error-banner" role="alert" hidden></div>
              <div id="form-container"></div>
              <div id="result-container"></div>
            </div>
          </section>

          <section id="tools" class="tools-section" aria-labelledby="tools-title">
            <div class="section-heading">
              <h2 id="tools-title">Cutl, wherever you work.</h2>
              <a href="https://github.com/ragilhadi/cutl#readme" target="_blank" rel="noopener noreferrer">
                Documentation <span aria-hidden="true">↗</span>
              </a>
            </div>
            <div class="tools-grid">
              <div id="install-container" class="install-container"></div>
              <article class="tool-card extension-card">
                <div class="tool-icon browser-icon" aria-hidden="true"><span></span></div>
                <h3>Chrome extension</h3>
                <p>Shorten the page you're on, choose an expiration, and copy the result from your browser toolbar.</p>
                <a class="secondary-button" href="https://github.com/ragilhadi/cutl/releases/latest" target="_blank" rel="noopener noreferrer">
                  Get the extension <span aria-hidden="true">↗</span>
                </a>
                <p class="extension-note">Download and extract the extension ZIP. In Chrome, open <code>chrome://extensions</code>, enable Developer mode, and choose Load unpacked.</p>
              </article>
            </div>
          </section>
        </main>

        <footer class="site-footer">
          <div class="shell footer-inner">
            <span>© ${new Date().getFullYear()} cutl</span>
            <span>Self-hosted. Free and open source.</span>
            <a href="https://github.com/ragilhadi/cutl#privacy" target="_blank" rel="noopener noreferrer">Privacy</a>
          </div>
        </footer>
      </div>
    `

    const themeButton = this.appElement.querySelector<HTMLButtonElement>('#theme-toggle')
    if (themeButton) {
      const updateThemeButton = () => {
        const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
        themeButton.innerHTML = themeIcon(theme)
        themeButton.setAttribute(
          'aria-label',
          `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`,
        )
        themeButton.setAttribute('aria-pressed', String(theme === 'dark'))
      }
      updateThemeButton()
      themeButton.addEventListener('click', () => {
        const theme = document.documentElement.classList.contains('dark') ? 'light' : 'dark'
        applyTheme(theme)
        try {
          localStorage.setItem(THEME_KEY, theme)
        } catch {
          // Continue using the selected theme for this page.
        }
        updateThemeButton()
      })
    }

    this.formControls = createShortenForm(
      this.appElement.querySelector<HTMLElement>('#form-container') as HTMLElement,
      { onSubmit: this.handleSubmit.bind(this) },
    )
    this.resultCard = createResultCard(
      this.appElement.querySelector<HTMLElement>('#result-container') as HTMLElement,
      () => this.reset(),
    )
    createInstallGuide(
      this.appElement.querySelector<HTMLElement>('#install-container') as HTMLElement,
    )
  }

  private async handleSubmit(req: ShortenRequest, token?: string): Promise<void> {
    if (this.submitting) return
    this.submitting = true
    this.hideError()
    this.resultCard?.hide()
    this.formControls?.setLoading(true)

    try {
      const response = await shortenUrl(req, token)
      this.resultCard?.show(response)
      document.getElementById('result-container')?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
        block: 'nearest',
      })
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'An unexpected error occurred. Please try again.'
      this.showError(
        err instanceof ApiError && err.kind === 'rate_limit' && err.retryAfter
          ? `${message}. Try again in ${err.retryAfter} seconds.`
          : message,
      )
      if (err instanceof ApiError && err.kind === 'unauthorized') {
        this.formControls?.revealToken()
      }
    } finally {
      this.submitting = false
      this.formControls?.setLoading(false)
    }
  }

  private showError(message: string): void {
    const banner = document.getElementById('error-banner')
    if (!banner) return
    banner.textContent = message
    banner.hidden = false
  }

  private hideError(): void {
    const banner = document.getElementById('error-banner')
    if (banner) banner.hidden = true
  }

  public reset(): void {
    this.hideError()
    this.resultCard?.hide()
    this.formControls?.reset()
  }
}

export function initApp(): App {
  const app = new App()
  app.init()
  return app
}
