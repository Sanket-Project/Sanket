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
# Alpine's maintained nginx package gets security backports directly via apk
# (official nginx:*-alpine images lag behind Alpine CVE fixes).
FROM alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2 AS runtime
RUN apk upgrade --no-cache && apk add --no-cache nginx curl tini && \
    addgroup -S -g 1000 sanket && adduser -S -u 1000 -G sanket sanket

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/http.d/default.conf

# Prepare non-root runtime dirs and stream logs to stdout/stderr.
# Drop `user nginx;` directive (no-op when already running as non-root sanket).
RUN mkdir -p /var/lib/nginx/tmp /run/nginx /var/log/nginx && \
    chown -R sanket:sanket /var/lib/nginx /var/log/nginx /run/nginx /etc/nginx/http.d && \
    ln -sf /dev/stdout /var/log/nginx/access.log && \
    ln -sf /dev/stderr /var/log/nginx/error.log && \
    sed -i 's/^user nginx;/# user nginx;/' /etc/nginx/nginx.conf && \
    sed -i 's|^http {|pid /run/nginx/nginx.pid;\nhttp {|' /etc/nginx/nginx.conf

USER sanket
EXPOSE 8080

HEALTHCHECK --interval=20s --timeout=4s --start-period=5s --retries=3 \
    CMD curl -fsS http://localhost:8080/healthz || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["nginx", "-g", "daemon off;"]
