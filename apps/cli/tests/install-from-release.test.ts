import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const installer = fileURLToPath(new URL('../../../install-from-release.sh', import.meta.url))
const os = process.platform === 'darwin' ? 'darwin' : 'linux'
const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
const platform = `${os}-${arch}`
const supported =
  ['linux', 'darwin'].includes(process.platform) &&
  ['x64', 'arm64'].includes(process.arch) &&
  ['bash', 'tar', 'xz'].every((command) => Bun.which(command) !== null)

const installerSuite = supported ? describe : describe.skip

installerSuite('release installer archive compatibility', () => {
  let root: string
  const binary = '#!/bin/sh\necho cutl-installer-fixture\n'

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'cutl-release-installer-'))
    mkdirSync(join(root, 'bin'))
    mkdirSync(join(root, 'assets'))
    writeFileSync(join(root, 'cutl'), binary, { mode: 0o755 })

    for (const [extension, flag] of [
      ['xz', '-cJf'],
      ['gz', '-czf'],
    ] as const) {
      const name = `cutl-${platform}.tar.${extension}`
      const path = join(root, 'assets', name)
      const result = Bun.spawnSync(['tar', flag, path, '-C', root, 'cutl'])
      if (result.exitCode !== 0) throw new Error(result.stderr.toString())
      const checksum = createHash('sha256').update(readFileSync(path)).digest('hex')
      writeFileSync(`${path}.sha256`, `${checksum}  ${name}\n`)
    }

    const curl = join(root, 'bin', 'curl')
    writeFileSync(
      curl,
      `#!/usr/bin/env bash
set -e
output=""
write_status=false
url=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) output="$2"; shift 2 ;;
    -w) write_status=true; shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
echo "$url" >> "$CUTL_TEST_LOG"
if [[ "$url" == */releases/latest ]]; then
  echo '{"tag_name":"v2.0.1"}'
  exit 0
fi
name="${'$'}{url##*/}"
status=200
if [[ "$CUTL_TEST_MODE" == legacy && "$name" == *.tar.xz ]]; then
  status=404
elif [[ "$CUTL_TEST_MODE" == unavailable && "$name" == *.tar.xz ]]; then
  status=503
elif [[ "$CUTL_TEST_MODE" == missing-checksum && "$name" == *.sha256 ]]; then
  status=404
fi
if $write_status; then printf '%s' "$status"; fi
if [ "$status" != 200 ]; then exit 22; fi
if [[ "$CUTL_TEST_MODE" == corrupt && "$name" == *.sha256 ]]; then
  printf '%064d  %s\\n' 0 "$name" > "$output"
else
  cp "$CUTL_TEST_ASSETS/$name" "$output"
fi
`,
    )
    chmodSync(curl, 0o755)
  })

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true })
  })

  function install(mode: string) {
    const dest = join(root, `installed-${mode}`)
    const log = join(root, `${mode}.log`)
    const result = Bun.spawnSync(['bash', installer], {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${join(root, 'bin')}:${process.env.PATH ?? ''}`,
        INSTALL_DIR: dest,
        CUTL_TEST_ASSETS: join(root, 'assets'),
        CUTL_TEST_MODE: mode,
        CUTL_TEST_LOG: log,
      },
    })
    return { result, installed: join(dest, 'cutl'), requests: readFileSync(log, 'utf8') }
  }

  test('prefers XZ and verifies the archive checksum', () => {
    const { result, installed, requests } = install('xz')
    expect(result.exitCode).toBe(0)
    expect(readFileSync(installed, 'utf8')).toBe(binary)
    expect(requests).toContain('.tar.xz.sha256')
    expect(requests).not.toContain('.tar.gz')
  })

  test('falls back to gzip when the XZ asset is absent', () => {
    const { result, installed, requests } = install('legacy')
    expect(result.exitCode).toBe(0)
    expect(readFileSync(installed, 'utf8')).toBe(binary)
    expect(requests).toContain('.tar.xz')
    expect(requests).toContain('.tar.gz.sha256')
  })

  for (const mode of ['unavailable', 'corrupt', 'missing-checksum']) {
    test(`rejects ${mode} without falling back to gzip`, () => {
      const { result, installed, requests } = install(mode)
      expect(result.exitCode).not.toBe(0)
      expect(requests).not.toContain('.tar.gz')
      expect(() => readFileSync(installed)).toThrow()
    })
  }
})
