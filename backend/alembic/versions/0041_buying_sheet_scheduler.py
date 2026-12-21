"""Add buying-sheet tenant discovery to the scheduler capability."""
# ruff: noqa: S608 -- SQL contains only fixed migration clauses.
from alembic import op

revision = "0041"
down_revision = "0040"
branch_labels = None
depends_on = None


def _replace_function(buying_sheet: bool):
    clause = """WHEN 'buying_sheet' THEN RETURN QUERY SELECT id FROM public.tenants
                  WHERE settings->'buying_sheet'->'send'->>'enabled'='true';""" if buying_sheet else ""
    # Replacing the existing signature preserves its owner and EXECUTE grants.
    op.execute(f"""CREATE OR REPLACE FUNCTION public.sanket_worker_tenants(p_purpose text)
        RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
        SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
            CASE p_purpose
              WHEN 'shopify' THEN RETURN QUERY SELECT DISTINCT tenant_id FROM public.integration_connections
                  WHERE provider='shopify' AND status IN ('connected','syncing');
              WHEN 'whatsapp' THEN RETURN QUERY SELECT id FROM public.tenants
                  WHERE settings->'notifications'->'whatsapp'->>'enabled'='true';
              {clause}
              WHEN 'webhook_retry' THEN RETURN QUERY SELECT DISTINCT tenant_id FROM public.webhook_deliveries
                  WHERE status='pending' AND (next_retry_at IS NULL OR next_retry_at<=now());
              WHEN 'firebase_provision' THEN RETURN QUERY SELECT DISTINCT tenant_id FROM public.users WHERE is_active;
              ELSE RAISE EXCEPTION 'Unknown scheduler purpose';
            END CASE;
        END $$""")


def upgrade():
    _replace_function(True)


def downgrade():
    _replace_function(False)
