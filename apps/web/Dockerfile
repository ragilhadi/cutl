# Build stage
FROM oven/bun:1.4.4-alpine AS builder
WORKDIR /app

# Run from the repository root so workspace dependencies are available.
COPY package.json bun.lock tsconfig.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/cli/package.json apps/cli/
COPY apps/extension/package.json apps/extension/
COPY packages/shared/package.json packages/shared/

# Install dependencies
RUN bun install --frozen-lockfile

# Copy source files
COPY apps/web apps/web
COPY packages/shared packages/shared
ARG VITE_API_BASE_URL=https://cutl.my.id
ARG VITE_SITE_URL=https://cutl.my.id
RUN VITE_API_BASE_URL="$VITE_API_BASE_URL" VITE_SITE_URL="$VITE_SITE_URL" bun run web:build

# Production stage - serve with Node.js
FROM node:26-alpine

WORKDIR /app

# Install 'serve' package for serving static files
RUN npm install -g serve

# Copy built files from builder stage
COPY --from=builder /app/apps/web/dist ./dist

# Expose port
EXPOSE 3234

# Serve the static files
CMD ["serve", "dist", "-l", "3234"]
