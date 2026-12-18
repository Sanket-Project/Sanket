"""PostgreSQL async database layer.

Real SQLAlchemy 2.0 async engine over asyncpg. Replaces the prior Firestore
adapter so Phase 1–6 schemas (RLS, partitioning, JSONB, pgvector) actually
work end-to-end.

`Database.session(tenant_id)` opens a transaction and runs:
    SET LOCAL app.current_tenant_id = :tenant_id

Every RLS policy in sql/003_rls_policies.sql + sql/006_*.sql reads that
setting, so per-tenant isolation is enforced at the DB layer for free.

Pre-tenant lookups use narrow identifier-only capabilities. Background jobs
discover eligible tenant IDs with a separate scheduler credential, then use
normal tenant-scoped sessions for every read and write.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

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


# The scheduler discovery role may list tenant ids and nothing else. Each flag
# below must be false; worker_tenant_ids raises on any, scheduler_role_problems
# reports them.
_SCHEDULER_ROLE_PROBE = """SELECT r.rolsuper,r.rolbypassrls,
                EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                    WHERE n.nspname='public' AND c.relrowsecurity
                      AND (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE')
                           OR has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE'))),
                pg_has_role(current_user,'sanket_app','MEMBER'),
                pg_has_role(current_user,'sanket_identity_lookup','MEMBER')
                FROM pg_roles r WHERE r.rolname=current_user"""
_SCHEDULER_FLAGS = (
    "the scheduler role is a superuser",
    "the scheduler role has BYPASSRLS",
    "the scheduler role can read customer tables directly",
    "the scheduler role is a member of sanket_app",
    "the scheduler role is a member of sanket_identity_lookup",
)


async def _scheduler_problems(conn) -> list[str]:
    """One reason per unsafe flag of the connection's role; empty when it is safe."""
    role = (await conn.execute(text(_SCHEDULER_ROLE_PROBE))).first()
    if role is None:
        return ["the scheduler role could not be inspected"]
    return [reason for reason, value in zip(_SCHEDULER_FLAGS, role) if value is not False]


# Every function sanket_platform_read must be able to execute (migration 0047).
PLATFORM_READ_FUNCTIONS: tuple[str, ...] = (
    "public.sanket_platform_tenants()",
    "public.sanket_platform_tenant_stats()",
    "public.sanket_platform_subscriptions()",
    "public.sanket_platform_users(text,uuid,text,boolean,integer,integer)",
    "public.sanket_platform_integrations()",
    "public.sanket_platform_search(text)",
    "public.sanket_platform_customer_actions(integer)",
    "public.sanket_platform_audit_events(uuid,text,uuid,text,timestamptz,timestamptz,integer,integer)",
    "public.sanket_platform_jobs(timestamptz,integer)",
    "public.sanket_platform_models()",
    "public.sanket_platform_usage()",
    "public.sanket_platform_module_usage(integer)",
    "public.sanket_platform_api_metrics(timestamptz,timestamptz)",
)

_PLATFORM_ROLE_PROBE = """SELECT r.rolsuper AS superuser, r.rolbypassrls AS bypassrls,
    EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relrowsecurity
          AND (has_table_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE,DELETE')
               OR has_any_column_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE'))) AS table_access,
    pg_has_role(current_user, 'sanket_app', 'MEMBER')
        OR pg_has_role(current_user, 'sanket_identity_lookup', 'MEMBER')
        OR pg_has_role(current_user, 'sanket_scheduler', 'MEMBER')
        OR pg_has_role(current_user, 'sanket_platform_reader', 'MEMBER')
        OR pg_has_role(current_user, 'sanket_platform_writer', 'MEMBER') AS capability_member,
    (SELECT array_agg(f ORDER BY f) FROM unnest(CAST(:functions AS text[])) f
      WHERE to_regprocedure(f) IS NULL
         OR NOT has_function_privilege(current_user, to_regprocedure(f), 'EXECUTE')) AS missing_functions
    FROM pg_roles r WHERE r.rolname = current_user"""


async def advisory_xact_lock(session: AsyncSession, key: str) -> None:
    """Take a transaction-scoped advisory lock, waiting as long as the holder needs.

    Imports, forecast refreshes and model releases queue behind each other on
    these locks. The per-session statement timeout would cancel a long wait
    and turn an orderly queue into errors, so it is lifted for the wait alone
    and restored (to this transaction's value) once the lock is held.
    """
    # Separate statements: within one statement PostgreSQL may run set_config
    # before reading the old value.
    previous = await session.scalar(text("SELECT current_setting('statement_timeout')"))
    await session.execute(text("SELECT set_config('statement_timeout', '0', true)"))
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), {"key": key}
    )
    await session.execute(
        text("SELECT set_config('statement_timeout', :prev, true)"), {"prev": previous}
    )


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
            # SQL errors in logs and tracebacks name the statement, never the
            # bound values (customer data, tokens) — audit 2026-12-15, P2-5.
            hide_parameters=True,
            connect_args=connect_args,
        )
        self._sessionmaker: async_sessionmaker[AsyncSession] = async_sessionmaker(
            bind=self._engine,
            expire_on_commit=False,
            autoflush=False,
        )
        # Discovery shares the API's route to PostgreSQL (in production, the
        # transaction pooler), so it needs the same prepared-statement settings.
        self._scheduler_engine = (
            create_async_engine(
                settings.scheduler_database_url,
                pool_pre_ping=True,
                pool_size=1,
                max_overflow=0,
                hide_parameters=True,
                connect_args=connect_args,
            )
            if settings.scheduler_database_url
            else None
        )
        # Cross-tenant platform reads (spec 2026-11-27 §5.4). Connects as
        # sanket_platform_read, which may only EXECUTE sanket_platform_* functions.
        self._platform_engine = (
            create_async_engine(
                settings.platform_database_url,
                pool_pre_ping=True,
                pool_size=2,
                max_overflow=0,
                hide_parameters=True,
                connect_args=connect_args,
            )
            if settings.platform_database_url
            else None
        )

    @property
    def platform_engine(self) -> AsyncEngine | None:
        """Only app.services.admin.platform_read may use this (spec §5.4)."""
        return self._platform_engine

    @asynccontextmanager
    async def session(self, tenant_id: str | None = None) -> AsyncIterator[AsyncSession]:
        """Open a tenant-scoped session.

        If `tenant_id` is provided, `SET LOCAL app.current_tenant_id` is run
        on the underlying connection so RLS policies activate. The setting
        only lives for the transaction (LOCAL), so connection pool reuse is
        safe.
        """
        # Every setting is transaction-local (is_local = true), so pooled
        # connections never carry one to the next caller. One round trip.
        settings_sql: list[str] = []
        params: dict[str, str] = {}
        if tenant_id is not None:
            settings_sql.append("set_config('app.current_tenant_id', :tid, true)")
            params["tid"] = str(tenant_id)
        if self._settings.db_statement_timeout_ms > 0:
            settings_sql.append("set_config('statement_timeout', :stmt_ms, true)")
            params["stmt_ms"] = str(self._settings.db_statement_timeout_ms)
        if self._settings.db_idle_in_transaction_timeout_ms > 0:
            settings_sql.append("set_config('idle_in_transaction_session_timeout', :idle_ms, true)")
            params["idle_ms"] = str(self._settings.db_idle_in_transaction_timeout_ms)
        async with self._sessionmaker() as session:
            try:
                async with session.begin():
                    if settings_sql:
                        # Fixed fragments only; every value is a bound parameter.
                        await session.execute(text("SELECT " + ", ".join(settings_sql)), params)  # noqa: S608
                    yield session
            except Exception:
                # session.begin() context handles rollback automatically
                raise

    @asynccontextmanager
    async def session_no_rls(self) -> AsyncIterator[AsyncSession]:
        """Deprecated compatibility alias; this session does NOT bypass RLS.

        Global public tables (plans, demo leads and global signals) need no
        tenant context. Tenant tables remain invisible without one.
        """
        async with self.session() as session:
            yield session

    async def lookup_tenant(self, kind: str, key: str | None):
        """Resolve one exact pre-tenant identifier, never credentials or rows.

        The caller must verify the bearer identity, invite/push token or provider
        signature before using this tenant to authorize an action. An ambiguous
        identity returns None rather than selecting an arbitrary tenant.
        """
        async with self.session() as session:
            return await session.scalar(
                text("SELECT public.sanket_resolve_tenant(:kind,:key)"),
                {"kind": kind, "key": key},
            )

    async def worker_tenant_ids(self, purpose: str):
        """IDs only; discovery credentials cannot read any customer table."""
        if self._settings.is_production and self._scheduler_engine is None:
            raise RuntimeError("SCHEDULER_DATABASE_URL is required for background tenant discovery")
        engine = self._scheduler_engine or self._engine
        async with engine.begin() as conn:
            if await _scheduler_problems(conn):
                raise RuntimeError(
                    "Unsafe scheduler role: use a dedicated NOSUPERUSER NOBYPASSRLS discovery-only connection"
                )
            return list(
                (
                    await conn.execute(
                        text("SELECT * FROM public.sanket_worker_tenants(:purpose)"),
                        {"purpose": purpose},
                    )
                ).scalars()
            )

    async def scheduler_role_problems(self) -> list[str]:
        """Why the scheduler discovery connection is unsafe; empty when it is safe.

        The same checks as ``worker_tenant_ids``, reported instead of raised,
        for the platform console's health view.
        """
        engine = self._scheduler_engine
        if engine is None:
            return ["SCHEDULER_DATABASE_URL is not configured"]
        try:
            async with engine.connect() as conn:
                return await _scheduler_problems(conn)
        except Exception as exc:
            return [f"could not check: {type(exc).__name__}"]

    async def platform_role_problems(self) -> list[str]:
        """Why the platform read connection is unusable or unsafe; empty when it is safe.

        Mirrors the scheduler probe in worker_tenant_ids: the role must be able
        to run the reviewed functions and nothing else.
        """
        engine = self._platform_engine
        if engine is None:
            return ["PLATFORM_DATABASE_URL is not configured"]
        try:
            async with engine.connect() as conn:
                row = (
                    (
                        await conn.execute(
                            text(_PLATFORM_ROLE_PROBE), {"functions": list(PLATFORM_READ_FUNCTIONS)}
                        )
                    )
                    .mappings()
                    .first()
                )
        except Exception as exc:
            return [f"the platform read role could not be inspected ({type(exc).__name__})"]
        if row is None:
            return ["the platform read role could not be inspected"]
        problems: list[str] = []
        if row["superuser"] is not False:
            problems.append("the role is a SUPERUSER")
        if row["bypassrls"] is not False:
            problems.append("the role has BYPASSRLS")
        if row["table_access"] is not False:
            problems.append("the role has direct privileges on a row-level-secured table")
        if row["capability_member"] is not False:
            problems.append("the role is a member of sanket_app or a capability role")
        if row["missing_functions"]:
            problems.append("the role cannot execute: " + ", ".join(row["missing_functions"]))
        return problems

    async def email_registered(self, email: str | None) -> bool:
        """Existence is distinct from unambiguous identity resolution."""
        async with self.session() as session:
            return bool(
                await session.scalar(
                    text("SELECT public.sanket_email_registered(:email)"),
                    {"email": email},
                )
            )

    async def healthcheck(self) -> bool:
        try:
            async with self._engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
            return True
        except Exception as exc:
            log.error("database.healthcheck.failed", error=str(exc))
            return False

    async def _isolation_facts(self) -> tuple[Any, Any, Any, Any]:
        """The runtime role's RLS facts: (role flags, tenants FORCE RLS, policy bypass, capability access)."""
        async with self._engine.connect() as conn:
            role = (
                await conn.execute(
                    text("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user")
                )
            ).first()
            forced = await conn.scalar(
                text(
                    "SELECT relforcerowsecurity FROM pg_class "
                    "WHERE oid = 'public.tenants'::regclass"
                )
            )
            # A NOSUPERUSER role can still bypass old policies if they
            # trust this custom setting. Probe inside this connection's
            # transaction; connection close rolls the LOCAL value back.
            await conn.execute(text("SELECT set_config('app.bypass_rls','true',true)"))
            policy_bypass = await conn.scalar(text("SELECT public.bypass_rls()"))
            capability_access = await conn.scalar(
                text("""
                SELECT pg_has_role(current_user,'sanket_identity_lookup','MEMBER')
                    OR pg_has_role(current_user,'sanket_scheduler','MEMBER')
                    OR pg_has_role(current_user,'sanket_platform_reader','MEMBER')
                    OR pg_has_role(current_user,'sanket_platform_writer','MEMBER')
                    OR pg_has_role(current_user,'sanket_platform_read','MEMBER')
                    OR EXISTS (SELECT 1 FROM pg_class c
                        WHERE c.relrowsecurity AND c.relowner=(
                            SELECT oid FROM pg_roles WHERE rolname=current_user))
            """)
            )
        return role, forced, policy_bypass, capability_access

    async def tenant_isolation_problems(self) -> list[str]:
        """Why tenant isolation is not enforced for this role; empty when it is.

        The same checks as ``assert_tenant_isolation_enforced``, reported
        instead of raised, for the platform console's health view.
        """
        try:
            role, forced, policy_bypass, capability_access = await self._isolation_facts()
        except Exception as exc:
            return [f"could not check: {type(exc).__name__}"]
        problems: list[str] = []
        if role is None or any(value is None for value in role):
            problems.append("the database role could not be inspected")
        elif role[0]:
            problems.append("the database role is a superuser")
        if role is not None and role[1]:
            problems.append("the database role has BYPASSRLS")
        if policy_bypass is not False:
            problems.append("RLS policies allow a caller-controlled bypass")
        if capability_access is not False:
            problems.append("the database role can reach other tenants through a capability role")
        if forced is None:
            problems.append("could not check tenants FORCE ROW LEVEL SECURITY")
        elif forced is False:
            problems.append("tenants is not FORCE ROW LEVEL SECURITY")
        return problems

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
            role, forced, policy_bypass, capability_access = await self._isolation_facts()
        except Exception as exc:
            if strict:
                raise RuntimeError(
                    "Refusing to start: tenant isolation could not be verified. "
                    "Check database connectivity and role inspection permissions."
                ) from exc
            log.warning("database.rls_check.skipped", error=str(exc))
            return

        is_super = bool(role[0]) if role else False
        is_bypass = bool(role[1]) if role else False
        problems: list[str] = []
        if role is None or any(value is None for value in role):
            problems.append("the runtime role's RLS privileges could not be verified")
        if is_super:
            problems.append("the role is a SUPERUSER (bypasses RLS)")
        if is_bypass:
            problems.append("the role has BYPASSRLS (bypasses RLS)")
        if policy_bypass is not False:
            problems.append(
                "RLS policies permit or could not rule out a caller-controlled bypass; apply migration 0040"
            )
        if capability_access is not False:
            problems.append(
                "runtime capability membership or customer-table ownership permits cross-tenant access"
            )
        if forced is None:
            problems.append("the 'tenants' table's FORCE RLS setting could not be verified")
        elif forced is False:
            problems.append("the 'tenants' table is missing FORCE ROW LEVEL SECURITY")

        if not problems:
            log.info("database.rls_check.ok")
            return

        detail = "; ".join(problems)
        if strict:
            raise RuntimeError(
                "Refusing to start: tenant isolation is NOT enforced — "
                f"{detail}. Point DATABASE_URL at a NOSUPERUSER NOBYPASSRLS role "
                "(e.g. sanket_app) and run migrations so FORCE RLS is applied."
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

        Never raises; an unreadable version is not evidence of readiness.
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
            return False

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

        Calls ``sanket_maintain_partitions()`` (added in migration 0013) so the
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
                    text("SELECT parent, created FROM sanket_maintain_partitions()")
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
        scheduler = getattr(self, "_scheduler_engine", None)
        if scheduler is not None:
            await scheduler.dispose()
        platform = getattr(self, "_platform_engine", None)
        if platform is not None:
            await platform.dispose()
        log.info("database.engine.disposed")


# ─────────────────────────────────────────────────────────────────────────
# Seeding — runs once on startup if the tenants table is empty
# ─────────────────────────────────────────────────────────────────────────


async def seed_database_if_empty() -> None:
    """Seed a dev tenant and reconcile its required local accounts.

    Idempotent: creates the tenant on a fresh database, then independently
    ensures the public sandbox viewer exists.  The reconciliation step matters
    for long-lived databases created before the sandbox account was introduced.
    """
    import uuid

    from sqlalchemy import select

    from app.core.security import hash_password
    from app.models.enums import IndustryCode, TenantStatus, TenantTier, UserRole
    from app.models.tenant import Tenant, User

    settings = get_settings()
    db = Database(settings)

    try:
        seed_id = await db.lookup_tenant("slug", "sanket-dev") or uuid.uuid4()
        async with db.session(str(seed_id)) as session:
            existing = await session.scalar(select(Tenant).where(Tenant.slug == "sanket-dev"))
            if existing is not None:
                tenant_id = existing.id
                log.info("database.seed.tenant_exists", slug="sanket-dev")
            else:
                log.info("database.seed.start")
                tenant_id = seed_id
                tenant = Tenant(
                    id=tenant_id,
                    slug="sanket-dev",
                    display_name="SANKET Dev Tenant",
                    tier=TenantTier.growth,
                    status=TenantStatus.active,
                    industry=IndustryCode.fashion,
                    max_skus=999999,
                    max_users=50,
                    data_retention_days=1825,
                )
                session.add(tenant)

                pwd = hash_password("Dev@Sanket2024!", settings)
                session.add(
                    User(
                        id=uuid.uuid4(),
                        tenant_id=tenant_id,
                        email="owner@sanket-dev.com",
                        password_hash=pwd,
                        full_name="Platform Owner",
                        role=UserRole.owner,
                        is_active=True,
                    )
                )
                session.add(
                    User(
                        id=uuid.uuid4(),
                        tenant_id=tenant_id,
                        email="admin@sanket-dev.com",
                        password_hash=pwd,
                        full_name="Platform Admin",
                        role=UserRole.admin,
                        is_active=True,
                    )
                )
                log.info("database.seed.completed", tenant_id=str(tenant_id))

        # The public sandbox account is NOT seeded here any more. It used to be
        # created inside this development tenant, which is what put anonymous
        # visitors in it; migration 0020 owns the dedicated `sandbox` workspace
        # and its viewer account instead. Re-adding a block here that keys off
        # `settings.sandbox_email` would recreate the demo user in the dev
        # tenant and quietly undo that.
        #
        # The security invariant it enforced — publicly mintable means
        # viewer-only and passwordless — is asserted by
        # `tests/test_industry_migration.py::test_sandbox_user_is_a_viewer`.

        # NOTE: demo product/SKU/inventory catalog seeding has been intentionally
        # removed. A fresh database now starts with an empty catalog so the app is
        # exercised against real data only (load via CSV upload or a connector).
        # Only the dev tenant + login users + industry profiles are seeded above,
        # which are required for local authentication.
    finally:
        await db.close()
