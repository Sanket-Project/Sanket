from __future__ import annotations

import hashlib
from functools import lru_cache
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

# Known-weak defaults that must never reach production
_WEAK_JWT_SECRETS = {
    "dev-secret-please-rotate-in-prod-min-32-chars",
    "changeme",
    "secret",
    "password",
}

# SHA-256 fingerprints of secrets that were published: the JWT secret, ML
# service token and two payment-provider secrets (no longer used) in
# backups/backend.env.before-timeout, public on origin/main from 2026-10-28
# (da40ebb) and rotated on 2026-12-15 (audit P0-1). Only fingerprints are kept
# here, never the values. Add one line per future leak.
_PUBLISHED_SECRET_SHA256 = frozenset(
    {
        "742e38577871f5cf05bf5b2811482649914af8bea0189162cb82dd42d37d68f9",
        "1aa777640a613d7d27226b8b60fc8d05c5e1749bb5d051d6ce480f3972cb57a3",
        "db776e9ca65894fc84f7fbd966709c654c095eaa4062a8a62b1fb91cc589cf63",
        "31afd13fa963985c53ac8308badf22f59a697cbea353e607027de39cff777e32",
    }
)
# Every setting that holds a secret: a published value is refused in any of
# them, since values get copied between settings (one was found reused as
# another service's JWT_SECRET).
_SECRET_SETTINGS = (
    "jwt_secret",
    "ml_service_token",
    "integration_encryption_key",
    "metrics_token",
    "ops_health_token",
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        # A refused setting must not print the others: pydantic's error text
        # otherwise includes (part of) the input, secrets and all.
        hide_input_in_errors=True,
    )

    # ── Application ──────────────────────────────────────────────────────────
    app_name: str = "SANKET"
    app_version: str = "0.1.0"
    app_env: Literal["development", "staging", "production"] = "development"
    app_debug: bool = False
    # Git commit this build was produced from, baked in at image build time
    # (Dockerfile ARG GIT_SHA ← build-images.yml). Surfaced on /health so a
    # stale running build is detectable without guessing.
    #
    # This exists because it was not: security fixes sat uncommitted for five
    # days while two reviews assumed they were deployed, and nothing in the
    # running system could contradict that. "unknown" means the build did not
    # go through CI — treat it as untrusted provenance, not as a default.
    git_sha: str = "unknown"
    # NoDecode: stop pydantic-settings from JSON-decoding this list field at the
    # source level (which fails on a bare value like "https://app.example") and
    # let parse_origins handle both JSON arrays and comma-separated strings.
    allowed_origins: Annotated[list[str], NoDecode] = Field(default=["http://localhost:3000"])

    # ── Database ─────────────────────────────────────────────────────────────
    database_url: str = Field(
        default="postgresql+asyncpg://sanket_app:changeme@localhost:5432/sanket"
    )
    # Discovery only: a separate LOGIN NOBYPASSRLS role with EXECUTE on
    # sanket_worker_tenants(text), no access to customer tables.
    scheduler_database_url: str | None = None
    # ── Platform admin console (docs/superpowers/specs/2026-11-27-…) ───────
    # The one operator workspace's slug; signup may never claim it.
    platform_operator_tenant_slug: str = "sanket-platform"
    # sanket_platform_read login role. It may only EXECUTE the reviewed
    # sanket_platform_* functions. Required in production.
    platform_database_url: str | None = None
    # Unset means required in production, off elsewhere. Production refuses false.
    platform_admin_require_mfa: bool | None = None
    platform_support_session_max_minutes: int = Field(default=120, ge=1, le=120)
    platform_api_metrics_retention_days: int = Field(default=14, ge=1, le=90)
    enable_platform_pool: bool = True
    enable_scheduler_pool: bool = True
    db_pool_size: int = Field(default=20, ge=1, le=100)
    db_max_overflow: int = Field(default=10, ge=0, le=50)
    # Longest any one statement may run in a request session before PostgreSQL
    # cancels it, so a runaway query cannot hold a pooled connection and its
    # locks indefinitely (audit 2026-12-15, P2-6). 0 turns it off.
    db_statement_timeout_ms: int = Field(default=120_000, ge=0)
    # A transaction left idle this long (a stalled request, a lost task) is
    # ended by PostgreSQL, freeing its connection and locks. Generous on
    # purpose: some paths wait on outside services inside a transaction.
    # 0 turns it off.
    db_idle_in_transaction_timeout_ms: int = Field(default=300_000, ge=0)
    db_pool_timeout: int = Field(default=30, ge=5)
    db_echo: bool = False
    # Set True when DATABASE_URL points at PgBouncer in *transaction* pooling
    # mode. asyncpg uses server-side prepared statements by default, which break
    # under transaction pooling (a statement prepared on one server connection is
    # reused on another). This disables the statement cache so the app is
    # pooler-safe. Our per-request tenant GUC uses SET LOCAL inside an explicit
    # transaction, so it is already transaction-pooling-safe (no GUC leakage).
    db_pgbouncer_mode: bool = False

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
    # revocation list. This is a signature+revocation check; the result is cached
    # for `firebase_revocation_cache_ttl_s` so we do not pay a Firebase
    # round-trip on every single request (which would couple request latency to
    # Firebase availability). Defaults ON so a deprovisioned/compromised user is
    # cut off within the cache TTL instead of surviving for the full ~1h ID-token
    # lifetime.
    #
    # Multi-replica note: the revocation cache is in-process (not shared via
    # Redis). Each replica maintains its own cache, so a revoked user may still
    # pass through replicas that have a fresh "ok" cache entry for up to
    # `firebase_revocation_cache_ttl_s` seconds after the revoke event. The
    # default 60s TTL bounds this window to ≤ 60s per replica. Set to 0 to
    # re-check on every request (strongest, but adds a Firebase round-trip per
    # request per replica).
    firebase_check_revoked: bool = True
    # How long a successful revocation check is trusted before re-verifying.
    # 0 disables caching (check on every request — strongest, slowest).
    firebase_revocation_cache_ttl_s: int = Field(default=60, ge=0, le=3600)

    # ── Public demo sandbox ──────────────────────────────────────────────────
    # The marketing site's "Try the Sandbox" button authenticates a shared,
    # read-only demo account *server-side* so no credentials ship in the browser
    # bundle. The password is never referenced here — in dev mode the backend
    # mints a dev token directly, and in Firebase mode it mints a custom token —
    # so the demo account can (and should) have no usable password at all.
    #
    # SECURITY: this MUST point at a dedicated *viewer*-role user in a dedicated
    # workspace, never the tenant owner/admin. Anyone on the internet can start a
    # sandbox session, so the account it maps to defines the blast radius.
    #
    # It used to point at `sanket-dev` — the shared *development* tenant, which
    # is also where non-production auth auto-provisions unknown Google accounts.
    # A viewer role limited what a visitor could change, but they were still
    # reading the development workspace's real data. Migration 0020 creates a
    # dedicated `sandbox` workspace, scoped to one industry, for this to point at.
    public_signup_enabled: bool = False
    sandbox_enabled: bool = False
    sandbox_tenant_slug: str = "sandbox"
    sandbox_email: str = "sandbox@sanket.app"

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
    otlp_endpoint: str | None = None
    otlp_insecure: bool = False

    @model_validator(mode="after")
    def check_trace_transport(self) -> Settings:
        if (
            self.otlp_endpoint
            and self.otlp_endpoint.lower().startswith("http://")
            and not self.otlp_insecure
        ):
            raise ValueError("Plain HTTP requires explicit OTLP_INSECURE=true")
        return self

    metrics_enabled: bool = True
    # Bearer token required to scrape GET /metrics. Passed as:
    #   Authorization: Bearer <token>  OR  X-Metrics-Token: <token>
    # Leave blank in dev. REQUIRED in production (the endpoint auto-rejects without one).
    # Generate: openssl rand -hex 24
    metrics_token: str | None = None
    # Secret for GET /health/detailed used by internal ops tooling (sidecars, runbooks).
    # Passed as X-Internal-Token header. Leave blank to restrict to authenticated users only.
    ops_health_token: str | None = None
    # Error tracking (any Sentry-compatible service). Off unless set; see
    # app/core/error_tracking.py for what is and is not sent.
    sentry_dsn: SecretStr | None = None
    # Share of requests sent as performance traces: 0 means errors only.
    sentry_traces_sample_rate: float = Field(default=0.0, ge=0, le=1)

    # Largest API request body accepted, checked before anything reads it.
    # Per-file upload limits (20 MB) still apply inside it. The proxies in
    # front (nginx, ingress) allow 65 MB so this app's JSON 413 is what a
    # caller sees (audit 2026-12-15, P2-1).
    max_request_bytes: int = 64 * 1024 * 1024

    # ── Rate limiting ────────────────────────────────────────────────────────
    rate_limit_per_minute: int = 600  # per IP per minute on /api/*
    # Tighter per-authenticated-user limit. Applied in addition to the per-IP
    # bucket so a single user can't drive expensive traffic from a shared IP
    # (corporate NAT, VPN exit node). The sandbox account is subject to this
    # too — important because many anonymous visitors share one IP but each
    # gets their own authenticated user_id.
    rate_limit_per_user_per_minute: int = 300
    # Low-quota bucket for expensive endpoints: /forecasts, /export, and
    # /integrations uploads. These trigger ML inference, large DB scans, or
    # file parsing — the compute cost per call is orders of magnitude higher
    # than a simple read.
    rate_limit_heavy_per_minute: int = 30
    # When True (default), a Redis error on the heavy-endpoint bucket returns
    # 503 (fail-closed) instead of allowing the call through (fail-open).
    # Rationale: a Redis outage during high-load is exactly when we most need
    # to protect the ML/DB layer. Non-heavy endpoints still fail-open so
    # ordinary API traffic is not interrupted.
    rate_limit_heavy_fail_closed: bool = True
    # Per-IP limit on the public account-creating and token-issuing writes
    # (signup, Google signup, invite acceptance, sandbox and dev sign-in).
    # They are unauthenticated, so the 600/min IP bucket alone would let one
    # address create workspaces or guess invite tokens at speed (audit P2-11).
    rate_limit_auth_write_per_minute: int = 10
    # Number of trusted reverse-proxy / load-balancer hops in front of the app.
    # The client IP is taken as the Nth-from-rightmost entry of X-Forwarded-For
    # so callers cannot spoof their IP by injecting extra header values.
    # 0 = ignore X-Forwarded-For entirely and trust only the socket peer.
    trusted_proxy_count: int = 1

    # ── Real-time / Redis ────────────────────────────────────────────────────
    # Operator-controlled TLS email transport; unavailable until configured.
    smtp_host: str = ""
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_sender: str = ""
    smtp_username: str = ""
    smtp_password: SecretStr | None = None

    redis_url: str | None = None  # e.g. redis://redis:6379/0; None = in-process only

    # AI is gated separately by workspace flags and sharing policy. No startup calls.
    llm_base_url: str = "https://api.deepseek.com"
    llm_model: str = Field(default="deepseek-flash", min_length=1, max_length=128)
    deepseek_api_key: SecretStr | None = None
    llm_compatibility: Literal["deepseek", "openai_compatible"] = "deepseek"
    llm_deadline_s: float = Field(default=15, gt=0, le=60)
    llm_max_retries: int = Field(default=1, ge=0, le=1)
    llm_cache_ttl_s: int = Field(default=86400, ge=1, le=86400)
    llm_cache_generation: str = Field(default="flash-1017-v1", min_length=1, max_length=64)
    llm_requests_per_minute: int = Field(default=10, ge=1, le=1000)
    llm_requests_per_day: int = Field(default=100, ge=1, le=100000)
    llm_daily_token_limit: int = Field(default=1000000, ge=1, le=100000000)
    llm_max_input_bytes: int = Field(default=32768, ge=1, le=262144)
    llm_max_output_tokens: int = Field(default=4096, ge=1, le=16384)
    llm_max_response_bytes: int = Field(default=65536, ge=1, le=1048576)
    llm_breaker_failures: int = Field(default=5, ge=1, le=100)
    llm_breaker_cooldown_s: int = Field(default=60, ge=1, le=3600)

    @field_validator("llm_base_url")
    @classmethod
    def validate_llm_base_url(cls, value: str) -> str:
        parts = urlsplit(value)
        if (
            parts.scheme not in {"http", "https"}
            or not parts.hostname
            or parts.username
            or parts.password
            or parts.query
            or parts.fragment
        ):
            raise ValueError(
                "LLM_BASE_URL must be an HTTP(S) base URL without credentials or query"
            )
        return value.rstrip("/")

    # ── API response cache ───────────────────────────────────────────────────
    # Read-heavy, tenant-scoped dashboard endpoints (sales analytics) recompute
    # the same aggregates on every poll. When Redis is configured we cache the
    # JSON response for a short TTL, keyed per tenant + endpoint + params and
    # versioned per tenant so a write (e.g. a new sale) invalidates the whole
    # tenant's cache at once. With no Redis this is a transparent no-op.
    api_cache_enabled: bool = True
    api_cache_ttl_s: int = Field(default=30, ge=1, le=3600)

    # ── Multi-region ─────────────────────────────────────────────────────────
    deploy_region: str = "us-east"  # cell identifier for this deployment

    # Public origin of the SPA, used for links in reports and notification
    # emails. Server-configured, never client-derived, so a link can never point
    # at a host a caller chose. Falls back to the first `allowed_origins` entry.
    app_base_url: str | None = None

    @property
    def app_origin(self) -> str:
        """Trusted public origin of the SPA. Never client-derived."""
        if self.app_base_url:
            return self.app_base_url.rstrip("/")
        if self.allowed_origins:
            return self.allowed_origins[0].rstrip("/")
        return "http://localhost:5173"

    # ── WhatsApp notifications ───────────────────────────────────────────────
    # Provider is "console" until real credentials land: the digest is built,
    # rendered and logged, and the send is reported as *not* delivered rather
    # than faked. Switching to "meta" or "twilio" needs no code change.
    whatsapp_provider: str = "console"  # console | meta | twilio
    whatsapp_api_base: str = "https://graph.facebook.com"
    whatsapp_api_version: str = "v21.0"
    whatsapp_access_token: str | None = None
    whatsapp_phone_number_id: str | None = None
    whatsapp_twilio_account_sid: str | None = None
    whatsapp_twilio_auth_token: str | None = None
    whatsapp_from_number: str | None = None
    # Scheduled morning digest. Off by default — nobody's phone should start
    # buzzing because a deployment happened.
    whatsapp_digest_worker_enabled: bool = False
    whatsapp_digest_tick_s: int = Field(default=900, ge=60, le=3600)

    buying_sheet_send_worker_enabled: bool = False
    buying_sheet_send_tick_s: int = Field(default=900, ge=60, le=3600)

    # ── Webhook delivery ─────────────────────────────────────────────────────
    webhook_retry_worker_enabled: bool = True
    webhook_retry_interval_s: int = 30

    # ── Inbound webhook replay protection ────────────────────────────────────
    # Inbound provider webhooks (Shopify) are authenticated by HMAC
    # but a captured-and-replayed body would still pass the signature check. We
    # additionally (a) reject deliveries whose timestamp is outside a freshness
    # window and (b) record each delivery id in Redis so a duplicate is dropped.
    webhook_replay_protection_enabled: bool = True
    webhook_replay_max_age_s: int = Field(default=300, ge=30, le=3600)
    # How long a seen delivery-id is remembered (>= max_age so the window can't
    # be beaten by waiting out the dedupe key).
    webhook_replay_dedupe_ttl_s: int = Field(default=900, ge=60)

    # ── Request idempotency ──────────────────────────────────────────────────
    # When a mutating request carries an `Idempotency-Key` header, the first
    # response is cached in Redis and replayed for any retry with the same key
    # (scoped per tenant + method + path) so client retries / proxy retries do
    # not double-charge or double-create.
    idempotency_enabled: bool = True
    idempotency_ttl_s: int = Field(default=86400, ge=60)  # 24h

    # ── Background-worker leader election ────────────────────────────────────
    # Singleton background loops (signal ingest, Shopify poller, webhook retry)
    # must run on exactly ONE replica or they duplicate external API polling and
    # webhook retries. A Redis lease lock elects a single leader; the lease is
    # renewed on an interval and auto-expires if the leader dies. With no Redis
    # (single-node dev) every loop simply runs in-process as before.
    worker_leader_lock_ttl_s: int = Field(default=30, ge=5)
    worker_leader_renew_interval_s: int = Field(default=10, ge=2)

    # ── Phase 6: external signal ingestion ───────────────────────────────────
    signal_pipeline_enabled: bool = True
    signal_pipeline_interval_s: int = 900  # 15 min default
    fred_api_key: str | None = None  # optional; without it FRED emits no samples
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
    # completes instead of timing out and failing the run.
    ml_api_timeout_s: float = 120.0
    #: Guard on SKUs per forecast run / decision refresh; fits a 25k-SKU tenant.
    forecast_max_skus: int = 30000
    forecast_freshness_s: int = Field(default=86400, ge=1)
    # Worker budgets are independent of the browser and legacy synchronous API.
    forecast_job_timeout_s: int = Field(default=21600, ge=600)
    forecast_ml_timeout_s: float = Field(default=21000, ge=60)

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
        if app_env in {"staging", "production"} and v in _WEAK_JWT_SECRETS:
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
        """Shared environments need Firebase: dev-login exists only in development.

        Without it a staging or production server would start and then refuse
        every sign-in, so it refuses to start instead.
        """
        if self.app_env in ("staging", "production") and not self.firebase_enabled:
            raise ValueError(
                "Firebase is not configured (FIREBASE_PROJECT_ID / "
                f"FIREBASE_CREDENTIALS_PATH) but APP_ENV={self.app_env}. Dev-login "
                "exists only in development, so nobody could sign in — configure Firebase."
            )
        return self

    @model_validator(mode="after")
    def refuse_published_secrets(self) -> Settings:
        """Never run a shared environment on a secret that was published.

        Staging counts: a published JWT secret lets anyone mint a session for
        any workspace there. Local development only warns, so a developer can
        still start the stack while rotating.
        """
        published = [
            name.upper()
            for name in _SECRET_SETTINGS
            if (value := getattr(self, name))
            and hashlib.sha256(value.encode()).hexdigest() in _PUBLISHED_SECRET_SHA256
        ]
        if not published:
            return self
        if self.app_env in ("staging", "production"):
            raise ValueError(
                f"Refusing to start in {self.app_env}: {', '.join(published)} "
                "use a value that was published in the public repository. "
                "Generate a new one: openssl rand -hex 32"
            )
        import structlog as _structlog

        _structlog.get_logger(__name__).warning(
            "config.secrets.published",
            fields=published,
            note="Rotate these before anything else; staging and production refuse them",
        )
        return self

    @model_validator(mode="after")
    def reject_weak_secrets_in_production(self) -> Settings:
        """Fail-closed on known-weak / default secrets when APP_ENV=production.

        These are the footguns that quietly ship to prod: the seeded ``changeme``
        DB password, an unset metrics token (which would leave /metrics open if
        the auth check were ever relaxed), and the ML service token falling back
        to the JWT secret. Catching them at startup beats discovering them in an
        incident. Non-production environments only warn so local/staging keep
        working with defaults.
        """
        problems: list[str] = []
        if ":changeme@" in self.database_url:
            problems.append("DATABASE_URL still uses the default 'changeme' password")
        if self.metrics_enabled and not self.metrics_token:
            problems.append("METRICS_TOKEN is unset (the /metrics endpoint must be token-gated)")
        if self.is_production and not (self.ops_health_token or "").strip():
            problems.append("OPS_HEALTH_TOKEN is unset")
        named_secrets = {
            "JWT_SECRET": self.jwt_secret,
            "ML_SERVICE_TOKEN": self.ml_service_token,
            "INTEGRATION_ENCRYPTION_KEY": self.integration_encryption_key,
            "METRICS_TOKEN": self.metrics_token,
            "OPS_HEALTH_TOKEN": (self.ops_health_token or "").strip(),
        }
        names = list(named_secrets)
        for idx, left in enumerate(names):
            lv = named_secrets[left]
            if not lv:
                continue
            for right in names[idx + 1 :]:
                if lv == named_secrets[right]:
                    problems.append(f"{right} must differ from {left}")
        if not self.ml_service_token:
            problems.append(
                "ML_SERVICE_TOKEN is unset — it would fall back to JWT_SECRET; set a distinct secret"
            )
        if not self.integration_encryption_key:
            problems.append(
                "INTEGRATION_ENCRYPTION_KEY is unset — third-party tokens would be encrypted "
                "with a key derived from JWT_SECRET; set a dedicated key"
            )

        if not problems:
            return self
        detail = "; ".join(problems)
        if self.app_env == "production":
            raise ValueError(f"Refusing to start in production with weak secrets: {detail}")
        import structlog as _structlog

        _structlog.get_logger(__name__).warning(
            "config.secrets.weak", detail=detail, note="Must be fixed before production deploy"
        )
        return self

    @model_validator(mode="after")
    def require_platform_mfa_in_production(self) -> Settings:
        """Platform operators can reach every customer's metadata: no opt-out."""
        if self.app_env in {"staging", "production"} and self.platform_admin_require_mfa is False:
            raise ValueError(
                "PLATFORM_ADMIN_REQUIRE_MFA=false is not allowed in production or staging; "
                "platform operators must sign in with a second factor"
            )
        return self

    @property
    def firebase_enabled(self) -> bool:
        """True when real Firebase credentials are configured.

        When False the backend falls back to the local dev identity provider
        so the app still runs end-to-end without a Firebase project.
        """
        return bool(
            self.firebase_project_id
            or self.firebase_credentials_path
            or self.firebase_credentials_json
        )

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

    @property
    def platform_mfa_required(self) -> bool:
        if self.platform_admin_require_mfa is None:
            return self.app_env in {"production", "staging"}
        return self.platform_admin_require_mfa


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
