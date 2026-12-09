# ==============================================================================
# MESUM PORTFOLIO — HARDENED MULTI-STAGE DOCKERFILE
# Strips development tooling and lifecycle scripts; unprivileged runtime
# ==============================================================================
FROM node:20-alpine AS builder
WORKDIR /app

COPY backend/package.json ./backend/
RUN cd backend && npm install --omit=dev --ignore-scripts

FROM node:20-alpine AS runtime
WORKDIR /app

# Unprivileged system user
RUN addgroup -S mesum && adduser -S mesum -G mesum

COPY --from=builder /app/backend/node_modules ./backend/node_modules
COPY backend/package.json ./backend/
COPY backend/src ./backend/src
COPY public ./public

RUN chown -R mesum:mesum /app
USER mesum

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/v1/health || exit 1

CMD ["node", "backend/src/server.mjs"]
