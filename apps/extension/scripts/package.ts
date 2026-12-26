/**
 * Packages the extension build into a release artifact:
 * cutl-chrome-extension-<version>.zip + SHA256 checksum sidecar.
 * manifest.json sits at the archive root, not nested under dist.
 */

import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { $ } from 'bun'

const root = new URL('..', import.meta.url).pathname
const repoRoot = resolve(root, '../..')
const dist = join(root, 'dist')

if (!existsSync(join(dist, 'manifest.json'))) {
  throw new Error('dist not built — run `bun run extension:build` first')
}

const version = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8')).version as string
const artifact = `cutl-chrome-extension-${version}.zip`
const artifactPath = join(repoRoot, artifact)

rmSync(artifactPath, { force: true })
// Manifest stays at the archive root, ready for extraction or store submission.
if (Bun.which('zip')) {
  await $`cd ${dist} && zip -q -r -X ${artifactPath} .`
} else if (Bun.which('python3')) {
  await $`cd ${dist} && python3 -m zipfile -c ${artifactPath} manifest.json popup options icons`
} else {
  throw new Error('Packaging requires zip or Python 3')
}

const archive = await Bun.file(artifactPath).bytes()
const hash = new Bun.CryptoHasher('sha256')
hash.update(new Uint8Array(archive))
const digest = hash.digest('hex')

// Standard sha256sum format: "<hash>  <filename>"
await Bun.write(join(repoRoot, `${artifact}.sha256`), `${digest}  ${artifact}\n`)

console.log(`Packaged ${artifact} (${archive.length} bytes), sha256 ${digest}`)
