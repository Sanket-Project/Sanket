# syntax=docker/dockerfile:1.7
# ── SANKET Frontend (Vite + React) ──────────────────────────────────────────
# Build with Node, serve with nginx alpine.

ARG NODE_IMAGE=node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM ${NODE_IMAGE} AS builder
WORKDIR /app
ARG VITE_API_BASE_URL=/api/v1
ARG VITE_ML_API_BASE_URL=/ml
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_APP_ID
ARG VITE_SENTRY_DSN
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_ML_API_BASE_URL=${VITE_ML_API_BASE_URL}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ── runtime ─────────────────────────────────────────────────────────────────
FROM nginx:1.27-alpine@sha256:65645c7bb6a0661892a8b03b89d0743208a18dd2f3f17a54ef4b76fb8e2f2a10 AS runtime
RUN apk add --no-cache curl tini && \
    addgroup -S -g 1000 sanket && adduser -S -u 1000 -G sanket sanket

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Drop nginx PID dir permissions for non-root operation
RUN chown -R sanket:sanket /var/cache/nginx /var/log/nginx /etc/nginx/conf.d && \
    touch /var/run/nginx.pid && chown sanket:sanket /var/run/nginx.pid && \
    sed -i 's/user  nginx;/user  sanket;/' /etc/nginx/nginx.conf

USER sanket
EXPOSE 8080

HEALTHCHECK --interval=20s --timeout=4s --start-period=5s --retries=3 \
    CMD curl -fsS http://localhost:8080/healthz || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["nginx", "-g", "daemon off;"]
