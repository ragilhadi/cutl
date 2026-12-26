/**
 * Builds the Chrome MV3 extension into apps/extension/dist.
 *
 * - Bundles TS entrypoints locally with Bun.build (no remote code).
 * - Copies HTML/CSS/manifest/icons and verifies required files exist.
 * - Injects the release version from the repository version file.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { $ } from 'bun'

const root = new URL('..', import.meta.url).pathname
const dist = join(root, 'dist')
const watch = process.argv.includes('--watch')

function readVersion(): string {
  const candidates = [join(root, '../../version/version'), join(root, 'version')]
  for (const candidate of candidates) {
    try {
      const raw = readFileSync(candidate, 'utf8').trim().replace(/^v/, '')
      if (raw) return raw
    } catch {}
  }
  throw new Error('Could not determine version: version/version not found')
}

rmSync(dist, { recursive: true, force: true })
mkdirSync(join(dist, 'popup'), { recursive: true })
mkdirSync(join(dist, 'options'), { recursive: true })
mkdirSync(join(dist, 'icons'), { recursive: true })

const version = readVersion()
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8')) as Record<
  string,
  unknown
>
if (manifest.version === '__VERSION__') manifest.version = version
// A divergent manifest version would break release automation: fail loudly.
if (manifest.version !== version) {
  throw new Error(`manifest version ${manifest.version} does not match release version ${version}`)
}

const entries = [
  { entry: join(root, 'src/popup/index.ts'), out: 'popup/index.js' },
  { entry: join(root, 'src/options/index.ts'), out: 'options/index.js' },
]

await Bun.build({
  entrypoints: entries.map((e) => e.entry),
  outdir: dist,
  target: 'browser',
  minify: true,
  splitting: false,
  // popup/index.ts -> dist/popup/index.js, options/index.ts -> dist/options/index.js
  naming: '[dir]/[name].[ext]',
})

// Static assets
copyFileSync(join(root, 'src/popup/index.html'), join(dist, 'popup/index.html'))
copyFileSync(join(root, 'src/popup/style.css'), join(dist, 'popup/style.css'))
copyFileSync(join(root, 'src/options/index.html'), join(dist, 'options/index.html'))
copyFileSync(join(root, 'src/options/style.css'), join(dist, 'options/style.css'))
for (const size of [16, 32, 48, 128]) {
  const icon = join(root, `icons/${size}.png`)
  if (!existsSync(icon)) throw new Error(`Missing icon: ${icon}`)
  copyFileSync(icon, join(dist, `icons/${size}.png`))
}

// Manifest without secrets and without broad permissions assertions
for (const file of ['permissions', 'optional_host_permissions']) {
  const list = manifest[file]
  if (Array.isArray(list) && list.includes('<all_urls>')) {
    throw new Error('manifest must not request <all_urls>')
  }
}
await Bun.write(join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2))

// Verify every referenced file exists in dist
const required = [
  'manifest.json',
  'popup/index.html',
  'popup/index.js',
  'popup/style.css',
  'options/index.html',
  'options/index.js',
  'options/style.css',
  'icons/16.png',
  'icons/32.png',
  'icons/48.png',
  'icons/128.png',
]
for (const file of required) {
  if (!existsSync(join(dist, file))) {
    throw new Error(`Build incomplete: missing ${file}`)
  }
}

console.log(`Extension built into dist (v${version}). Load unpacked via chrome://extensions.`)
if (watch) {
  await $`echo watch mode: rerun 'bun run dev' after source changes`.quiet()
}
