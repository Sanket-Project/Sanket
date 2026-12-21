"""Security hardening: tighten data_quality_issues writes, add pg_temp to
SECURITY DEFINER search_paths, and delete privacy_consents on workspace closure.

Revision ID: 0052
Revises: 0051
Create Date: 2026-12-21
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0052"
down_revision: str | None = "0051"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_FUNCTIONS = (
    "public.sanket_worker_tenants(text)",
    "public.sanket_platform_prune_api_metrics(integer)",
    "public.sanket_maintain_partitions()",
    "public.sanket_ensure_monthly_partitions(regclass, integer, integer, date)",
    "public.sanket_ensure_quarterly_partitions(regclass, integer, integer)",
)


def upgrade() -> None:
    # L2: Tenants may read global (tenant_id IS NULL) quality notices, never write/modify them.
    op.execute("DROP POLICY IF EXISTS data_quality_issues_isolation ON data_quality_issues")
    op.execute("DROP POLICY IF EXISTS data_quality_issues_select ON data_quality_issues")
    op.execute("DROP POLICY IF EXISTS data_quality_issues_modify ON data_quality_issues")
    op.execute(
        """
        CREATE POLICY data_quality_issues_select ON data_quality_issues
            FOR SELECT TO sanket_app
            USING (tenant_id IS NULL OR tenant_id = current_tenant_id());
        """
    )
    op.execute(
        """
        CREATE POLICY data_quality_issues_modify ON data_quality_issues
            FOR ALL TO sanket_app
            USING (tenant_id = current_tenant_id())
            WITH CHECK (tenant_id = current_tenant_id());
        """
    )

    # L5: Pin pg_temp last in search_path on every remaining SECURITY DEFINER helper.
    for sig in _FUNCTIONS:
        op.execute(f"ALTER FUNCTION {sig} SET search_path = pg_catalog, public, pg_temp")

    # #33: Also erase privacy_consents when closing a workspace past its grace period.
    op.execute("GRANT SELECT, DELETE ON privacy_consents TO sanket_retention")
    op.execute(
        """
        CREATE OR REPLACE FUNCTION sanket_expire_workspace_data() RETURNS void LANGUAGE plpgsql
            SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET row_security=on AS $$
            DECLARE tid uuid := public.current_tenant_id(); cutoff timestamptz; closing boolean;
            BEGIN
              SELECT now() - make_interval(days => data_retention_days),
                     EXISTS(SELECT FROM privacy_offboarding WHERE tenant_id=tid AND due_at<=now())
                INTO cutoff, closing FROM tenants WHERE id=tid AND account_kind='customer' AND data_retention_days>0;
              IF cutoff IS NULL THEN RETURN; END IF;
              DELETE FROM historical_sales WHERE tenant_id=tid AND (closing OR sale_time<cutoff);
              DELETE FROM forecast_results WHERE tenant_id=tid AND (closing OR forecast_date<cutoff::date);
              DELETE FROM trend_signals WHERE tenant_id=tid AND (closing OR captured_at<cutoff);
              DELETE FROM usage_events WHERE tenant_id=tid AND (closing OR occurred_at<cutoff);
              IF closing THEN
                DELETE FROM privacy_consents WHERE tenant_id=tid;
              END IF;
            END $$
        """
    )


def downgrade() -> None:
    op.execute(
        """
        CREATE OR REPLACE FUNCTION sanket_expire_workspace_data() RETURNS void LANGUAGE plpgsql
            SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET row_security=on AS $$
            DECLARE tid uuid := public.current_tenant_id(); cutoff timestamptz; closing boolean;
            BEGIN
              SELECT now() - make_interval(days => data_retention_days),
                     EXISTS(SELECT FROM privacy_offboarding WHERE tenant_id=tid AND due_at<=now())
                INTO cutoff, closing FROM tenants WHERE id=tid AND account_kind='customer' AND data_retention_days>0;
              IF cutoff IS NULL THEN RETURN; END IF;
              DELETE FROM historical_sales WHERE tenant_id=tid AND (closing OR sale_time<cutoff);
              DELETE FROM forecast_results WHERE tenant_id=tid AND (closing OR forecast_date<cutoff::date);
              DELETE FROM trend_signals WHERE tenant_id=tid AND (closing OR captured_at<cutoff);
              DELETE FROM usage_events WHERE tenant_id=tid AND (closing OR occurred_at<cutoff);
            END $$
        """
    )
    op.execute("REVOKE SELECT, DELETE ON privacy_consents FROM sanket_retention")

    for sig in _FUNCTIONS:
        op.execute(f"ALTER FUNCTION {sig} SET search_path = pg_catalog, public")

    op.execute("DROP POLICY IF EXISTS data_quality_issues_select ON data_quality_issues")
    op.execute("DROP POLICY IF EXISTS data_quality_issues_modify ON data_quality_issues")
    op.execute(
        "CREATE POLICY data_quality_issues_isolation ON data_quality_issues "
        "USING (bypass_rls() OR tenant_id IS NULL OR tenant_id = current_tenant_id())"
    )
