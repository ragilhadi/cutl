import { readdirSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

export interface StaticAssets {
  /** Absolute directory of built web assets. */
  root: string
  indexFile: string
  /** Relative paths under the root, e.g. "assets/index-a1b2.js". */
  files: Set<string>
}

export function loadStaticAssets(root: string): StaticAssets | null {
  let resolved: string
  try {
    resolved = resolve(root)
    const stat = statSync(resolved)
    if (!stat.isDirectory()) return null
  } catch {
    return null
  }
  const files = new Set<string>()
  try {
    collectFiles(resolved, resolved, files)
  } catch {
    return null
  }
  if (!files.has('index.html')) return null
  return { root: resolved, indexFile: join(resolved, 'index.html'), files }
}

function collectFiles(base: string, dir: string, out: Set<string>): void {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      collectFiles(base, full, out)
    } else if (stat.isFile()) {
      out.add(relativePosix(base, full))
    }
  }
}

function relativePosix(base: string, full: string): string {
  return full
    .slice(base.length)
    .replace(/^[\\/]/, '')
    .replaceAll('\\', '/')
}

const NO_STORE = 'no-store'
const IMMUTABLE = 'public, max-age=86400'

function contentTypeFor(path: string): string {
  return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * Serves the bundled web UI: index.html at "/" and hashed assets under
 * "/assets/". No catch-all fallback that could shadow short links.
 */
export async function serveStatic(assets: StaticAssets, path: string): Promise<Response> {
  if (path === '/' || path === '/index.html') {
    const file = Bun.file(assets.indexFile)
    if (await file.exists()) {
      return new Response(file, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': NO_STORE },
      })
    }
  } else if (path.startsWith('/assets/')) {
    const rel = path.slice('/assets/'.length)
    // Route traversal guard: matched paths must exist verbatim in the scan.
    if (assets.files.has(rel.replaceAll('\\', '/'))) {
      const file = Bun.file(join(assets.root, rel))
      return new Response(file, {
        headers: { 'content-type': contentTypeFor(rel), 'cache-control': IMMUTABLE },
      })
    }
  }
  return new Response(JSON.stringify({ error: 'Short link not found' }), {
    status: 404,
    headers: { 'content-type': 'application/json', 'cache-control': NO_STORE },
  })
}
