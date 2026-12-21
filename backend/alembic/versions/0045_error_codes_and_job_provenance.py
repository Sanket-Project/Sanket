"""Safe error codes, dated integration status changes, and job provenance (spec §8)."""

# ruff: noqa: S608 -- SQL contains only fixed migration identifiers.
from alembic import op

revision = "0045"
down_revision = "0044"
branch_labels = None
depends_on = None

_ERROR_TABLES = ("forecast_runs", "hybrid_forecast_runs", "integration_connections")
_CODE_CHECK = "CHECK (error_code ~ '^[a-z][a-z0-9_]{0,39}$')"


def upgrade() -> None:
    for table in _ERROR_TABLES:
        op.execute(
            f"ALTER TABLE {table} ADD COLUMN error_code text CONSTRAINT {table}_error_code_format {_CODE_CHECK}"
        )

    op.execute("ALTER TABLE integration_connections ADD COLUMN status_changed_at timestamptz")
    # Best available value for existing rows: the last time the row changed at all.
    op.execute("UPDATE integration_connections SET status_changed_at = updated_at")
    op.execute("""ALTER TABLE integration_connections
        ALTER COLUMN status_changed_at SET DEFAULT now(),
        ALTER COLUMN status_changed_at SET NOT NULL""")
    op.execute("""CREATE FUNCTION integration_connections_status_changed() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
        BEGIN
            IF NEW.status IS DISTINCT FROM OLD.status THEN
                NEW.status_changed_at := now();
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER trg_integration_connections_status_changed
        BEFORE UPDATE OF status ON integration_connections
        FOR EACH ROW EXECUTE FUNCTION integration_connections_status_changed()""")

    op.execute("""ALTER TABLE hybrid_forecast_runs
        ADD COLUMN trigger_source text NOT NULL DEFAULT 'customer'
            CONSTRAINT hybrid_forecast_runs_trigger_source_check
            CHECK (trigger_source IN ('customer', 'platform_admin', 'platform_retry')),
        ADD COLUMN triggered_by uuid REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN retry_of uuid REFERENCES hybrid_forecast_runs(id) ON DELETE SET NULL""")
    op.execute("ALTER TABLE invites ADD COLUMN invitee_name text")


def downgrade() -> None:
    op.execute("ALTER TABLE invites DROP COLUMN invitee_name")
    op.execute(
        "ALTER TABLE hybrid_forecast_runs DROP COLUMN retry_of, DROP COLUMN triggered_by, DROP COLUMN trigger_source"
    )
    op.execute("DROP TRIGGER trg_integration_connections_status_changed ON integration_connections")
    op.execute("DROP FUNCTION integration_connections_status_changed()")
    op.execute("ALTER TABLE integration_connections DROP COLUMN status_changed_at")
    for table in _ERROR_TABLES:
        op.execute(f"ALTER TABLE {table} DROP COLUMN error_code")
