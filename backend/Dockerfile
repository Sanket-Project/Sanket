# syntax=docker/dockerfile:1.7
# ── PRISMA Backend API (FastAPI) ────────────────────────────────────────────
# Multi-stage: builder installs deps into a venv that the runtime stage copies.

ARG PYTHON_VERSION=3.12-slim-bookworm

FROM python:${PYTHON_VERSION} AS builder
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build
# Reproducible install: resolve from the committed uv.lock (pinned, hashed)
# rather than re-resolving floating ">=" constraints at build time. A drifted
# lock fails the build (`--frozen`) instead of silently shipping new versions.
COPY pyproject.toml uv.lock ./
RUN pip install --no-cache-dir uv==0.10.11 \
 && python -m venv /opt/venv \
 && UV_PROJECT_ENVIRONMENT=/opt/venv \
    uv sync --frozen --no-dev --extra signals --no-install-project

# ── runtime ─────────────────────────────────────────────────────────────────
FROM python:${PYTHON_VERSION} AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    APP_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    curl \
    tini \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -r prisma && useradd -r -g prisma -d /app -s /sbin/nologin prisma

COPY --from=builder /opt/venv /opt/venv

WORKDIR /app
COPY app ./app
COPY ml/prisma_ml ./prisma_ml
COPY sql ./sql
COPY alembic.ini ./
COPY alembic ./alembic
RUN chown -R prisma:prisma /app

USER prisma
EXPOSE 8000

HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://localhost:8000/health || exit 1

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1 --proxy-headers --forwarded-allow-ips '*'"]
