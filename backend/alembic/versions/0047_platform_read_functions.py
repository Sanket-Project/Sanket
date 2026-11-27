"""Cross-tenant platform read functions (spec §5.2, §5.3).

sanket_platform_reader (NOLOGIN) owns every function and holds only the column
grants they need. sanket_platform_read (LOGIN, PLATFORM_DATABASE_URL) may only
EXECUTE them. They return directory columns and aggregates. None returns row
contents, free-text errors, settings blobs, tokens or secrets.
"""

# ruff: noqa: S608 -- SQL contains only fixed migration identifiers.
from alembic import op

revision = "0047"
down_revision = "0046"
branch_labels = None
depends_on = None

_DEFINER = "STABLE SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = on"
_NOT_OPERATOR = "t.account_kind <> 'operator'"
_IMPORT_ACTIONS = "('integration.upload', 'import.confirmed', 'import.plan_confirmed')"

READER_COLUMNS = {
    "tenants": "id, slug, display_name, account_kind, industry, status, tier, created_at, trial_ends_at, "
               "contract_ends_at, max_skus, max_users, settings",
    "users": "id, tenant_id, email, full_name, role, is_active, last_login_at, created_at",
    "invites": "tenant_id, status, expires_at, created_at",
    "skus": "tenant_id, is_active",
    "products": "tenant_id",
    "locations": "tenant_id, is_active",
    "historical_sales": "tenant_id, sale_time",
    "subscriptions": "id, tenant_id, plan_id, status, current_period_start, current_period_end, "
                     "cancel_at_period_end, cancelled_at, created_at, metadata",
    "plans": "id, display_name, base_price_cents, billing_interval, razorpay_plan_id",
    "integration_connections": "id, tenant_id, provider, status, last_sync_at, last_sync_status, error_code, "
                               "status_changed_at, created_at",
    "forecast_runs": "id, tenant_id, status, created_at, started_at, completed_at, horizon_weeks, error_code, "
                     "metrics",
    "hybrid_forecast_runs": "id, tenant_id, status, created_at, completed_at, horizon_weeks, error_code, "
                            "trigger_source",
    "model_release_state": "tenant_id, industry, active_version, previous_version, updated_at",
    "model_release_jobs": "id, tenant_id, industry, kind, status, created_at, updated_at, attempt, horizon_weeks, "
                          "error_code, lease_expires_at, artifact_version, report",
    "usage_events": "tenant_id, meter, quantity, occurred_at, metadata",
    "audit_log": "tenant_id, action, entity_type, occurred_at",
    "external_signals": "tenant_id, created_at",
    "platform_audit_events": "id, occurred_at, actor_user_id, actor_email, actor_role, action, target_type, "
                             "target_id, tenant_id, outcome, detail, ip_address, user_agent, request_id",
    "platform_api_minute_metrics": "minute, instance_id, route_group, requests, errors_4xx, errors_5xx, "
                                   "latency_buckets",
}

HELPERS = {
    "sanket_platform_jnum(jsonb)": """CREATE FUNCTION public.sanket_platform_jnum(p jsonb) RETURNS numeric
        LANGUAGE sql IMMUTABLE AS $$
        SELECT CASE WHEN jsonb_typeof(p) = 'number' THEN (p #>> '{}')::numeric END $$""",
    "sanket_platform_jbool(jsonb)": """CREATE FUNCTION public.sanket_platform_jbool(p jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE AS $$
        SELECT CASE WHEN jsonb_typeof(p) = 'boolean' THEN (p #>> '{}')::boolean END $$""",
    "sanket_platform_jtime(text)": """CREATE FUNCTION public.sanket_platform_jtime(p text) RETURNS timestamptz
        LANGUAGE plpgsql STABLE AS $$
        BEGIN RETURN p::timestamptz; EXCEPTION WHEN others THEN RETURN NULL; END $$""",
}

DIRECTORY_FUNCTIONS = {
    "sanket_platform_tenants()": f"""CREATE FUNCTION public.sanket_platform_tenants()
        RETURNS TABLE(tenant_id uuid, slug text, display_name text, account_kind text, industry text,
                      status text, tier text, created_at timestamptz, trial_ends_at timestamptz,
                      contract_ends_at timestamptz, max_skus integer, max_users integer,
                      onboarding_status text, onboarding_completed_at timestamptz)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT t.id, t.slug::text, t.display_name, t.account_kind::text, t.industry::text, t.status::text,
               t.tier::text, t.created_at, t.trial_ends_at, t.contract_ends_at, t.max_skus,
               t.max_users::integer, t.settings->'onboarding'->>'status',
               public.sanket_platform_jtime(t.settings->'onboarding'->>'completed_at')
        FROM public.tenants t WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_tenant_stats()": f"""CREATE FUNCTION public.sanket_platform_tenant_stats()
        RETURNS TABLE(tenant_id uuid, users_active integer, users_total integer, last_login_at timestamptz,
                      pending_invites integer, active_skus integer, products integer, active_locations integer,
                      sales_rows bigint, first_sale_at timestamptz, last_sale_at timestamptz,
                      last_import_at timestamptz, integrations_connected integer, integrations_in_error integer)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT t.id,
            (SELECT count(*) FILTER (WHERE u.is_active)::integer FROM public.users u WHERE u.tenant_id = t.id),
            (SELECT count(*)::integer FROM public.users u WHERE u.tenant_id = t.id),
            (SELECT max(u.last_login_at) FROM public.users u WHERE u.tenant_id = t.id AND u.is_active),
            (SELECT count(*)::integer FROM public.invites i
              WHERE i.tenant_id = t.id AND i.status::text = 'pending' AND i.expires_at > now()),
            (SELECT count(*)::integer FROM public.skus s WHERE s.tenant_id = t.id AND s.is_active),
            (SELECT count(*)::integer FROM public.products p WHERE p.tenant_id = t.id),
            (SELECT count(*)::integer FROM public.locations l WHERE l.tenant_id = t.id AND l.is_active),
            hs.sales_rows, hs.first_sale_at, hs.last_sale_at,
            (SELECT max(a.occurred_at) FROM public.audit_log a
              WHERE a.tenant_id = t.id AND a.action IN {_IMPORT_ACTIONS}),
            (SELECT count(*) FILTER (WHERE c.status IN ('connected', 'syncing'))::integer
               FROM public.integration_connections c WHERE c.tenant_id = t.id),
            (SELECT count(*) FILTER (WHERE c.status = 'error')::integer
               FROM public.integration_connections c WHERE c.tenant_id = t.id)
        FROM public.tenants t
        LEFT JOIN LATERAL (SELECT count(*) AS sales_rows, min(h.sale_time) AS first_sale_at,
                                  max(h.sale_time) AS last_sale_at
                           FROM public.historical_sales h WHERE h.tenant_id = t.id) hs ON true
        WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_subscriptions()": f"""CREATE FUNCTION public.sanket_platform_subscriptions()
        RETURNS TABLE(subscription_id uuid, tenant_id uuid, plan_id text, plan_name text,
                      plan_price_cents integer, billing_interval text, razorpay_billed boolean, status text,
                      current_period_start timestamptz, current_period_end timestamptz,
                      cancel_at_period_end boolean, cancelled_at timestamptz, created_at timestamptz,
                      contract_reference text, is_current boolean)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT s.id, s.tenant_id, s.plan_id, p.display_name, p.base_price_cents, p.billing_interval,
               p.razorpay_plan_id IS NOT NULL, s.status::text, s.current_period_start, s.current_period_end,
               s.cancel_at_period_end, s.cancelled_at, s.created_at, s.metadata->'contract'->>'reference',
               s.id = (SELECT s2.id FROM public.subscriptions s2 WHERE s2.tenant_id = s.tenant_id
                       ORDER BY s2.created_at DESC, s2.id DESC LIMIT 1)
        FROM public.subscriptions s
        JOIN public.plans p ON p.id = s.plan_id
        JOIN public.tenants t ON t.id = s.tenant_id
        WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_users(text,uuid,text,boolean,integer,integer)": f"""CREATE FUNCTION
        public.sanket_platform_users(p_query text, p_tenant uuid, p_role text, p_active boolean,
                                     p_limit integer, p_offset integer)
        RETURNS TABLE(user_id uuid, tenant_id uuid, email text, full_name text, role text, is_active boolean,
                      last_login_at timestamptz, created_at timestamptz, total bigint)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT u.id, u.tenant_id, u.email::text, u.full_name, u.role::text, u.is_active, u.last_login_at,
               u.created_at, count(*) OVER ()
        FROM public.users u JOIN public.tenants t ON t.id = u.tenant_id
        WHERE {_NOT_OPERATOR}
          AND (p_query IS NULL OR strpos(lower(u.email::text), lower(p_query)) > 0
               OR strpos(lower(u.full_name), lower(p_query)) > 0)
          AND (p_tenant IS NULL OR u.tenant_id = p_tenant)
          AND (p_role IS NULL OR u.role::text = p_role)
          AND (p_active IS NULL OR u.is_active = p_active)
        ORDER BY u.created_at DESC, u.id
        LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0) $$""",
    "sanket_platform_integrations()": f"""CREATE FUNCTION public.sanket_platform_integrations()
        RETURNS TABLE(connection_id uuid, tenant_id uuid, provider text, status text, last_sync_at timestamptz,
                      last_sync_status text, error_code text, status_changed_at timestamptz,
                      created_at timestamptz)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT c.id, c.tenant_id, c.provider, c.status, c.last_sync_at, c.last_sync_status, c.error_code,
               c.status_changed_at, c.created_at
        FROM public.integration_connections c JOIN public.tenants t ON t.id = c.tenant_id
        WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_search(text)": f"""CREATE FUNCTION public.sanket_platform_search(p_query text)
        RETURNS TABLE(kind text, id uuid, tenant_id uuid, label text, secondary text)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT r.kind, r.id, r.tenant_id, r.label, r.secondary FROM (
            SELECT 'tenant'::text AS kind, t.id AS id, t.id AS tenant_id, t.display_name AS label,
                   t.slug::text AS secondary
            FROM public.tenants t
            WHERE {_NOT_OPERATOR}
              AND (strpos(lower(t.display_name), lower(p_query)) > 0
                   OR strpos(lower(t.slug::text), lower(p_query)) > 0 OR t.id::text = p_query)
            UNION ALL
            SELECT 'user', u.id, u.tenant_id, u.email::text, u.full_name
            FROM public.users u JOIN public.tenants t ON t.id = u.tenant_id
            WHERE {_NOT_OPERATOR}
              AND (strpos(lower(u.email::text), lower(p_query)) > 0
                   OR strpos(lower(u.full_name), lower(p_query)) > 0)
        ) r
        WHERE char_length(coalesce(p_query, '')) >= 2
        ORDER BY r.kind, r.label
        LIMIT 20 $$""",
    "sanket_platform_customer_actions(integer)": f"""CREATE FUNCTION
        public.sanket_platform_customer_actions(p_limit integer)
        RETURNS TABLE(tenant_id uuid, action text, entity_type text, occurred_at timestamptz)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT a.tenant_id, a.action, a.entity_type, a.occurred_at
        FROM public.audit_log a JOIN public.tenants t ON t.id = a.tenant_id
        WHERE t.account_kind = 'customer'
        ORDER BY a.occurred_at DESC
        LIMIT least(greatest(p_limit, 1), 100) $$""",
    "sanket_platform_audit_events(uuid,text,uuid,text,timestamptz,timestamptz,integer,integer)": f"""CREATE FUNCTION
        public.sanket_platform_audit_events(p_actor uuid, p_action text, p_tenant uuid, p_outcome text,
                                            p_from timestamptz, p_to timestamptz, p_limit integer,
                                            p_offset integer)
        RETURNS TABLE(id bigint, occurred_at timestamptz, actor_user_id uuid, actor_email text, actor_role text,
                      action text, target_type text, target_id text, tenant_id uuid, outcome text,
                      detail jsonb, ip_address inet, user_agent text, request_id text, total bigint)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT e.id, e.occurred_at, e.actor_user_id, e.actor_email::text, e.actor_role, e.action,
               e.target_type, e.target_id, e.tenant_id, e.outcome, e.detail, e.ip_address, e.user_agent,
               e.request_id, count(*) OVER ()
        FROM public.platform_audit_events e
        WHERE (p_actor IS NULL OR e.actor_user_id = p_actor)
          AND (p_action IS NULL OR e.action = p_action OR starts_with(e.action, p_action || '.'))
          AND (p_tenant IS NULL OR e.tenant_id = p_tenant)
          AND (p_outcome IS NULL OR e.outcome = p_outcome)
          AND (p_from IS NULL OR e.occurred_at >= p_from)
          AND (p_to IS NULL OR e.occurred_at < p_to)
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0) $$""",
}


ACTIVITY_FUNCTIONS = {
    "sanket_platform_jobs(timestamptz,integer)": f"""CREATE FUNCTION
        public.sanket_platform_jobs(p_since timestamptz, p_limit integer)
        RETURNS TABLE(job_id uuid, tenant_id uuid, kind text, status text, created_at timestamptz,
                      started_at timestamptz, updated_at timestamptz, completed_at timestamptz,
                      attempt integer, horizon_weeks integer, error_code text, trigger_source text,
                      stale boolean)
        LANGUAGE sql {_DEFINER} AS $$
        WITH jobs AS (
            SELECT f.id AS job_id, f.tenant_id AS tenant_id, 'forecast'::text AS kind,
                   f.status::text AS status, f.created_at AS created_at, f.started_at AS started_at,
                   NULL::timestamptz AS updated_at, f.completed_at AS completed_at, NULL::integer AS attempt,
                   f.horizon_weeks::integer AS horizon_weeks, f.error_code AS error_code,
                   NULL::text AS trigger_source,
                   (f.status::text = 'pending' AND f.created_at < now() - interval '15 minutes')
                   OR (f.status::text = 'running'
                       AND COALESCE(f.started_at, f.created_at) < now() - interval '20 minutes') AS stale
            FROM public.forecast_runs f
            WHERE f.created_at >= p_since OR f.status::text IN ('pending', 'running')
            UNION ALL
            SELECT h.id, h.tenant_id, 'hybrid', h.status, h.created_at, NULL, NULL, h.completed_at, NULL,
                   h.horizon_weeks, h.error_code, h.trigger_source,
                   (h.status = 'pending' AND h.created_at < now() - interval '15 minutes')
                   OR (h.status = 'running' AND h.created_at < now() - interval '20 minutes')
            FROM public.hybrid_forecast_runs h
            WHERE h.created_at >= p_since OR h.status IN ('pending', 'running')
            UNION ALL
            SELECT j.id, j.tenant_id, 'model_' || j.kind, j.status, j.created_at, NULL, j.updated_at,
                   CASE WHEN j.status IN ('succeeded', 'failed') THEN j.updated_at END, j.attempt,
                   j.horizon_weeks, j.error_code, NULL,
                   (j.status = 'running' AND j.lease_expires_at <= now())
                   OR (j.status = 'queued' AND j.created_at < now() - interval '15 minutes')
            FROM public.model_release_jobs j
            WHERE j.created_at >= p_since OR j.status IN ('queued', 'running')
        )
        SELECT jb.job_id, jb.tenant_id, jb.kind, jb.status, jb.created_at, jb.started_at, jb.updated_at,
               jb.completed_at, jb.attempt, jb.horizon_weeks, jb.error_code, jb.trigger_source, jb.stale
        FROM jobs jb JOIN public.tenants t ON t.id = jb.tenant_id
        WHERE {_NOT_OPERATOR}
        ORDER BY jb.created_at DESC, jb.job_id
        LIMIT least(greatest(p_limit, 1), 500) $$""",
    "sanket_platform_models()": f"""CREATE FUNCTION public.sanket_platform_models()
        RETURNS TABLE(tenant_id uuid, industry text, active_version text, previous_version text,
                      release_updated_at timestamptz, last_evaluated_at timestamptz, evaluated_kind text,
                      cohort_size integer, nominal_coverage numeric, coverage numeric, pinball numeric,
                      promotable boolean, failed_requirements text[], last_forecast_at timestamptz,
                      forecast_source text, checkpoint_revision text, served_artifact_version text)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT t.id, t.industry::text, st.active_version, st.previous_version, st.updated_at,
               ev.updated_at, ev.kind,
               public.sanket_platform_jnum(ev.report->'cohort_size')::integer,
               public.sanket_platform_jnum(ev.report->'nominal_coverage'),
               public.sanket_platform_jnum(ev.report->'calibrated'->'coverage'),
               public.sanket_platform_jnum(ev.report->'calibrated'->'pinball'),
               public.sanket_platform_jbool(ev.report->'promotable'),
               ARRAY(SELECT g->>'requirement'
                     FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev.report->'gate') = 'array'
                                                    THEN ev.report->'gate' ELSE '[]'::jsonb END) g
                     WHERE public.sanket_platform_jbool(g->'passed') IS FALSE),
               fr.completed_at, COALESCE(fr.metrics->>'source', fr.metrics->>'model'),
               fr.metrics->'model_lineage'->>'weights_revision',
               fr.metrics->'model_lineage'->>'artifact_version'
        FROM public.tenants t
        LEFT JOIN public.model_release_state st ON st.tenant_id = t.id AND st.industry = t.industry
        LEFT JOIN LATERAL (
            SELECT j.updated_at, j.kind, j.report FROM public.model_release_jobs j
            WHERE j.tenant_id = t.id AND j.industry = t.industry AND j.status = 'succeeded'
              AND j.report IS NOT NULL
            ORDER BY j.updated_at DESC, j.id DESC LIMIT 1) ev ON true
        LEFT JOIN LATERAL (
            SELECT f.completed_at, f.metrics FROM public.forecast_runs f
            WHERE f.tenant_id = t.id AND f.status::text = 'completed'
            ORDER BY f.completed_at DESC NULLS LAST, f.id DESC LIMIT 1) fr ON true
        WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_usage()": f"""CREATE FUNCTION public.sanket_platform_usage()
        RETURNS TABLE(tenant_id uuid, period_start timestamptz, api_requests numeric,
                      api_first_recorded_at timestamptz, forecast_runs_30d integer, hybrid_runs_30d integer,
                      imports_30d integer, signal_rows_30d integer)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT t.id, ps.period_start,
            (SELECT COALESCE(sum(e.quantity), 0) FROM public.usage_events e
              WHERE e.tenant_id = t.id AND e.meter = 'api_request' AND e.occurred_at >= ps.period_start),
            (SELECT min(e.occurred_at) FROM public.usage_events e
              WHERE e.tenant_id = t.id AND e.meter = 'api_request'),
            (SELECT count(*)::integer FROM public.forecast_runs f
              WHERE f.tenant_id = t.id AND f.created_at >= now() - interval '30 days'),
            (SELECT count(*)::integer FROM public.hybrid_forecast_runs h
              WHERE h.tenant_id = t.id AND h.created_at >= now() - interval '30 days'),
            (SELECT count(*)::integer FROM public.audit_log a
              WHERE a.tenant_id = t.id AND a.occurred_at >= now() - interval '30 days'
                AND a.action IN {_IMPORT_ACTIONS}),
            (SELECT count(*)::integer FROM public.external_signals s
              WHERE s.tenant_id = t.id AND s.created_at >= now() - interval '30 days')
        FROM public.tenants t
        CROSS JOIN LATERAL (
            SELECT COALESCE(
                (SELECT s.current_period_start FROM public.subscriptions s WHERE s.tenant_id = t.id
                 ORDER BY s.created_at DESC, s.id DESC LIMIT 1),
                date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS period_start) ps
        WHERE {_NOT_OPERATOR} $$""",
    "sanket_platform_module_usage(integer)": f"""CREATE FUNCTION
        public.sanket_platform_module_usage(p_days integer)
        RETURNS TABLE(tenant_id uuid, module text, requests numeric, last_seen_at timestamptz)
        LANGUAGE sql {_DEFINER} AS $$
        SELECT e.tenant_id, e.metadata->>'module', sum(e.quantity), max(e.occurred_at)
        FROM public.usage_events e JOIN public.tenants t ON t.id = e.tenant_id
        WHERE {_NOT_OPERATOR} AND e.meter = 'api_request' AND e.metadata ? 'module'
          AND e.occurred_at >= now() - make_interval(days => least(greatest(p_days, 1), 90))
        GROUP BY e.tenant_id, e.metadata->>'module' $$""",
    "sanket_platform_api_metrics(timestamptz,timestamptz)": f"""CREATE FUNCTION
        public.sanket_platform_api_metrics(p_from timestamptz, p_to timestamptz)
        RETURNS TABLE(minute timestamptz, route_group text, instances integer, requests bigint,
                      errors_4xx bigint, errors_5xx bigint, latency_buckets bigint[])
        LANGUAGE sql {_DEFINER} AS $$
        WITH picked AS (
            SELECT m.minute, m.instance_id, m.route_group, m.requests, m.errors_4xx, m.errors_5xx,
                   m.latency_buckets
            FROM public.platform_api_minute_metrics m
            WHERE m.minute >= p_from AND m.minute < p_to AND p_to - p_from <= interval '8 days'),
        buckets AS (
            SELECT p.minute, p.route_group, b.ord, sum(b.value)::bigint AS value
            FROM picked p, unnest(p.latency_buckets) WITH ORDINALITY AS b(value, ord)
            GROUP BY p.minute, p.route_group, b.ord)
        SELECT p.minute, p.route_group, count(DISTINCT p.instance_id)::integer, sum(p.requests)::bigint,
               sum(p.errors_4xx)::bigint, sum(p.errors_5xx)::bigint,
               (SELECT array_agg(bk.value ORDER BY bk.ord) FROM buckets bk
                WHERE bk.minute = p.minute AND bk.route_group = p.route_group)
        FROM picked p
        GROUP BY p.minute, p.route_group
        ORDER BY p.minute, p.route_group $$""",
}


def _grants_up() -> None:
    for table, columns in READER_COLUMNS.items():
        op.execute(f"GRANT SELECT ({columns}) ON public.{table} TO sanket_platform_reader")
        op.execute(
            f"CREATE POLICY platform_reader_read ON public.{table} "
            "FOR SELECT TO sanket_platform_reader USING (true)"
        )


def _grants_down() -> None:
    for table, columns in READER_COLUMNS.items():
        op.execute(f"DROP POLICY platform_reader_read ON public.{table}")
        op.execute(f"REVOKE SELECT ({columns}) ON public.{table} FROM sanket_platform_reader")


def _create(functions: dict[str, str], *, executable: bool) -> None:
    op.execute("GRANT CREATE ON SCHEMA public TO sanket_platform_reader")
    for signature, sql in functions.items():
        op.execute(sql)
        op.execute(f"ALTER FUNCTION public.{signature} OWNER TO sanket_platform_reader")
        op.execute(f"REVOKE ALL ON FUNCTION public.{signature} FROM PUBLIC")
        if executable:
            op.execute(f"GRANT EXECUTE ON FUNCTION public.{signature} TO sanket_platform_read")
    op.execute("REVOKE CREATE ON SCHEMA public FROM sanket_platform_reader")


def _drop(functions: dict[str, str]) -> None:
    for signature in reversed(list(functions)):
        op.execute(f"DROP FUNCTION public.{signature}")


def upgrade() -> None:
    _grants_up()
    _create(HELPERS, executable=False)
    _create(DIRECTORY_FUNCTIONS, executable=True)
    _create(ACTIVITY_FUNCTIONS, executable=True)


def downgrade() -> None:
    _drop(ACTIVITY_FUNCTIONS)
    _drop(DIRECTORY_FUNCTIONS)
    _drop(HELPERS)
    _grants_down()
