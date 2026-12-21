from __future__ import annotations

import os
import hashlib
import re
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

CHRONOS_REVISION = "29ec3766d36d6f73f0696f85560a422f50e8498c"


def _default_hf_cache_dir() -> Path:
    if explicit := os.environ.get("HF_HUB_CACHE"):
        return Path(explicit)
    home = Path(os.environ.get("HF_HOME", str(Path.home() / ".cache/huggingface")))
    return home / "hub"


_PUBLISHED_SECRET_SHA256 = frozenset(
    {
        "742e38577871f5cf05bf5b2811482649914af8bea0189162cb82dd42d37d68f9",
        "1aa777640a613d7d27226b8b60fc8d05c5e1749bb5d051d6ce480f3972cb57a3",
        "db776e9ca65894fc84f7fbd966709c654c095eaa4062a8a62b1fb91cc589cf63",
        "31afd13fa963985c53ac8308badf22f59a697cbea353e607027de39cff777e32",
    }
)


class MLSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        env_prefix="ML_",
    )

    # ── Service-to-service auth ──────────────────────────────────────────────
    # The inference API is internal-only and must never be reached directly by a
    # browser: every request body carries a tenant_id that is pushed into the RLS
    # GUC, so an unauthenticated caller could read any tenant's data. The trusted
    # SANKET backend presents this shared secret as `Authorization: Bearer ...`.
    # `require_auth` defaults True; it may be disabled only for isolated local
    # runs (ML_REQUIRE_AUTH=false) where the port is not exposed.
    service_token: str | None = Field(default=None, repr=False)  # ML_SERVICE_TOKEN
    metrics_token: str | None = Field(default=None, repr=False)
    require_auth: bool = Field(default=True)  # ML_REQUIRE_AUTH

    # ── Error tracking ───────────────────────────────────────────────────────
    # Any Sentry-compatible service; off unless set. See error_tracking.py.
    sentry_dsn: SecretStr | None = None  # ML_SENTRY_DSN
    environment: Literal["development", "staging", "production"] = "development"  # ML_ENVIRONMENT

    # Database (sync URL for pandas/SQLAlchemy)
    db_pool_size: int = Field(default=3, ge=1, le=50)
    db_max_overflow: int = Field(default=2, ge=0, le=50)
    database_url: str = Field(default="postgresql://sanket_app:changeme@localhost:5432/sanket")
    database_async_url: str = Field(
        default="postgresql+asyncpg://sanket_app:changeme@localhost:5432/sanket"
    )

    # Artifact storage
    artifact_root: Path = Field(default=Path("artifacts"))
    artifact_signing_key: SecretStr | None = Field(default=None, min_length=32)
    tenant_hybrid_enabled: bool = False
    tenant_hybrid_timestral_enabled: bool = False
    tenant_hybrid_max_age_days: int = Field(default=42, ge=7, le=180)
    release_redis_url: SecretStr | None = None
    model_registry_uri: str = Field(default="file:./mlruns")
    experiment_name: str = "sanket-forecasting"

    # Training
    default_horizon_weeks: int = 26
    default_history_weeks: int = 156
    default_freq: Literal["D", "W", "M"] = "W"
    train_test_gap_weeks: int = 0
    cv_n_splits: int = 5
    random_seed: int = 42

    # Compute
    device: Literal["cpu", "cuda", "mps", "auto"] = "auto"
    n_jobs: int = -1
    torch_num_threads: int = 4

    # Serving uses Chronos-2, with an immutable checkpoint revision.
    chronos_repo: Literal["amazon/chronos-2"] = "amazon/chronos-2"
    chronos_revision: str = CHRONOS_REVISION

    @model_validator(mode="after")
    def validate_chronos_revision(self):
        if self.environment == "production" and not (self.metrics_token or "").strip():
            raise ValueError("ML_METRICS_TOKEN required in production")
        if self.environment == "production":
            if not self.require_auth:
                raise ValueError("ML_REQUIRE_AUTH must be enabled in production")
            if "changeme" in self.database_url.lower():
                raise ValueError("Set a private ML_DATABASE_URL")
            async_url = (getattr(self, "database_async_url", "") or "").lower()
            if async_url and "changeme" in async_url:
                raise ValueError("Set a private ML_DATABASE_ASYNC_URL")
            token = (self.service_token or "").strip()
            if (
                len(token) < 32
                or len(set(token)) < 8
                or hashlib.sha256(token.encode()).hexdigest() in _PUBLISHED_SECRET_SHA256
            ):
                raise ValueError("Use a fresh random ML_SERVICE_TOKEN")
            if (self.metrics_token or "").strip() == token:
                raise ValueError("ML_METRICS_TOKEN must differ from ML_SERVICE_TOKEN")
            signing_key = (getattr(self, "artifact_signing_key", "") or "").strip()
            if signing_key and (
                len(signing_key) < 32
                or len(set(signing_key)) < 8
                or hashlib.sha256(signing_key.encode()).hexdigest() in _PUBLISHED_SECRET_SHA256
            ):
                raise ValueError("Use a fresh random ML_ARTIFACT_SIGNING_KEY")
        if not self.chronos_revision:
            self.chronos_revision = CHRONOS_REVISION
        if not re.fullmatch(r"[0-9a-f]{40}", self.chronos_revision):
            raise ValueError("chronos_revision must be an immutable 40-character model commit")
        return self

    hf_cache_dir: Path = Field(default_factory=_default_hf_cache_dir)

    # Distributed training
    use_ray: bool = False
    ray_address: str | None = None

    # Drift monitoring
    drift_alert_psi_threshold: float = 0.2
    drift_alert_kl_threshold: float = 0.1

    # Censored-demand (stockout) correction — unconstrains lost sales before
    # training so the models don't learn that a stockout means demand collapsed.
    censoring_enabled: bool = True
    censoring_availability_threshold: float = 0.5  # in-stock fraction below this = OOS
    censoring_heuristic_when_missing: bool = False  # unknown availability is not a stockout
    censoring_local_window: int = 8  # periods for local demand estimate
    censoring_seasonal_period: int = 52  # weeks per cycle for seasonal index
    censoring_min_history: int = 12  # skip series shorter than this

    # Zero-shot fallback (used when no trained artifacts exist for a tenant)
    chronos_preload_on_startup: bool = True
    zero_shot_default_context_weeks: int = 104
    zero_shot_min_observations: int = 8
    #: Chronos-2 only: let the series of one request (one tenant) inform each
    #: other's forecast. Never mixes tenants: a request carries one tenant.
    zero_shot_cross_learning: bool = True
    # Guard on total series; batches below bound memory per prediction call.
    zero_shot_max_series: int = 30000
    zero_shot_batch_size: int = 256
    #: A live forecast starts this week. When sales history ends earlier the
    #: model forecasts through the missing weeks first, up to this many; older
    #: history is refused rather than projected that far.
    max_history_gap_weeks: int = 26
    #: Hybrid only: a SKU with no sales is estimated from similar SKUs when at
    #: least this many of them have a forecast.
    comparable_min_peers: int = 3
    # ── Inference DoS protection / admission control ─────────────────────────
    # Forecasting is CPU-heavy and can take tens of seconds. Without bounds a
    # handful of large requests saturate every ML replica and starve everyone
    # else. These limits are enforced PER ML REPLICA (the service is stateless;
    # with N replicas effective global capacity is N×).
    #
    # max_concurrent_inferences : forecasts actually executing at once. The
    #   heavy compute is offloaded to a thread pool and bounded by a semaphore so
    #   the event loop stays responsive to /health and rejections.
    # max_queued_inferences     : requests allowed to WAIT for a slot. Beyond
    #   (concurrent + queued) the service sheds load with HTTP 429 immediately
    #   rather than letting latency grow unbounded.
    # tenant_rate_limit_per_min : per-tenant token bucket so one noisy tenant
    #   cannot consume the whole replica's capacity (fairness + abuse control).
    inference_max_concurrent: int = Field(default=4, ge=1, le=64)
    inference_max_queued: int = Field(default=16, ge=0, le=1024)
    inference_tenant_rate_per_min: int = Field(default=30, ge=1)
    inference_tenant_burst: int = Field(default=10, ge=1)
    # Hard ceiling on how long a request may wait for a slot before giving up.
    inference_acquire_timeout_s: float = Field(default=20.0, ge=0.5)


@lru_cache(maxsize=1)
def get_ml_settings() -> MLSettings:
    return MLSettings()
