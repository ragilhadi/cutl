import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'

function searchMetadata(siteOrigin: string): Plugin {
  // Only canonical public pages belong in the sitemap. User-generated links
  // are temporary and may contain private information.
  const files = {
    '/robots.txt': {
      contentType: 'text/plain; charset=utf-8',
      source: [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        'Disallow: /shorten$',
        'Disallow: /health$',
        'Disallow: /ready$',
        'Disallow: /openapi$',
        'Disallow: /openapi/',
        '',
        `Sitemap: ${siteOrigin}/sitemap.xml`,
        '',
      ].join('\n'),
    },
    '/sitemap.xml': {
      contentType: 'application/xml; charset=utf-8',
      source: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${siteOrigin}/</loc>
  </url>
</urlset>
`,
    },
  }

  return {
    name: 'cutl-search-metadata',
    transformIndexHtml: (html) => html.replaceAll('__CUTL_SITE_ORIGIN__', siteOrigin),
    generateBundle() {
      for (const [url, file] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName: url.slice(1), source: file.source })
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0]
        const file = url === '/robots.txt' || url === '/sitemap.xml' ? files[url] : undefined
        if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) return next()
        res.setHeader('Content-Type', file.contentType)
        res.end(req.method === 'HEAD' ? undefined : file.source)
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_SITE_URL')
  const site = new URL(env.VITE_SITE_URL || 'https://cutl.my.id')
  if (
    !['https:', 'http:'].includes(site.protocol) ||
    site.username ||
    site.password ||
    site.pathname !== '/' ||
    site.search ||
    site.hash ||
    /[<>&"']/.test(site.origin)
  ) {
    throw new Error('VITE_SITE_URL must be an HTTP(S) origin')
  }

  return {
    plugins: [tailwindcss(), searchMetadata(site.origin)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 3234,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      minify: 'esbuild',
      sourcemap: false,
    },
  }
})
