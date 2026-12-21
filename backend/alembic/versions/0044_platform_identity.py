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


_DEFINER = "SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = on"
WRITER_FUNCTIONS = (
    "sanket_platform_actor_role(uuid)",
    "sanket_platform_principal(uuid,uuid)",
    "sanket_platform_record_event(uuid,text,text,text,uuid,text,jsonb,inet,text,text)",
    "sanket_platform_open_support_session(uuid,uuid,text,integer)",
    "sanket_platform_end_support_session(uuid,uuid)",
    "sanket_platform_support_session_active(uuid,uuid)",
)
# The role helper stays internal: only the definer functions (as its owner) call it.
APP_CALLABLE = WRITER_FUNCTIONS[1:]
_ACTIVE_OPERATOR = """FROM public.platform_admins pa
        JOIN public.users u ON u.id = pa.user_id
        JOIN public.tenants t ON t.id = u.tenant_id
        WHERE pa.is_active AND u.is_active AND t.account_kind = 'operator'
          AND t.status NOT IN ('suspended', 'cancelled')"""


def _roles_up() -> None:
    op.execute("""DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sanket_platform_reader') THEN
            CREATE ROLE sanket_platform_reader NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
        END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sanket_platform_writer') THEN
            CREATE ROLE sanket_platform_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
        END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sanket_platform_read') THEN
            CREATE ROLE sanket_platform_read LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
        END IF;
    END $$""")
    for role in ("sanket_platform_reader", "sanket_platform_writer"):
        op.execute(f"ALTER ROLE {role} NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE")
    op.execute("ALTER ROLE sanket_platform_read LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE")
    op.execute(
        "GRANT USAGE ON SCHEMA public TO sanket_platform_reader, sanket_platform_writer, sanket_platform_read"
    )
    op.execute(
        "DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO sanket_platform_read', "
        "current_database()); END $$"
    )


def _writer_up() -> None:
    op.execute("GRANT SELECT ON platform_admins TO sanket_platform_writer")
    op.execute("GRANT SELECT (id, tenant_id, email, full_name, is_active) ON users TO sanket_platform_writer")
    op.execute("GRANT SELECT (id, account_kind, status) ON tenants TO sanket_platform_writer")
    op.execute("GRANT SELECT, INSERT ON platform_audit_events TO sanket_platform_writer")
    op.execute("GRANT USAGE ON SEQUENCE platform_audit_events_id_seq TO sanket_platform_writer")
    op.execute("GRANT SELECT, INSERT ON support_access_sessions TO sanket_platform_writer")
    op.execute("GRANT UPDATE (ended_at, ended_by) ON support_access_sessions TO sanket_platform_writer")
    for table in ("platform_admins", "users", "tenants"):
        op.execute(
            f"CREATE POLICY platform_writer_read ON {table} FOR SELECT TO sanket_platform_writer USING (true)"
        )
    for table in ("platform_audit_events", "support_access_sessions"):
        op.execute(
            f"CREATE POLICY platform_writer_all ON {table} FOR ALL TO sanket_platform_writer "
            "USING (true) WITH CHECK (true)"
        )

    op.execute(f"""CREATE FUNCTION public.sanket_platform_actor_role(p_actor uuid) RETURNS text
        LANGUAGE sql STABLE {_DEFINER} AS $$
        SELECT pa.role::text {_ACTIVE_OPERATOR} AND pa.user_id = p_actor $$""")
    op.execute(f"""CREATE FUNCTION public.sanket_platform_principal(p_user uuid, p_tenant uuid)
        RETURNS TABLE(user_id uuid, email text, full_name text, platform_role text, tenant_id uuid)
        LANGUAGE sql STABLE {_DEFINER} AS $$
        SELECT u.id, u.email::text, u.full_name, pa.role::text, u.tenant_id
        {_ACTIVE_OPERATOR} AND pa.user_id = p_user AND u.tenant_id = p_tenant $$""")
    op.execute(f"""CREATE FUNCTION public.sanket_platform_record_event(
            p_actor uuid, p_action text, p_target_type text, p_target_id text, p_tenant uuid,
            p_outcome text, p_detail jsonb, p_ip inet, p_user_agent text, p_request_id text)
        RETURNS bigint LANGUAGE plpgsql VOLATILE {_DEFINER} AS $$
        #variable_conflict use_column
        DECLARE v_role text; v_email text; v_id bigint;
        BEGIN
            IF p_outcome NOT IN ('success', 'failure', 'denied') THEN
                RAISE EXCEPTION 'invalid platform audit outcome' USING ERRCODE = '22023';
            END IF;
            v_role := public.sanket_platform_actor_role(p_actor);
            IF v_role IS NULL AND p_outcome <> 'denied' THEN
                RAISE EXCEPTION 'actor is not an active platform admin' USING ERRCODE = '42501';
            END IF;
            SELECT u.email::text INTO v_email FROM public.users u WHERE u.id = p_actor;
            INSERT INTO public.platform_audit_events
                (actor_user_id, actor_email, actor_role, action, target_type, target_id, tenant_id,
                 outcome, detail, ip_address, user_agent, request_id)
            VALUES (p_actor, v_email, v_role, p_action, p_target_type, p_target_id, p_tenant,
                    p_outcome, COALESCE(p_detail, '{{}}'::jsonb), p_ip, p_user_agent, p_request_id)
            RETURNING id INTO v_id;
            RETURN v_id;
        END $$""")
    op.execute(f"""CREATE FUNCTION public.sanket_platform_open_support_session(
            p_actor uuid, p_tenant uuid, p_reason text, p_minutes integer)
        RETURNS TABLE(session_id uuid, expires_at timestamptz)
        LANGUAGE plpgsql VOLATILE {_DEFINER} AS $$
        #variable_conflict use_column
        DECLARE v_kind text;
        BEGIN
            IF public.sanket_platform_actor_role(p_actor) IS NULL THEN
                RAISE EXCEPTION 'actor is not an active platform admin' USING ERRCODE = '42501';
            END IF;
            SELECT t.account_kind::text INTO v_kind FROM public.tenants t WHERE t.id = p_tenant;
            IF v_kind IS NULL OR v_kind = 'operator' THEN
                RAISE EXCEPTION 'workspace not found' USING ERRCODE = 'P0002';
            END IF;
            IF p_minutes IS NULL OR p_minutes < 1 OR p_minutes > 120 THEN
                RAISE EXCEPTION 'support session duration must be 1 to 120 minutes' USING ERRCODE = '22023';
            END IF;
            RETURN QUERY
                INSERT INTO public.support_access_sessions AS s (tenant_id, admin_user_id, reason, expires_at)
                VALUES (p_tenant, p_actor, p_reason, now() + make_interval(mins => p_minutes))
                RETURNING s.id, s.expires_at;
        END $$""")
    op.execute(f"""CREATE FUNCTION public.sanket_platform_end_support_session(p_actor uuid, p_session uuid)
        RETURNS timestamptz LANGUAGE plpgsql VOLATILE {_DEFINER} AS $$
        #variable_conflict use_column
        DECLARE v_role text; v_ended timestamptz;
        BEGIN
            v_role := public.sanket_platform_actor_role(p_actor);
            IF v_role IS NULL THEN
                RAISE EXCEPTION 'actor is not an active platform admin' USING ERRCODE = '42501';
            END IF;
            UPDATE public.support_access_sessions s SET ended_at = now(), ended_by = p_actor
             WHERE s.id = p_session AND s.ended_at IS NULL
               AND (s.admin_user_id = p_actor OR v_role = 'super_admin')
            RETURNING s.ended_at INTO v_ended;
            IF v_ended IS NULL THEN
                RAISE EXCEPTION 'support session not found' USING ERRCODE = 'P0002';
            END IF;
            RETURN v_ended;
        END $$""")
    op.execute(f"""CREATE FUNCTION public.sanket_platform_support_session_active(p_actor uuid, p_tenant uuid)
        RETURNS TABLE(session_id uuid, reason text, expires_at timestamptz)
        LANGUAGE sql STABLE {_DEFINER} AS $$
        SELECT s.id, s.reason, s.expires_at FROM public.support_access_sessions s
        WHERE s.admin_user_id = p_actor AND s.tenant_id = p_tenant
          AND s.ended_at IS NULL AND s.expires_at > now()
          AND public.sanket_platform_actor_role(p_actor) IS NOT NULL
        ORDER BY s.expires_at DESC LIMIT 1 $$""")

    # Same ownership dance as 0040: the owner needs CREATE only while it takes ownership.
    op.execute("GRANT CREATE ON SCHEMA public TO sanket_platform_writer")
    for signature in WRITER_FUNCTIONS:
        op.execute(f"ALTER FUNCTION public.{signature} OWNER TO sanket_platform_writer")
        op.execute(f"REVOKE ALL ON FUNCTION public.{signature} FROM PUBLIC")
    for signature in APP_CALLABLE:
        op.execute(f"GRANT EXECUTE ON FUNCTION public.{signature} TO sanket_app")
    op.execute("REVOKE CREATE ON SCHEMA public FROM sanket_platform_writer")


def _writer_down() -> None:
    for signature in reversed(WRITER_FUNCTIONS):
        op.execute(f"DROP FUNCTION public.{signature}")
    for table in ("platform_admins", "users", "tenants"):
        op.execute(f"DROP POLICY platform_writer_read ON {table}")
    for table in ("platform_audit_events", "support_access_sessions"):
        op.execute(f"DROP POLICY platform_writer_all ON {table}")
    op.execute("REVOKE SELECT (id, tenant_id, email, full_name, is_active) ON users FROM sanket_platform_writer")
    op.execute("REVOKE SELECT (id, account_kind, status) ON tenants FROM sanket_platform_writer")


def _roles_down() -> None:
    op.execute(
        "DO $$ BEGIN EXECUTE format('REVOKE CONNECT ON DATABASE %I FROM sanket_platform_read', "
        "current_database()); END $$"
    )
    op.execute(
        "REVOKE USAGE ON SCHEMA public FROM sanket_platform_reader, sanket_platform_writer, sanket_platform_read"
    )
    # Roles are cluster-wide and may serve another database: never dropped here (as 0040).


def upgrade() -> None:
    _workspace_kind_up()
    _platform_tables_up()
    _roles_up()
    _writer_up()


def downgrade() -> None:
    _writer_down()
    _platform_tables_down()
    _roles_down()
    _workspace_kind_down()
