"""Track article colours already sent to production."""
from alembic import op

revision = "0042"
down_revision = "0041"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""CREATE TABLE production_locks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        industry industry_code NOT NULL,
        product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        colour text NOT NULL,
        quantities jsonb NOT NULL DEFAULT '{}',
        skipped_sizes jsonb NOT NULL DEFAULT '[]',
        horizon_days integer NOT NULL CHECK (horizon_days IN (30, 40, 45)),
        expected_on date NOT NULL,
        locked_by uuid NOT NULL REFERENCES users(id),
        locked_at timestamptz NOT NULL DEFAULT now(),
        released_by uuid REFERENCES users(id),
        released_at timestamptz,
        release_reason text CHECK (release_reason IN ('unlocked', 'received')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
    )""")
    op.execute("""CREATE UNIQUE INDEX uq_production_locks_active
        ON production_locks (tenant_id, industry, product_id, colour)
        WHERE released_at IS NULL""")
    op.execute("ALTER TABLE production_locks ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE production_locks FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY production_locks_isolation ON production_locks
        USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())""")
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON production_locks TO sanket_app")


def downgrade():
    op.execute("DROP TABLE production_locks")
