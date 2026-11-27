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


PLATFORM_TABLES = ("platform_admins", "platform_audit_events", "support_access_sessions")


def _platform_tables_up() -> None:
    op.execute("CREATE TYPE platform_role AS ENUM ('support', 'admin', 'super_admin')")
    op.execute("""CREATE TABLE platform_admins (
        user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        role platform_role NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
    )""")
    op.execute("""CREATE FUNCTION platform_admins_require_operator_user() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM public.users u JOIN public.tenants t ON t.id = u.tenant_id
                WHERE u.id = NEW.user_id AND t.account_kind = 'operator'
            ) THEN
                RAISE EXCEPTION 'platform roles are limited to users of the operator workspace'
                    USING ERRCODE = '23514';
            END IF;
            NEW.updated_at := now();
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER trg_platform_admins_require_operator_user
        BEFORE INSERT OR UPDATE ON platform_admins
        FOR EACH ROW EXECUTE FUNCTION platform_admins_require_operator_user()""")

    op.execute("""CREATE TABLE platform_audit_events (
        id bigserial PRIMARY KEY,
        occurred_at timestamptz NOT NULL DEFAULT now(),
        actor_user_id uuid,
        actor_email citext,
        actor_role text,
        action text NOT NULL CHECK (action ~ '^platform\\.[a-z_.]+$'),
        target_type text NOT NULL,
        target_id text,
        tenant_id uuid,
        outcome text NOT NULL CHECK (outcome IN ('success', 'failure', 'denied')),
        detail jsonb NOT NULL DEFAULT '{}'::jsonb,
        ip_address inet,
        user_agent text,
        request_id text
    )""")
    for name, columns in (
        ("occurred", "occurred_at DESC"),
        ("tenant", "tenant_id, occurred_at DESC"),
        ("actor", "actor_user_id, occurred_at DESC"),
        ("action", "action, occurred_at DESC"),
    ):
        op.execute(f"CREATE INDEX ix_platform_audit_events_{name} ON platform_audit_events ({columns})")
    op.execute(
        "CREATE RULE platform_audit_events_no_update AS ON UPDATE TO platform_audit_events DO INSTEAD NOTHING"
    )
    op.execute(
        "CREATE RULE platform_audit_events_no_delete AS ON DELETE TO platform_audit_events DO INSTEAD NOTHING"
    )

    op.execute("""CREATE TABLE support_access_sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        admin_user_id uuid NOT NULL REFERENCES users(id),
        reason text NOT NULL CHECK (char_length(reason) >= 10),
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL
            CHECK (expires_at > created_at AND expires_at <= created_at + interval '2 hours'),
        ended_at timestamptz,
        ended_by uuid
    )""")
    op.execute(
        "CREATE INDEX ix_support_access_sessions_lookup "
        "ON support_access_sessions (tenant_id, admin_user_id, expires_at)"
    )

    for table in PLATFORM_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {table} FROM PUBLIC")
        op.execute(f"REVOKE ALL ON {table} FROM sanket_app")


def _platform_tables_down() -> None:
    op.execute("DROP TABLE support_access_sessions")
    op.execute("DROP TABLE platform_audit_events")
    op.execute("DROP TABLE platform_admins")
    op.execute("DROP FUNCTION platform_admins_require_operator_user()")
    op.execute("DROP TYPE platform_role")


def upgrade() -> None:
    _workspace_kind_up()
    _platform_tables_up()


def downgrade() -> None:
    _platform_tables_down()
    _workspace_kind_down()
