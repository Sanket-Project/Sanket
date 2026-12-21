"""Aggregate platform reads once per table and enable literal trigram searches."""

from __future__ import annotations

import re
from pathlib import Path
from runpy import run_path

from alembic import op

revision = "0051"
down_revision = "0050"
branch_labels = None
depends_on = None

# Reuse the immutable signatures and import-action inventory from 0050.
previous = run_path(
    str(Path(__file__).with_name("0050_platform_import_actions_and_support_end.py"))
)
base = previous["_revision_module"]("0047_platform_read_functions.py")
imports = previous["_IMPORT_ACTIONS_SQL"]

_STATS = f"""
SELECT t.id, coalesce(u.active,0), coalesce(u.total,0), u.last_login,
       coalesce(i.n,0), coalesce(s.n,0), coalesce(p.n,0), coalesce(l.n,0),
       coalesce(h.n,0), h.first_sale, h.last_sale, a.last_import,
       coalesce(c.connected,0), coalesce(c.errors,0)
FROM public.tenants t
LEFT JOIN (SELECT tenant_id, count(*) FILTER (WHERE is_active)::int active,
                  count(*)::int total, max(last_login_at) FILTER (WHERE is_active) last_login
           FROM public.users GROUP BY tenant_id) u ON u.tenant_id=t.id
LEFT JOIN (SELECT tenant_id, count(*)::int n FROM public.invites
           WHERE status::text='pending' AND expires_at>now() GROUP BY tenant_id) i ON i.tenant_id=t.id
LEFT JOIN (SELECT tenant_id, count(*)::int n FROM public.skus WHERE is_active
           GROUP BY tenant_id) s ON s.tenant_id=t.id
LEFT JOIN (SELECT tenant_id, count(*)::int n FROM public.products
           GROUP BY tenant_id) p ON p.tenant_id=t.id
LEFT JOIN (SELECT tenant_id, count(*)::int n FROM public.locations WHERE is_active
           GROUP BY tenant_id) l ON l.tenant_id=t.id
LEFT JOIN (SELECT tenant_id, count(*) n, min(sale_time) first_sale, max(sale_time) last_sale
           FROM public.historical_sales GROUP BY tenant_id) h ON h.tenant_id=t.id
LEFT JOIN (SELECT tenant_id, max(occurred_at) last_import FROM public.audit_log
           WHERE action IN {imports} GROUP BY tenant_id) a ON a.tenant_id=t.id
LEFT JOIN (SELECT tenant_id, count(*) FILTER (WHERE status IN ('connected','syncing'))::int connected,
                  count(*) FILTER (WHERE status='error')::int errors
           FROM public.integration_connections GROUP BY tenant_id) c ON c.tenant_id=t.id
WHERE t.account_kind <> 'operator'
"""

_USAGE = f"""
WITH periods AS (
    SELECT t.id, coalesce(s.current_period_start,
        date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS starts
    FROM public.tenants t LEFT JOIN (
        SELECT DISTINCT ON (tenant_id) tenant_id, current_period_start
        FROM public.subscriptions ORDER BY tenant_id, created_at DESC, id DESC
    ) s ON s.tenant_id=t.id WHERE t.account_kind <> 'operator'
)
SELECT p.id, p.starts, coalesce(e.requests,0), e.first_seen, coalesce(f.n,0),
       coalesce(h.n,0), coalesce(a.n,0), coalesce(s.n,0)
FROM periods p
LEFT JOIN (SELECT u.tenant_id, min(u.occurred_at) first_seen,
                  sum(u.quantity) FILTER (WHERE u.occurred_at>=b.starts) requests
           FROM public.usage_events u JOIN periods b ON b.id=u.tenant_id
           WHERE u.meter='api_request' GROUP BY u.tenant_id) e ON e.tenant_id=p.id
LEFT JOIN (SELECT tenant_id, count(*)::int n FROM public.forecast_runs
           WHERE created_at>=now()-interval '30 days' GROUP BY tenant_id) f ON f.tenant_id=p.id
LEFT JOIN (SELECT tenant_id, count(*)::int n FROM public.hybrid_forecast_runs
           WHERE created_at>=now()-interval '30 days' GROUP BY tenant_id) h ON h.tenant_id=p.id
LEFT JOIN (SELECT tenant_id, count(*)::int n FROM public.audit_log
           WHERE occurred_at>=now()-interval '30 days' AND action IN {imports}
           GROUP BY tenant_id) a ON a.tenant_id=p.id
LEFT JOIN (SELECT tenant_id, count(*)::int n FROM public.external_signals
           WHERE created_at>=now()-interval '30 days' GROUP BY tenant_id) s ON s.tenant_id=p.id
"""

_INDEXES = {
    "idx_user_name_trgm": ("users", "full_name"),
    "idx_tenant_display_trgm": ("tenants", "display_name"),
    "idx_tenant_slug_trgm": ("tenants", "slug"),
    "idx_sku_code_trgm": ("skus", "sku_code"),
    "idx_sku_description_trgm": ("skus", "description"),
}


def _rebuild(up: bool) -> None:
    # CREATE OR REPLACE retains the original owner and EXECUTE grants.
    for signature, body in [(previous["_STATS_SIG"], _STATS), (previous["_USAGE_SIG"], _USAGE)]:
        sql = (base.DIRECTORY_FUNCTIONS | base.ACTIVITY_FUNCTIONS)[signature]
        if up:
            sql = sql.split("AS $$", 1)[0] + "AS $$" + body + "$$"
        else:
            sql = previous["_with_actions"](sql, imports)
        op.execute(sql.replace("CREATE FUNCTION", "CREATE OR REPLACE FUNCTION", 1))

    for signature, sql in base.DIRECTORY_FUNCTIONS.items():
        if "strpos(" not in sql:
            continue
        if up:
            # A custom escape character keeps backslashes literal as well.
            pattern = "replace(replace(replace(p_query,'!','!!'),'%','!%'),'_','!_')"
            sql = re.sub(
                r"strpos\(lower\(([^)]+)\), lower\(p_query\)\) > 0",
                lambda m: f"{m[1]} ILIKE ('%' || {pattern} || '%') ESCAPE '!'",
                sql,
            )
            if "strpos(" in sql:
                raise ValueError(f"Unexpected search expression in {signature}")
        op.execute(sql.replace("CREATE FUNCTION", "CREATE OR REPLACE FUNCTION", 1))


def _paths(up: bool) -> None:
    target = "pg_catalog, public, pg_temp" if up else "pg_catalog, public"
    op.execute(f"""
        DO $block$
        DECLARE fn regprocedure;
        BEGIN
          FOR fn IN SELECT p.oid::regprocedure FROM pg_proc p
              WHERE p.pronamespace='public'::regnamespace AND p.prosecdef
                AND pg_get_userbyid(p.proowner) IN
                    ('sanket_identity_lookup','sanket_platform_reader','sanket_platform_writer')
                AND starts_with(p.proname,'sanket_')
          LOOP
            EXECUTE format('ALTER FUNCTION %s SET search_path = {target}', fn);
          END LOOP;
        END $block$
    """)


def upgrade() -> None:
    for name, (table, column) in _INDEXES.items():
        op.execute(f"CREATE INDEX {name} ON public.{table} USING gin ({column} gin_trgm_ops)")
    _rebuild(True)
    _paths(True)


def downgrade() -> None:
    _rebuild(False)
    _paths(False)
    for name in _INDEXES:
        op.execute(f"DROP INDEX public.{name}")
