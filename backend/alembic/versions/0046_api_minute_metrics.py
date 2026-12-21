"""Per-minute API request metrics per instance, for fleet health (spec §11.2).

No tenant id, user or raw path is stored: only a route group such as "forecasts".
"""

from alembic import op

revision = "0046"
down_revision = "0045"
branch_labels = None
depends_on = None

_PRUNE = "sanket_platform_prune_api_metrics(integer)"


def upgrade() -> None:
    op.execute("""CREATE TABLE platform_api_minute_metrics (
        minute timestamptz NOT NULL,
        instance_id text NOT NULL CHECK (char_length(instance_id) BETWEEN 1 AND 200),
        route_group text NOT NULL CHECK (route_group ~ '^[a-z0-9_-]{1,40}$'),
        requests integer NOT NULL CHECK (requests >= 0),
        errors_4xx integer NOT NULL CHECK (errors_4xx >= 0),
        errors_5xx integer NOT NULL CHECK (errors_5xx >= 0),
        latency_buckets integer[] NOT NULL CHECK (cardinality(latency_buckets) = 9),
        PRIMARY KEY (minute, instance_id, route_group)
    )""")
    op.execute("CREATE INDEX ix_platform_api_minute_metrics_minute ON platform_api_minute_metrics (minute)")
    op.execute("ALTER TABLE platform_api_minute_metrics ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE platform_api_minute_metrics FORCE ROW LEVEL SECURITY")
    op.execute("REVOKE ALL ON platform_api_minute_metrics FROM PUBLIC")
    op.execute("REVOKE ALL ON platform_api_minute_metrics FROM sanket_app")
    op.execute("GRANT INSERT ON platform_api_minute_metrics TO sanket_app")
    op.execute(
        "CREATE POLICY api_metrics_app_insert ON platform_api_minute_metrics "
        "FOR INSERT TO sanket_app WITH CHECK (true)"
    )
    op.execute("GRANT SELECT, DELETE ON platform_api_minute_metrics TO sanket_platform_writer")
    op.execute("""CREATE POLICY api_metrics_writer ON platform_api_minute_metrics
        FOR ALL TO sanket_platform_writer USING (true) WITH CHECK (true)""")
    op.execute("""CREATE FUNCTION public.sanket_platform_prune_api_metrics(p_days integer) RETURNS integer
        LANGUAGE plpgsql VOLATILE SECURITY DEFINER
        SET search_path = pg_catalog, public SET row_security = on AS $$
        DECLARE v_deleted integer;
        BEGIN
            IF p_days IS NULL OR p_days < 1 OR p_days > 90 THEN
                RAISE EXCEPTION 'retention must be 1 to 90 days' USING ERRCODE = '22023';
            END IF;
            DELETE FROM public.platform_api_minute_metrics m
             WHERE m.minute < now() - make_interval(days => p_days);
            GET DIAGNOSTICS v_deleted = ROW_COUNT;
            RETURN v_deleted;
        END $$""")
    op.execute("GRANT CREATE ON SCHEMA public TO sanket_platform_writer")
    op.execute(f"ALTER FUNCTION public.{_PRUNE} OWNER TO sanket_platform_writer")
    op.execute("REVOKE CREATE ON SCHEMA public FROM sanket_platform_writer")
    op.execute(f"REVOKE ALL ON FUNCTION public.{_PRUNE} FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION public.{_PRUNE} TO sanket_app")


def downgrade() -> None:
    op.execute(f"DROP FUNCTION public.{_PRUNE}")
    op.execute("DROP TABLE platform_api_minute_metrics")
