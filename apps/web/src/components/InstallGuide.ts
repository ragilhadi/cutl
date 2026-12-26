import { copyToClipboard } from '../utils/clipboard'

const TABS = [
  { id: 'quick', label: 'Quick install' },
  { id: 'manual', label: 'Manual' },
  { id: 'source', label: 'Source' },
  { id: 'config', label: 'Config' },
  { id: 'usage', label: 'Usage' },
]

function codeBlock(id: string, label: string, code: string): string {
  const escaped = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `
    <div class="code-block">
      <div class="code-header">
        <span class="code-label">${label}</span>
        <button data-copy="${id}" aria-label="Copy ${label} command" type="button" class="code-copy">Copy</button>
      </div>
      <pre><code id="${id}">${escaped}</code></pre>
    </div>
  `
}

export function createInstallGuide(container: HTMLElement) {
  container.innerHTML = `
    <div class="tool-card cli-card">
      <div class="cli-heading">
        <div class="tool-icon terminal-icon" aria-hidden="true">›_</div>
        <div>
          <h3>Command line</h3>
          <p>Shorten links from your terminal.</p>
        </div>
      </div>
      <div role="tablist" aria-label="CLI installation and usage" class="cli-tabs">
        ${TABS.map(
          ({ id, label }, index) =>
            `<button type="button" role="tab" id="cli-tab-${id}" aria-controls="tab-${id}"
                aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-tab="${id}">${label}</button>`,
        ).join('')}
      </div>

      <div id="tab-quick" role="tabpanel" aria-labelledby="cli-tab-quick" class="tab-content">
        ${codeBlock('quick-unix', 'Linux / macOS / Git Bash', 'curl -fsSL https://raw.githubusercontent.com/ragilhadi/cutl/master/install-from-release.sh | bash')}
        ${codeBlock('quick-win', 'Windows (PowerShell)', 'irm https://raw.githubusercontent.com/ragilhadi/cutl/master/install-from-release.ps1 | iex')}
        <p class="cli-note">Standalone binaries for Linux and macOS (x64 / ARM64), and Windows (x64).</p>
      </div>

      <div id="tab-manual" role="tabpanel" aria-labelledby="cli-tab-manual" class="tab-content" hidden>
        ${codeBlock(
          'manual-unix',
          'Linux / macOS',
          `curl -fsSL https://raw.githubusercontent.com/ragilhadi/cutl/master/install-from-release.sh -o install.sh
bash install.sh`,
        )}
        ${codeBlock(
          'manual-win',
          'Windows (PowerShell)',
          `Invoke-WebRequest -Uri https://raw.githubusercontent.com/ragilhadi/cutl/master/install-from-release.ps1 -OutFile install.ps1
.\\install.ps1`,
        )}
      </div>

      <div id="tab-source" role="tabpanel" aria-labelledby="cli-tab-source" class="tab-content" hidden>
        <p class="cli-note">Requires <a href="https://bun.sh" target="_blank" rel="noopener noreferrer">Bun</a> 1.4 or newer.</p>
        ${codeBlock(
          'source',
          'Build from source',
          `git clone https://github.com/ragilhadi/cutl.git
cd cutl
bun install --frozen-lockfile
bash install.sh`,
        )}
      </div>

      <div id="tab-config" role="tabpanel" aria-labelledby="cli-tab-config" class="tab-content" hidden>
        ${codeBlock('cfg-server', 'Custom server', 'export CUTL_SERVER="https://your-cutl-instance.com"')}
        ${codeBlock('cfg-token', 'Optional authentication', 'export CUTL_TOKEN="your-auth-token"')}
        <p class="cli-note">The CLI defaults to cutl.my.id. Set environment variables in your shell profile to persist them.</p>
      </div>

      <div id="tab-usage" role="tabpanel" aria-labelledby="cli-tab-usage" class="tab-content" hidden>
        ${codeBlock(
          'usage',
          'Example commands',
          `# Basic usage
cutl https://example.com

# Custom expiration
cutl https://example.com --ttl 3d

# Custom code
cutl https://example.com --code mylink

# Both options
cutl https://example.com --code docs --ttl 7d`,
        )}
      </div>
      <p class="sr-only" id="cli-copy-status" role="status"></p>
    </div>
  `

  const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
  const panels = container.querySelectorAll<HTMLElement>('[role="tabpanel"]')

  function activateTab(tab: HTMLButtonElement): void {
    tabs.forEach((button) => {
      const active = button === tab
      button.setAttribute('aria-selected', String(active))
      button.tabIndex = active ? 0 : -1
    })
    panels.forEach((panel) => {
      panel.hidden = panel.id !== tab.getAttribute('aria-controls')
    })
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activateTab(tab))
    tab.addEventListener('keydown', (event) => {
      let nextIndex: number
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length
      else if (event.key === 'ArrowLeft') nextIndex = (index + tabs.length - 1) % tabs.length
      else if (event.key === 'Home') nextIndex = 0
      else if (event.key === 'End') nextIndex = tabs.length - 1
      else return
      event.preventDefault()
      const next = tabs[nextIndex]
      if (next) {
        activateTab(next)
        next.focus()
      }
    })
  })

  const copyStatus = container.querySelector<HTMLElement>('#cli-copy-status')
  container.querySelectorAll<HTMLButtonElement>('button[data-copy]').forEach((button) => {
    let resetTimer: ReturnType<typeof setTimeout> | undefined
    button.addEventListener('click', async () => {
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      const code = container.querySelector<HTMLElement>(`#${button.dataset.copy}`)
      if (!code) return
      try {
        await copyToClipboard(code.textContent ?? '')
        button.textContent = 'Copied!'
        if (copyStatus) copyStatus.textContent = 'Command copied to clipboard.'
      } catch {
        button.textContent = 'Copy manually'
        if (copyStatus)
          copyStatus.textContent = 'Clipboard unavailable. Select the command to copy it.'
      }
      resetTimer = setTimeout(() => {
        button.textContent = 'Copy'
      }, 2000)
    })
  })
}
