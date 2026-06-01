# syntax=docker/dockerfile:1.7
# ── PRISMA Frontend (Vite + React) ──────────────────────────────────────────
# Build with Node, serve with nginx alpine.

FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund

FROM node:20-alpine AS builder
WORKDIR /app
ARG VITE_API_BASE_URL=/api/v1
ARG VITE_ML_API_BASE_URL=/ml
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_ML_API_BASE_URL=${VITE_ML_API_BASE_URL}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ── runtime ─────────────────────────────────────────────────────────────────
FROM nginx:1.27-alpine AS runtime
RUN apk add --no-cache curl tini && \
    addgroup -S prisma && adduser -S -G prisma prisma

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Drop nginx PID dir permissions for non-root operation
RUN chown -R prisma:prisma /var/cache/nginx /var/log/nginx /etc/nginx/conf.d && \
    touch /var/run/nginx.pid && chown prisma:prisma /var/run/nginx.pid && \
    sed -i 's/user  nginx;/user  prisma;/' /etc/nginx/nginx.conf

USER prisma
EXPOSE 8080

HEALTHCHECK --interval=20s --timeout=4s --start-period=5s --retries=3 \
    CMD curl -fsS http://localhost:8080/healthz || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["nginx", "-g", "daemon off;"]
