# Stage 1: Build the server bundle and web assets
FROM oven/bun:1.4.4-alpine AS builder

WORKDIR /app

# Install dependencies first for better layer caching
COPY package.json bun.lock ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/cli/package.json apps/cli/
COPY apps/extension/package.json apps/extension/
COPY packages/shared/package.json packages/shared/
RUN bun install --frozen-lockfile

# Copy sources and build the web bundle
COPY tsconfig.json ./
COPY apps/server apps/server
COPY apps/web apps/web
COPY apps/cli apps/cli
COPY packages/shared packages/shared
COPY version version
ARG VITE_SITE_URL=https://cutl.my.id
RUN VITE_API_BASE_URL=same-origin VITE_SITE_URL="$VITE_SITE_URL" bun run web:build
RUN bun run --cwd apps/server bundle

# Stage 2: Only the Bun runtime and bundled application
FROM oven/bun:1.4.4-alpine AS runtime

WORKDIR /app

# Apply current Alpine security updates to the shipped runtime.
RUN apk upgrade --no-cache

ENV NODE_ENV=production
ENV WEB_DIST=/app/web-dist

# Keep build tools and workspace dependencies out of the runtime image.
COPY --from=builder /app/apps/server/dist/server.js ./server.js
COPY --from=builder /app/apps/web/dist ./web-dist
COPY version version

USER bun

EXPOSE 3000

# Health check uses Bun fetch without additional tools.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD bun -e "fetch('http://127.0.0.1:' + (Bun.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# exec-form entrypoint so signals reach the process
ENTRYPOINT ["bun", "/app/server.js"]
