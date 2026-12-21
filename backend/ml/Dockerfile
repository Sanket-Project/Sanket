# syntax=docker/dockerfile:1.7
# ── SANKET ML Inference Service ─────────────────────────────────────────────
# Heavy: pulls torch, transformers, Chronos-2, ortools.
# The deployment uses the CPU wheel at the same release as the project lock.

ARG PYTHON_VERSION=3.12-slim-bookworm@sha256:8a7e7cc04fd3e2bd787f7f24e22d5d119aa590d429b50c95dfe12b3abe52f48b

FROM python:${PYTHON_VERSION} AS builder
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential gcc g++ gfortran \
    libpq-dev libomp-dev \
    cmake git curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build
COPY pyproject.toml uv.lock requirements-uv.txt ./
COPY benchmarks/requirements-timestral.txt ./requirements-timestral.txt
ARG TARGETARCH
ARG INSTALL_TIMESTRAL=false
RUN pip install --no-cache-dir --require-hashes -r requirements-uv.txt \
 && python -m venv /opt/venv \
 && uv lock --check \
 && uv export --frozen --no-dev --no-emit-project --no-emit-package torch \
      --prune cuda-bindings --prune cuda-toolkit --prune nvidia-cublas \
      --prune nvidia-cudnn-cu13 --prune nvidia-cusparselt-cu13 --prune nvidia-nccl-cu13 \
      --prune nvidia-nvshmem-cu13 --prune triton --output-file /tmp/requirements.txt >/dev/null \
 && case "${TARGETARCH}" in \
      amd64) cpu_arch=x86_64; cpu_hash=ae4bb28409f5370852bd71af221066236c38d647f780d9b0a7240c330a9c12df ;; \
      arm64) cpu_arch=aarch64; cpu_hash=d1620bc7bcf8087f3e48821b5db994a03e32ddb083d58c000b8e032f8a6e2d15 ;; \
      *) echo "Unsupported CPU architecture"; exit 1 ;; \
    esac \
 && python -c 'import tomllib; lock=tomllib.load(open("uv.lock","rb")); assert [p["version"] for p in lock["package"] if p["name"]=="torch"] == ["2.12.1"], "Update the pinned CPU wheel with the ML lock"' \
 && printf 'torch @ https://download-r2.pytorch.org/whl/cpu/torch-2.12.1%%2Bcpu-cp312-cp312-manylinux_2_28_%s.whl --hash=sha256:%s\n' "$cpu_arch" "$cpu_hash" >> /tmp/requirements.txt \
 && uv pip sync --python /opt/venv/bin/python --require-hashes /tmp/requirements.txt \
 && case "${INSTALL_TIMESTRAL}" in \
      true) uv pip install --python /opt/venv/bin/python --no-deps --no-build-isolation --require-hashes -r requirements-timestral.txt ;; \
      false) ;; \
      *) echo "INSTALL_TIMESTRAL must be true or false"; exit 1 ;; \
    esac \
 && uv pip check --python /opt/venv/bin/python

# Pre-warm Hugging Face cache so the image ships with Chronos weights
ARG CHRONOS_REVISION=29ec3766d36d6f73f0696f85560a422f50e8498c
ENV HF_HOME=/opt/hf-cache
RUN /opt/venv/bin/python -c "from huggingface_hub import snapshot_download; \
    snapshot_download('amazon/chronos-2', revision='${CHRONOS_REVISION}', cache_dir='/opt/hf-cache/hub')"
COPY sanket_ml/models/foundation/timestral.py ./timestral_pins.py
RUN if [ "${INSTALL_TIMESTRAL}" = true ]; then \
      /opt/venv/bin/python -c 'from huggingface_hub import snapshot_download; from timestral_pins import TIMESTRAL_CHECKPOINTS; [snapshot_download(repo, revision=rev) for repo, rev in TIMESTRAL_CHECKPOINTS.values()]'; \
    fi

# ── runtime ─────────────────────────────────────────────────────────────────
FROM python:${PYTHON_VERSION} AS runtime
ARG GIT_SHA=unknown
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    HF_HOME=/opt/hf-cache \
    HF_HUB_OFFLINE=1 \
    GIT_SHA=${GIT_SHA} \
    OMP_NUM_THREADS=4 \
    MKL_NUM_THREADS=4

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 libgomp1 \
    curl tini \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 1000 sanket && useradd -u 1000 -g sanket -d /app -s /sbin/nologin sanket

COPY --from=builder /opt/venv /opt/venv
COPY --from=builder /opt/hf-cache /opt/hf-cache

WORKDIR /app
COPY sanket_ml ./sanket_ml
COPY scripts ./scripts
RUN mkdir -p /app/artifacts /app/mlruns \
 && chown -R sanket:sanket /app /opt/hf-cache

USER sanket
EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=8s --start-period=600s --retries=3 \
    CMD curl -fsS http://localhost:${PORT:-8001}/ready || exit 1

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "-c", "exec uvicorn sanket_ml.inference.api:app --host 0.0.0.0 --port ${PORT:-8001}"]
