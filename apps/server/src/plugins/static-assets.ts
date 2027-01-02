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
  '.xml': 'application/xml; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

/** Public root files use dotted names that cannot collide with valid short codes. */
export const WEB_PUBLIC_FILES = [
  '/robots.txt',
  '/sitemap.xml',
  '/favicon.ico',
  '/favicon.svg',
  '/favicon.png',
  '/apple-touch-icon.png',
  '/social-preview.png',
] as const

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
const PUBLIC_CACHE = 'public, max-age=3600'

function contentTypeFor(path: string): string {
  return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * Serves the bundled web UI: index.html at "/" and hashed assets under
 * "/assets/" and explicitly allowed public root files.
 */
export async function serveStatic(
  assets: StaticAssets,
  path: string,
  head = false,
): Promise<Response> {
  if (path === '/' || path === '/index.html') {
    const file = Bun.file(assets.indexFile)
    if (await file.exists()) {
      return new Response(head ? null : file, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': NO_STORE },
      })
    }
  } else if (path.startsWith('/assets/') || WEB_PUBLIC_FILES.some((file) => file === path)) {
    const rel = path.slice(1)
    // Route traversal guard: matched paths must exist verbatim in the scan.
    if (assets.files.has(rel.replaceAll('\\', '/'))) {
      const file = Bun.file(join(assets.root, rel))
      return new Response(head ? null : file, {
        headers: {
          'content-type': contentTypeFor(rel),
          'cache-control': path.startsWith('/assets/') ? IMMUTABLE : PUBLIC_CACHE,
        },
      })
    }
  }
  return new Response(head ? null : JSON.stringify({ error: 'Short link not found' }), {
    status: 404,
    headers: { 'content-type': 'application/json', 'cache-control': NO_STORE },
  })
}
