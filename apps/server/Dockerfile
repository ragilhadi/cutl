# Stage 1: Build the web assets and install dependencies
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
COPY apps/server apps/server
COPY apps/web apps/web
COPY apps/cli apps/cli
COPY packages/shared packages/shared
COPY version version
RUN bun run web:build

# Stage 2: Minimal runtime image
FROM oven/bun:1.4.4-slim

WORKDIR /app

ENV NODE_ENV=production
ENV WEB_DIST=/app/web-dist

# Non-root user
RUN useradd --create-home --uid 1000 cutl || true

# Runtime dependencies only: bun plus the built assets and server sources
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=builder /app/apps/web/dist ./web-dist
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/server/src ./apps/server/src
COPY --from=builder /app/apps/server/package.json ./apps/server/package.json
COPY --from=builder /app/package.json ./package.json
COPY version version

USER cutl

EXPOSE 3000

# Health check uses Bun fetch (no wget in slim image)
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD bun -e "fetch('http://127.0.0.1:' + (Bun.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# exec-form entrypoint so signals reach the process
ENTRYPOINT ["bun", "run", "--cwd", "apps/server", "start"]
