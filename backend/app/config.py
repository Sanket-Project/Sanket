from __future__ import annotations

from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

# Known-weak defaults that must never reach production
_WEAK_JWT_SECRETS = {
    "dev-secret-please-rotate-in-prod-min-32-chars",
    "changeme",
    "secret",
    "password",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Application ──────────────────────────────────────────────────────────
    app_name: str = "PRISMA"
    app_version: str = "0.1.0"
    app_env: Literal["development", "staging", "production"] = "development"
    app_debug: bool = False
    # NoDecode: stop pydantic-settings from JSON-decoding this list field at the
    # source level (which fails on a bare value like "https://app.example") and
    # let parse_origins handle both JSON arrays and comma-separated strings.
    allowed_origins: Annotated[list[str], NoDecode] = Field(default=["http://localhost:3000"])

    # ── Database ─────────────────────────────────────────────────────────────
    database_url: str = Field(
        default="postgresql+asyncpg://prisma_app:changeme@localhost:5432/prisma"
    )
    db_pool_size: int = Field(default=20, ge=1, le=100)
    db_max_overflow: int = Field(default=10, ge=0, le=50)
    db_pool_timeout: int = Field(default=30, ge=5)
    db_echo: bool = False

    # ── JWT ──────────────────────────────────────────────────────────────────
    # In Firebase mode the request bearer is a Firebase ID token verified with
    # Google's public keys. The jwt_secret below is only used to sign/verify the
    # local dev-fallback identity tokens when Firebase is not configured.
    jwt_secret: str = Field(min_length=32)
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = Field(default=60, ge=5, le=1440)
    jwt_refresh_token_expire_days: int = Field(default=30, ge=1, le=90)

    # ── Firebase Authentication ──────────────────────────────────────────────
    # When either of these is set, the backend verifies real Firebase ID tokens.
    # When both are empty (local dev), the dev-fallback identity provider is used
    # (POST /auth/dev-login issues HS256 tokens in the same claim shape).
    firebase_project_id: str | None = None
    firebase_credentials_path: str | None = None  # path to service-account JSON (local dev only)
    # Preferred for production/Cloud Run: base64-encoded service-account JSON.
    # Generate: base64 -w0 path/to/firebase-credentials.json
    # This avoids hardcoded filesystem paths that break in containers.
    firebase_credentials_json: str | None = None
    firebase_web_api_key: str | None = None  # optional, surfaced to clients
    # When True, every request verifies the ID token against Firebase's
    # revocation list — a synchronous network round-trip to Firebase per request
    # that caps throughput and couples request latency to Firebase availability.
    # Default False: ID tokens are short-lived (~1h) and logout revokes the
    # refresh tokens, so a revoked session stops minting new ID tokens within the
    # token lifetime. Enable only where immediate revocation is a hard
    # requirement and the latency/availability cost is acceptable.
    firebase_check_revoked: bool = False

    # ── Public demo sandbox ──────────────────────────────────────────────────
    # The marketing site's "Try the Sandbox" button authenticates a shared,
    # read-only demo account *server-side* so no credentials ship in the browser
    # bundle. The password is never referenced here — in dev mode the backend
    # mints a dev token directly, and in Firebase mode it mints a custom token —
    # so the demo account can (and should) have no usable password at all.
    sandbox_enabled: bool = True
    sandbox_tenant_slug: str = "prisma-dev"
    sandbox_email: str = "owner@prisma-dev.com"

    # ── Integrations (Shopify, etc.) ─────────────────────────────────────────
    # Symmetric secret used to encrypt third-party access tokens at rest. Any
    # string works (a Fernet key is derived from it via SHA-256). Falls back to
    # jwt_secret when unset so local dev works without extra config.
    integration_encryption_key: str | None = None
    # Shopify Admin API version to pin requests to (YYYY-MM). Bump quarterly.
    shopify_api_version: str = "2024-10"
    # Near-real-time sales polling for connected Shopify stores.
    shopify_poll_enabled: bool = True
    shopify_poll_interval_s: int = Field(default=300, ge=60)
    # Public HTTPS base URL Shopify can reach for webhooks (e.g. an ngrok or
    # deployed host). When set, webhooks are auto-registered on connect; unset
    # (local dev) falls back to polling only.
    public_webhook_base_url: str | None = None

    # ── Security ─────────────────────────────────────────────────────────────
    argon2_time_cost: int = Field(default=3, ge=1)
    argon2_memory_cost: int = Field(default=65536, ge=8192)
    argon2_parallelism: int = Field(default=4, ge=1)

    # ── Logging ──────────────────────────────────────────────────────────────
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    log_format: Literal["json", "console"] = "json"

    # ── Features ─────────────────────────────────────────────────────────────
    timescaledb_enabled: bool = False

    # ── Observability ────────────────────────────────────────────────────────
    otlp_endpoint: str | None = None  # e.g. "http://otel-collector:4317"
    metrics_enabled: bool = True
    # Bearer token required to scrape GET /metrics. Passed as:
    #   Authorization: Bearer <token>  OR  X-Metrics-Token: <token>
    # Leave blank in dev. REQUIRED in production (the endpoint auto-rejects without one).
    # Generate: openssl rand -hex 24
    metrics_token: str | None = None
    # Secret for GET /health/detailed used by internal ops tooling (sidecars, runbooks).
    # Passed as X-Internal-Token header. Leave blank to restrict to authenticated users only.
    ops_health_token: str | None = None

    # ── Rate limiting ────────────────────────────────────────────────────────
    rate_limit_per_minute: int = 600  # per IP per minute on /api/*
    # Number of trusted reverse-proxy / load-balancer hops in front of the app.
    # The client IP is taken as the Nth-from-rightmost entry of X-Forwarded-For
    # so callers cannot spoof their IP by injecting extra header values.
    # 0 = ignore X-Forwarded-For entirely and trust only the socket peer.
    trusted_proxy_count: int = 1

    # ── Real-time / Redis ────────────────────────────────────────────────────
    redis_url: str | None = None  # e.g. redis://redis:6379/0; None = in-process only

    # ── Multi-region ─────────────────────────────────────────────────────────
    deploy_region: str = "us-east"  # cell identifier for this deployment

    # ── Billing (Razorpay) ───────────────────────────────────────────────────
    razorpay_key_id: str | None = None
    razorpay_key_secret: str | None = None
    razorpay_webhook_secret: str | None = None
    # Billing cycles a new subscription runs for before completing (Razorpay
    # requires a finite total_count; ~10 years of monthly billing).
    razorpay_total_count: int = 120

    # ── Webhook delivery ─────────────────────────────────────────────────────
    webhook_retry_worker_enabled: bool = True
    webhook_retry_interval_s: int = 30

    # ── Phase 6: external signal ingestion ───────────────────────────────────
    signal_pipeline_enabled: bool = True
    signal_pipeline_interval_s: int = 900  # 15 min default
    fred_api_key: str | None = None  # optional, falls back to synthetic
    reddit_client_id: str | None = None
    reddit_client_secret: str | None = None
    # RSS — no key required; connector uses feedparser with public feed URLs
    rss_extra_feeds_fashion: str | None = None  # JSON list of extra feed URLs
    rss_extra_feeds_electronics: str | None = None
    rss_extra_feeds_pharma: str | None = None
    rss_extra_feeds_agrocenter: str | None = None
    rss_extra_feeds_hardware: str | None = None
    serpapi_key: str | None = None
    # Pinterest Trends — requires a Pinterest business access token (OAuth2 Bearer)
    pinterest_access_token: str | None = None

    # ── Phase 7: ML inference service URL ────────────────────────────────────
    ml_api_url: str = "http://localhost:8001"
    # Shared secret presented to the internal ML inference service as a bearer
    # token. The ML service rejects any request without it (fail-closed), so a
    # browser or other untrusted caller can no longer reach the tenant-scoped
    # forecast endpoints directly. Required in production; falls back to
    # jwt_secret in dev so the local stack works without extra config.
    ml_service_token: str | None = None
    # Chronos-t5-large zero-shot inference can take ~60s+ on CPU. Keep this
    # comfortably above observed latency so the real ML baseline actually
    # completes instead of timing out and silently falling back to synthetic.
    ml_api_timeout_s: float = 120.0

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def parse_origins(cls, v: str | list[str]) -> list[str]:
        if isinstance(v, str):
            s = v.strip()
            # Accept a JSON array (docker-compose style) or a comma-separated
            # string (".env"/k8s style, including a single bare origin).
            if s.startswith("["):
                import json

                try:
                    parsed = json.loads(s)
                    if isinstance(parsed, list):
                        return [str(o).strip() for o in parsed if str(o).strip()]
                except ValueError:
                    pass
            return [o.strip() for o in s.split(",") if o.strip()]
        return v

    @field_validator("jwt_secret", mode="after")
    @classmethod
    def reject_weak_jwt_secret(cls, v: str, info) -> str:  # type: ignore[override]
        app_env = (info.data or {}).get("app_env", "development")
        if app_env == "production" and v in _WEAK_JWT_SECRETS:
            raise ValueError(
                "jwt_secret is set to a known-weak development value. "
                "Generate a strong secret: openssl rand -hex 32"
            )
        if v in _WEAK_JWT_SECRETS:
            import structlog as _structlog

            _structlog.get_logger(__name__).warning(
                "config.jwt_secret.weak_default",
                note="Replace JWT_SECRET before deploying to production",
            )
        return v

    @model_validator(mode="after")
    def require_firebase_in_production(self) -> Settings:
        """The local dev identity fallback must never be active in production."""
        if self.app_env == "production" and not self.firebase_enabled:
            raise ValueError(
                "Firebase is not configured (FIREBASE_PROJECT_ID / "
                "FIREBASE_CREDENTIALS_PATH) but APP_ENV=production. The local "
                "dev-login fallback is disabled in production — configure Firebase."
            )
        return self

    @property
    def firebase_enabled(self) -> bool:
        """True when real Firebase credentials are configured.

        When False the backend falls back to the local dev identity provider
        so the app still runs end-to-end without a Firebase project.
        """
        return bool(self.firebase_project_id or self.firebase_credentials_path)

    @property
    def ml_service_token_effective(self) -> str:
        """Bearer presented to the ML service. Falls back to jwt_secret in dev
        so the local stack authenticates without extra config; production sets
        ML_SERVICE_TOKEN explicitly (and the ML service reads the same value)."""
        return self.ml_service_token or self.jwt_secret

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def is_development(self) -> bool:
        return self.app_env == "development"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
