"""Workspace-scoped model releases and aggregate audit telemetry."""

from alembic import op

revision = "0043"
down_revision = "0042"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""CREATE TABLE model_release_state (
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        industry industry_code NOT NULL,
        active_version text,
        previous_version text,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (tenant_id, industry)
    )""")
    op.execute("""CREATE TABLE model_release_jobs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        industry industry_code NOT NULL,
        kind text NOT NULL CHECK (kind IN ('train', 'evaluate')),
        status text NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
        horizon_weeks integer NOT NULL CHECK (horizon_weeks BETWEEN 2 AND 26),
        attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0),
        lease_expires_at timestamptz,
        error_code text,
        artifact_version text,
        report jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK ((status = 'running') = (lease_expires_at IS NOT NULL)),
        UNIQUE (tenant_id, industry, artifact_version)
    )""")
    op.execute("""CREATE UNIQUE INDEX uq_model_release_jobs_pending
        ON model_release_jobs (tenant_id, industry) WHERE status IN ('queued', 'running')""")
    op.execute("""CREATE INDEX ix_model_release_jobs_recent
        ON model_release_jobs (tenant_id, industry, created_at DESC)""")
    op.execute("""CREATE TABLE model_release_commands (
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        industry industry_code NOT NULL,
        actor_id uuid NOT NULL,
        idempotency_key uuid NOT NULL,
        fingerprint text NOT NULL,
        result jsonb NOT NULL,
        PRIMARY KEY (tenant_id, industry, actor_id, idempotency_key)
    )""")
    op.execute("""CREATE TABLE working_capital_audit_runs (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        industry industry_code NOT NULL,
        actor_id uuid NOT NULL,
        status text NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
        created_at timestamptz NOT NULL DEFAULT now(),
        completed_at timestamptz,
        error_code text,
        upload_bytes integer,
        elapsed_ms integer,
        row_count integer,
        sku_count integer,
        report jsonb
    )""")
    op.execute("""CREATE INDEX ix_working_capital_audit_runs_recent
        ON working_capital_audit_runs (tenant_id, industry, created_at DESC)""")

    for table in (
        "model_release_state",
        "model_release_jobs",
        "model_release_commands",
        "working_capital_audit_runs",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"""CREATE POLICY {table}_isolation ON {table}
            USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())""")
        access = "SELECT, INSERT" if table == "model_release_commands" else "SELECT, INSERT, UPDATE"
        op.execute(f"GRANT {access} ON {table} TO sanket_app")


def downgrade() -> None:
    for table in (
        "working_capital_audit_runs",
        "model_release_commands",
        "model_release_jobs",
        "model_release_state",
    ):
        op.execute(f"DROP TABLE {table}")
