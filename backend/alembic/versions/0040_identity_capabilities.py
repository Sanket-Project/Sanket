"""Replace the caller-controlled RLS bypass with narrow lookup capabilities.

No runtime role receives SUPERUSER, BYPASSRLS, table ownership or membership in
the capability owner. Discovery functions return identifiers only. They cannot
be used to read credentials or modify a customer table.
"""
from alembic import op

revision = "0040"
down_revision = "0039"
branch_labels = None
depends_on = None


_COLUMNS = {
    "tenants": "id,slug,settings,status",
    "users": "id,tenant_id,email,firebase_uid,is_active",
    "invites": "tenant_id,token_hash,status,expires_at",
    "integration_connections": "tenant_id,provider,shop_domain,state,status",
    "subscriptions": "tenant_id,razorpay_subscription_id",
    "webhook_deliveries": "tenant_id,status,next_retry_at",
}


def upgrade():
    op.execute("""DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sanket_identity_lookup') THEN
            CREATE ROLE sanket_identity_lookup NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
        END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sanket_scheduler') THEN
            CREATE ROLE sanket_scheduler LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
        END IF;
    END $$""")
    op.execute("ALTER ROLE sanket_identity_lookup NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT")
    op.execute("ALTER ROLE sanket_scheduler NOSUPERUSER NOBYPASSRLS NOINHERIT")
    op.execute("GRANT USAGE,CREATE ON SCHEMA public TO sanket_identity_lookup")
    op.execute("GRANT USAGE ON SCHEMA public TO sanket_scheduler")
    for table, columns in _COLUMNS.items():
        op.execute(f"GRANT SELECT ({columns}) ON public.{table} TO sanket_identity_lookup")
        op.execute(f"CREATE POLICY capability_lookup ON public.{table} FOR SELECT TO sanket_identity_lookup USING (true)")

    op.execute("""CREATE FUNCTION public.sanket_resolve_tenant(p_kind text,p_key text)
        RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
        SET search_path=pg_catalog,public SET row_security=on AS $$
        DECLARE v_ids uuid[];
        BEGIN
            IF p_key IS NULL OR p_key='' OR length(p_key)>1024 THEN RETURN NULL; END IF;
            CASE p_kind
              WHEN 'slug' THEN SELECT array_agg(id) INTO v_ids FROM public.tenants WHERE slug=p_key;
              WHEN 'uid' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.users WHERE firebase_uid=p_key;
              WHEN 'user_id' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.users WHERE id::text=p_key;
              WHEN 'email' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.users WHERE email=p_key;
              WHEN 'invite' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.invites
                  WHERE token_hash=p_key AND status='pending' AND expires_at>now();
              WHEN 'shopify' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.integration_connections
                  WHERE provider='shopify' AND shop_domain=p_key;
              WHEN 'push' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.integration_connections
                  WHERE provider IN ('rest_api','webhooks') AND status='connected'
                    AND state->'config'->>'push_token_sha256'=p_key;
              WHEN 'subscription' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.subscriptions
                  WHERE razorpay_subscription_id=p_key;
              ELSE RETURN NULL;
            END CASE;
            -- Ambiguous identity must not select an arbitrary workspace.
            IF cardinality(v_ids)=1 THEN RETURN v_ids[1]; END IF;
            RETURN NULL;
        END $$""")
    op.execute("""CREATE FUNCTION public.sanket_email_registered(p_email text)
        RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path=pg_catalog,public SET row_security=on AS $$
        SELECT p_email IS NOT NULL AND length(p_email) BETWEEN 1 AND 320
            AND EXISTS (SELECT 1 FROM public.users WHERE email=p_email)
        $$""")
    op.execute("""CREATE FUNCTION public.sanket_worker_tenants(p_purpose text)
        RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
        SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
            CASE p_purpose
              WHEN 'shopify' THEN RETURN QUERY SELECT DISTINCT tenant_id FROM public.integration_connections
                  WHERE provider='shopify' AND status IN ('connected','syncing');
              WHEN 'whatsapp' THEN RETURN QUERY SELECT id FROM public.tenants
                  WHERE settings->'notifications'->'whatsapp'->>'enabled'='true';
              WHEN 'webhook_retry' THEN RETURN QUERY SELECT DISTINCT tenant_id FROM public.webhook_deliveries
                  WHERE status='pending' AND (next_retry_at IS NULL OR next_retry_at<=now());
              WHEN 'firebase_provision' THEN RETURN QUERY SELECT DISTINCT tenant_id FROM public.users WHERE is_active;
              ELSE RAISE EXCEPTION 'Unknown scheduler purpose';
            END CASE;
        END $$""")
    for signature in ("sanket_resolve_tenant(text,text)", "sanket_email_registered(text)", "sanket_worker_tenants(text)"):
        op.execute(f"ALTER FUNCTION public.{signature} OWNER TO sanket_identity_lookup")
        op.execute(f"REVOKE ALL ON FUNCTION public.{signature} FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION public.sanket_resolve_tenant(text,text) TO sanket_app")
    op.execute("GRANT EXECUTE ON FUNCTION public.sanket_email_registered(text) TO sanket_app")
    op.execute("GRANT EXECUTE ON FUNCTION public.sanket_worker_tenants(text) TO sanket_scheduler")
    op.execute("REVOKE CREATE ON SCHEMA public FROM sanket_identity_lookup")
    # Keep the helper so existing policies and migration rollback dependencies
    # remain valid. The session setting is no longer an authorization source.
    op.execute("""CREATE OR REPLACE FUNCTION public.bypass_rls() RETURNS boolean
        LANGUAGE sql STABLE PARALLEL SAFE AS $$ SELECT false $$""")


def downgrade():
    op.execute("""CREATE OR REPLACE FUNCTION public.bypass_rls() RETURNS boolean
        LANGUAGE sql STABLE PARALLEL SAFE AS $$
        SELECT COALESCE(current_setting('app.bypass_rls',true)='true',false) $$""")
    op.execute("DROP FUNCTION public.sanket_worker_tenants(text)")
    op.execute("DROP FUNCTION public.sanket_email_registered(text)")
    op.execute("DROP FUNCTION public.sanket_resolve_tenant(text,text)")
    for table, columns in _COLUMNS.items():
        op.execute(f"DROP POLICY capability_lookup ON public.{table}")
        op.execute(f"REVOKE SELECT ({columns}) ON public.{table} FROM sanket_identity_lookup")  # noqa: S608 - fixed migration identifiers
    op.execute("REVOKE USAGE ON SCHEMA public FROM sanket_identity_lookup,sanket_scheduler")
    # Roles are cluster-wide and may serve another database on this cluster.
    # Remove only this database's capabilities, never another DB's role.
