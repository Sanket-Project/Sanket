"""PostgreSQL async database layer.

Real SQLAlchemy 2.0 async engine over asyncpg. Replaces the prior Firestore
adapter so Phase 1–6 schemas (RLS, partitioning, JSONB, pgvector) actually
work end-to-end.

`Database.session(tenant_id)` opens a transaction and runs:
    SET LOCAL app.current_tenant_id = :tenant_id

Every RLS policy in sql/003_rls_policies.sql + sql/006_*.sql reads that
setting, so per-tenant isolation is enforced at the DB layer for free.

`Database.session_no_rls()` opens a transaction without setting the tenant
GUC — used by background workers (signal ingest, webhook retry) that need
to write across tenants.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import structlog
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.config import Settings, get_settings

log = structlog.get_logger(__name__)


class Base(DeclarativeBase):
    """Shared declarative base for every ORM model."""


class Database:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        connect_args: dict = {}
        if settings.db_pgbouncer_mode:
            # PgBouncer transaction pooling is incompatible with asyncpg's
            # server-side prepared statements. Disable both the asyncpg statement
            # cache and SQLAlchemy's prepared-statement cache so every statement
            # is sent inline and safe to run on any pooled server connection.
            connect_args = {
                "statement_cache_size": 0,
                "prepared_statement_cache_size": 0,
            }
        self._engine: AsyncEngine = create_async_engine(
            settings.database_url,
            pool_size=settings.db_pool_size,
            max_overflow=settings.db_max_overflow,
            pool_timeout=settings.db_pool_timeout,
            pool_pre_ping=True,
            echo=settings.db_echo,
            connect_args=connect_args,
        )
        self._sessionmaker: async_sessionmaker[AsyncSession] = async_sessionmaker(
            bind=self._engine,
            expire_on_commit=False,
            autoflush=False,
        )

    @asynccontextmanager
    async def session(self, tenant_id: str | None = None) -> AsyncIterator[AsyncSession]:
        """Open a tenant-scoped session.

        If `tenant_id` is provided, `SET LOCAL app.current_tenant_id` is run
        on the underlying connection so RLS policies activate. The setting
        only lives for the transaction (LOCAL), so connection pool reuse is
        safe.
        """
        async with self._sessionmaker() as session:
            try:
                async with session.begin():
                    if tenant_id is not None:
                        await session.execute(
                            text("SELECT set_config('app.current_tenant_id', :tid, true)"),
                            {"tid": str(tenant_id)},
                        )
                    yield session
            except Exception:
                # session.begin() context handles rollback automatically
                raise

    @asynccontextmanager
    async def session_no_rls(self) -> AsyncIterator[AsyncSession]:
        """Open a session WITHOUT setting the tenant GUC, but with RLS bypassed.

        Used for cross-tenant background work (signal ingest, retry workers,
        seeding, login). Sets the local `app.bypass_rls` GUC to 'true'.
        """
        async with self._sessionmaker() as session:
            try:
                async with session.begin():
                    await session.execute(text("SELECT set_config('app.bypass_rls', 'true', true)"))
                    yield session
            except Exception:
                raise

    async def healthcheck(self) -> bool:
        try:
            async with self._engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
            return True
        except Exception as exc:
            log.error("database.healthcheck.failed", error=str(exc))
            return False

    async def assert_tenant_isolation_enforced(self, *, strict: bool) -> None:
        """Verify the runtime DB role cannot bypass row-level security.

        Tenant isolation depends on connecting as a role that is **not** a
        superuser and does **not** have BYPASSRLS — otherwise every RLS policy
        (even with FORCE ROW LEVEL SECURITY) is silently ignored and tenants can
        read each other's data. This is a common production footgun: pointing
        ``DATABASE_URL`` at a managed provider's admin/`postgres` role.

        In production (``strict=True``) a privileged role, or a core tenant table
        that is missing FORCE RLS, raises and aborts startup (fail-closed). In
        dev it logs a loud warning so the developer notices without being blocked.
        """
        try:
            async with self._engine.connect() as conn:
                role = (
                    await conn.execute(
                        text(
                            "SELECT rolsuper, rolbypassrls FROM pg_roles "
                            "WHERE rolname = current_user"
                        )
                    )
                ).first()
                forced = await conn.scalar(
                    text(
                        "SELECT relforcerowsecurity FROM pg_class "
                        "WHERE oid = 'public.tenants'::regclass"
                    )
                )
        except Exception as exc:
            # Never let an introspection hiccup itself cause an outage; surface it.
            log.warning("database.rls_check.skipped", error=str(exc))
            return

        is_super = bool(role[0]) if role else False
        is_bypass = bool(role[1]) if role else False
        problems: list[str] = []
        if is_super:
            problems.append("the role is a SUPERUSER (bypasses RLS)")
        if is_bypass:
            problems.append("the role has BYPASSRLS (bypasses RLS)")
        if forced is False:
            problems.append("the 'tenants' table is missing FORCE ROW LEVEL SECURITY")

        if not problems:
            log.info("database.rls_check.ok")
            return

        detail = "; ".join(problems)
        if strict:
            raise RuntimeError(
                "Refusing to start: tenant isolation is NOT enforced — "
                f"{detail}. Point DATABASE_URL at a NOSUPERUSER NOBYPASSRLS role "
                "(e.g. prisma_app) and run migrations so FORCE RLS is applied."
            )
        log.warning(
            "database.rls_check.unenforced",
            detail=detail,
            note="Tenant isolation is NOT enforced with this DB role/config.",
        )

    async def check_migration_version(self) -> bool:
        """Compare the DB's applied Alembic revision against the migration head.

        Logs a loud warning when the database is behind the latest migration
        (a common dev-machine footgun, since only the deploy pipeline runs
        `alembic upgrade head` automatically). Returns True when up to date.

        Never raises — a check failure should not block startup.
        """
        from pathlib import Path

        from alembic.config import Config
        from alembic.script import ScriptDirectory

        try:
            # backend/app/core/database.py -> backend/alembic.ini
            ini_path = Path(__file__).resolve().parents[2] / "alembic.ini"
            script = ScriptDirectory.from_config(Config(str(ini_path)))
            heads = set(script.get_heads())

            async with self._engine.connect() as conn:
                result = await conn.execute(text("SELECT version_num FROM alembic_version"))
                applied = {row[0] for row in result}
        except Exception as exc:
            log.warning("database.migration_check.skipped", error=str(exc))
            return True

        if applied == heads:
            log.info("database.migration_check.ok", revision=sorted(heads))
            return True

        log.warning(
            "database.migration_check.behind",
            applied=sorted(applied),
            expected=sorted(heads),
            hint="Run: python -m alembic upgrade head  (from the backend/ directory)",
        )
        return False

    async def maintain_partitions(self) -> None:
        """Self-healing partition maintenance (best-effort, never fatal).

        Calls ``prisma_maintain_partitions()`` (added in migration 0013) so the
        rolling window of quarterly partitions for ``historical_sales`` /
        ``forecast_results`` is extended whenever a replica boots. The scheduled
        CronJob is the primary mechanism; this is a backstop so a long-running
        deployment can't silently run out of partitions between cron ticks.

        Swallows every error (e.g. the function not yet present on an un-migrated
        DB, or a permission issue) — partition maintenance must never block boot.
        """
        try:
            async with self._engine.connect() as conn:
                result = await conn.execute(
                    text("SELECT parent, created FROM prisma_maintain_partitions()")
                )
                created = {row[0]: int(row[1]) for row in result}
                await conn.commit()
            total = sum(created.values())
            if total:
                log.info("database.partitions.maintained", created=created)
            else:
                log.info("database.partitions.ok", note="all partitions already present")
        except Exception as exc:
            log.warning("database.partitions.maintenance_skipped", error=str(exc))

    async def close(self) -> None:
        await self._engine.dispose()
        log.info("database.engine.disposed")


# ─────────────────────────────────────────────────────────────────────────
# Seeding — runs once on startup if the tenants table is empty
# ─────────────────────────────────────────────────────────────────────────


async def _seed_demo_catalog(db: Database, tenant_id: str) -> None:
    """Ensure the local dev tenant has enough catalog data to render dashboards."""
    import uuid

    demo_products = {
        "fashion": [
            ("FASH-OUTERWEAR", "Modular travel jacket", "Outerwear", ["XS", "S", "M", "L"]),
            ("FASH-FOOTWEAR", "City runner sneaker", "Footwear", ["7", "8", "9", "10"]),
            ("FASH-KNIT", "Merino rib knit", "Knitwear", ["S", "M", "L"]),
            ("FASH-DENIM", "Wide-leg denim", "Denim", ["26", "28", "30", "32"]),
            ("FASH-BAG", "Recycled crossbody", "Accessories", ["OS"]),
        ],
        "electronics": [
            ("ELEC-WEARABLE", "Pulse wearable", "Wearables", ["black", "silver"]),
            ("ELEC-AUDIO", "Noise-control earbuds", "Audio", ["black", "white"]),
            ("ELEC-HOME", "Smart home hub", "Smart Home", ["standard", "pro"]),
        ],
        "pharma": [
            ("PHARMA-RESP", "Respiratory therapy pack", "Respiratory", ["adult", "pediatric"]),
            ("PHARMA-COLD", "Cold-chain biologic kit", "Biologics", ["2ml", "5ml"]),
            ("PHARMA-OTC", "Seasonal care bundle", "OTC", ["standard"]),
        ],
        "agrocenter": [
            (
                "AGRO-FERT",
                "Nitrogen Fertilizer Blend",
                "fertilizer",
                ["Midwest Blend", "Coastal Blend"],
            ),
            ("AGRO-SEED", "Hybrid Corn Seed", "seed", ["Gen-3 Resistant", "Drought Resistant"]),
            (
                "AGRO-PEST",
                "Broad-Spectrum Herbicide",
                "pesticide",
                ["Standard Concentrate", "Selective Premium"],
            ),
        ],
        "hardware": [
            (
                "HW-DRILL",
                "Cordless Hammer Drill 18V",
                "Power Tools",
                ["Bare Tool", "2-Battery Kit"],
            ),
            ("HW-FAST", "Hex Bolt Assortment", "Fasteners", ["M8 Grade 8.8", "M10 Stainless A2"]),
            ("HW-WIRE", "THHN Building Wire", "Electrical", ["12 AWG", "10 AWG"]),
            ("HW-PIPE", "PVC Pressure Pipe", "Plumbing", ["25mm Class 9", "50mm Class 12"]),
            (
                "HW-CEMENT",
                "Rapid-Set Cement 25kg",
                "Building Materials",
                ["Standard", "High-Early"],
            ),
        ],
    }

    async with db.session(str(tenant_id)) as session:
        existing_products = await session.scalar(
            text("SELECT count(*) FROM products WHERE tenant_id = :tenant_id"),
            {"tenant_id": tenant_id},
        )
        if existing_products:
            log.info("database.demo_catalog.skipped", products=int(existing_products))
            return

        for industry, products in demo_products.items():
            for external_id, name, category, variants in products:
                product_id = await session.scalar(
                    text(
                        """
                        INSERT INTO products (
                            id, tenant_id, industry, external_id, name, brand,
                            category, subcategory, status, attributes
                        )
                        VALUES (
                            :id, :tenant_id, CAST(:industry AS industry_code),
                            :external_id, :name, 'PRISMA Demo', :category,
                            NULL, 'active', '{}'::jsonb
                        )
                        ON CONFLICT (tenant_id, external_id)
                        WHERE external_id IS NOT NULL
                        DO UPDATE SET updated_at = now()
                        RETURNING id
                        """
                    ),
                    {
                        "id": str(uuid.uuid4()),
                        "tenant_id": tenant_id,
                        "industry": industry,
                        "external_id": external_id,
                        "name": name,
                        "category": category,
                    },
                )
                for idx, variant in enumerate(variants, start=1):
                    await session.execute(
                        text(
                            """
                            INSERT INTO skus (
                                id, tenant_id, product_id, industry, sku_code,
                                description, unit_cost, unit_price, lead_time_days,
                                moq, safety_stock, reorder_point, attributes, is_active
                            )
                            VALUES (
                                :id, :tenant_id, :product_id,
                                CAST(:industry AS industry_code), :sku_code,
                                :description, :unit_cost, :unit_price, :lead_time_days,
                                1, :safety_stock, :reorder_point, '{}'::jsonb, true
                            )
                            ON CONFLICT (tenant_id, sku_code) DO NOTHING
                            """
                        ),
                        {
                            "id": str(uuid.uuid4()),
                            "tenant_id": tenant_id,
                            "product_id": str(product_id),
                            "industry": industry,
                            "sku_code": f"{external_id}-{idx:02d}",
                            "description": f"{name} / {variant}",
                            "unit_cost": 18 + idx * 3,
                            "unit_price": 42 + idx * 8,
                            "lead_time_days": 14 if industry != "pharma" else 28,
                            "safety_stock": 120 + idx * 15,
                            "reorder_point": 180 + idx * 20,
                        },
                    )

        # Seed current warehouse stock so coverage / shortage / cost insights run
        # on real positions instead of the safety_stock×2 fallback. Deterministic
        # spread (≈0.4×–3.0× of reorder+safety) gives a realistic mix of healthy,
        # low, and at-risk coverage levels.
        await session.execute(
            text(
                """
                INSERT INTO inventory_levels (
                    tenant_id, sku_id, industry, location,
                    on_hand_units, inbound_units, source
                )
                SELECT
                    s.tenant_id, s.id, s.industry, 'default',
                    GREATEST(
                        0,
                        ROUND(
                            (COALESCE(s.reorder_point, 0) + COALESCE(s.safety_stock, 0))
                            * (0.4 + (abs(hashtext(s.id::text)) % 260) / 100.0)
                        )
                    ),
                    0, 'seed'
                FROM skus s
                WHERE s.tenant_id = :tenant_id
                ON CONFLICT (tenant_id, sku_id, location) DO NOTHING
                """
            ),
            {"tenant_id": tenant_id},
        )
        log.info("database.demo_catalog.completed", tenant_id=tenant_id)


async def seed_database_if_empty() -> None:
    """Seed a dev tenant + users + industry profiles on a fresh database.

    Idempotent: checks for the `prisma-dev` tenant slug and bails if found.
    """
    import uuid

    from sqlalchemy import select

    from app.core.security import hash_password
    from app.models.enums import IndustryCode, TenantStatus, TenantTier, UserRole
    from app.models.tenant import Tenant, User

    settings = get_settings()
    db = Database(settings)

    seeded_tenant_id: str | None = None
    try:
        async with db.session_no_rls() as session:
            existing = await session.scalar(select(Tenant).where(Tenant.slug == "prisma-dev"))
            if existing is not None:
                log.info("database.seed.skipped", reason="prisma-dev already exists")
                seeded_tenant_id = str(existing.id)
            else:
                log.info("database.seed.start")
                tenant_id = uuid.uuid4()
                tenant = Tenant(
                    id=tenant_id,
                    slug="prisma-dev",
                    display_name="PRISMA Dev Tenant",
                    tier=TenantTier.growth,
                    status=TenantStatus.active,
                    industries=["fashion", "electronics", "pharma", "agrocenter", "hardware"],
                    active_industry=IndustryCode.fashion,
                    max_skus=999999,
                    max_users=50,
                    data_retention_days=1825,
                )
                session.add(tenant)

                pwd = hash_password("Dev@Prisma2024!", settings)
                session.add(
                    User(
                        id=uuid.uuid4(),
                        tenant_id=tenant_id,
                        email="owner@prisma-dev.com",
                        password_hash=pwd,
                        full_name="Platform Owner",
                        role=UserRole.owner,
                        active_industry=IndustryCode.fashion,
                        is_active=True,
                    )
                )
                session.add(
                    User(
                        id=uuid.uuid4(),
                        tenant_id=tenant_id,
                        email="admin@prisma-dev.com",
                        password_hash=pwd,
                        full_name="Platform Admin",
                        role=UserRole.admin,
                        active_industry=IndustryCode.fashion,
                        is_active=True,
                    )
                )
                seeded_tenant_id = str(tenant_id)
                log.info("database.seed.completed", tenant_id=str(tenant_id))

        if seeded_tenant_id:
            await _seed_demo_catalog(db, seeded_tenant_id)
    finally:
        await db.close()
