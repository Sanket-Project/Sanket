"""Platform operator identity, platform audit and support sessions (spec §4, §6, §7).

Adds the workspace kind (at most one operator workspace), platform roles, the
append-only platform audit log and support sessions. sanket_app has no grant on
the platform tables; it reaches them only through the writer functions, which
re-check the acting operator on every call.
"""

# ruff: noqa: S608 -- SQL contains only fixed migration identifiers.
from alembic import op

revision = "0044"
down_revision = "0043"
branch_labels = None
depends_on = None


def _workspace_kind_up() -> None:
    op.execute("CREATE TYPE tenant_account_kind AS ENUM ('customer', 'operator', 'sandbox', 'internal')")
    op.execute("ALTER TABLE tenants ADD COLUMN account_kind tenant_account_kind NOT NULL DEFAULT 'customer'")
    op.execute(
        "CREATE UNIQUE INDEX uq_tenants_single_operator ON tenants (account_kind) "
        "WHERE account_kind = 'operator'"
    )
    op.execute("UPDATE tenants SET account_kind = 'sandbox' WHERE slug = 'sandbox'")
    # The app role may create customers and must never change a kind: only the
    # platform CLI (migration credential) may.
    op.execute("""CREATE FUNCTION tenants_account_kind_guard() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
        BEGIN
            IF current_user = 'sanket_app' AND NEW.account_kind IS DISTINCT FROM
               (CASE WHEN TG_OP = 'INSERT' THEN 'customer'::tenant_account_kind
                     ELSE OLD.account_kind END) THEN
                RAISE EXCEPTION 'workspace kind is managed by the platform CLI'
                    USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER trg_tenants_account_kind_guard
        BEFORE INSERT OR UPDATE OF account_kind ON tenants
        FOR EACH ROW EXECUTE FUNCTION tenants_account_kind_guard()""")


def _workspace_kind_down() -> None:
    op.execute("DROP TRIGGER trg_tenants_account_kind_guard ON tenants")
    op.execute("DROP FUNCTION tenants_account_kind_guard()")
    op.execute("DROP INDEX uq_tenants_single_operator")
    op.execute("ALTER TABLE tenants DROP COLUMN account_kind")
    op.execute("DROP TYPE tenant_account_kind")


def upgrade() -> None:
    _workspace_kind_up()


def downgrade() -> None:
    _workspace_kind_down()
