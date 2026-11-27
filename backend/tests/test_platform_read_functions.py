"""Cross-tenant read functions return only the spec's columns (spec §5.2, §5.3)."""

from __future__ import annotations

import json
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from tests.platform_fixtures import operator_tenant, platform_db  # noqa: F401

TS = "timestamp with time zone"
EXPECTED_RESULTS = {
    "sanket_platform_tenants()":
        f"TABLE(tenant_id uuid, slug text, display_name text, account_kind text, industry text, status text, "
        f"tier text, created_at {TS}, trial_ends_at {TS}, contract_ends_at {TS}, max_skus integer, "
        f"max_users integer, onboarding_status text, onboarding_completed_at {TS})",
    "sanket_platform_tenant_stats()":
        f"TABLE(tenant_id uuid, users_active integer, users_total integer, last_login_at {TS}, "
        f"pending_invites integer, active_skus integer, products integer, active_locations integer, "
        f"sales_rows bigint, first_sale_at {TS}, last_sale_at {TS}, last_import_at {TS}, "
        f"integrations_connected integer, integrations_in_error integer)",
    "sanket_platform_subscriptions()":
        f"TABLE(subscription_id uuid, tenant_id uuid, plan_id text, plan_name text, plan_price_cents integer, "
        f"billing_interval text, razorpay_billed boolean, status text, current_period_start {TS}, "
        f"current_period_end {TS}, cancel_at_period_end boolean, cancelled_at {TS}, created_at {TS}, "
        f"contract_reference text, is_current boolean)",
    "sanket_platform_users(text,uuid,text,boolean,integer,integer)":
        f"TABLE(user_id uuid, tenant_id uuid, email text, full_name text, role text, is_active boolean, "
        f"last_login_at {TS}, created_at {TS}, total bigint)",
    "sanket_platform_integrations()":
        f"TABLE(connection_id uuid, tenant_id uuid, provider text, status text, last_sync_at {TS}, "
        f"last_sync_status text, error_code text, status_changed_at {TS}, created_at {TS})",
    "sanket_platform_search(text)":
        "TABLE(kind text, id uuid, tenant_id uuid, label text, secondary text)",
    "sanket_platform_customer_actions(integer)":
        f"TABLE(tenant_id uuid, action text, entity_type text, occurred_at {TS})",
    "sanket_platform_audit_events(uuid,text,uuid,text,timestamptz,timestamptz,integer,integer)":
        f"TABLE(id bigint, occurred_at {TS}, actor_user_id uuid, actor_email text, actor_role text, "
        f"action text, target_type text, target_id text, tenant_id uuid, outcome text, detail jsonb, "
        f"ip_address inet, user_agent text, request_id text, total bigint)",
}
CALLS = {
    "sanket_platform_tenants()": "SELECT * FROM sanket_platform_tenants()",
    "sanket_platform_tenant_stats()": "SELECT * FROM sanket_platform_tenant_stats()",
    "sanket_platform_subscriptions()": "SELECT * FROM sanket_platform_subscriptions()",
    "sanket_platform_users(text,uuid,text,boolean,integer,integer)":
        "SELECT * FROM sanket_platform_users(NULL, NULL, NULL, NULL, 100, 0)",
    "sanket_platform_integrations()": "SELECT * FROM sanket_platform_integrations()",
    "sanket_platform_search(text)": "SELECT * FROM sanket_platform_search('canary')",
    "sanket_platform_customer_actions(integer)": "SELECT * FROM sanket_platform_customer_actions(100)",
    "sanket_platform_audit_events(uuid,text,uuid,text,timestamptz,timestamptz,integer,integer)":
        "SELECT * FROM sanket_platform_audit_events(NULL, NULL, NULL, NULL, NULL, NULL, 100, 0)",
}
EXPECTED_RESULTS.update({
    "sanket_platform_jobs(timestamptz,integer)":
        f"TABLE(job_id uuid, tenant_id uuid, kind text, status text, created_at {TS}, started_at {TS}, "
        f"updated_at {TS}, completed_at {TS}, attempt integer, horizon_weeks integer, error_code text, "
        f"trigger_source text, stale boolean)",
    "sanket_platform_models()":
        f"TABLE(tenant_id uuid, industry text, active_version text, previous_version text, "
        f"release_updated_at {TS}, last_evaluated_at {TS}, evaluated_kind text, cohort_size integer, "
        f"nominal_coverage numeric, coverage numeric, pinball numeric, promotable boolean, "
        f"failed_requirements text[], last_forecast_at {TS}, forecast_source text, checkpoint_revision text, "
        f"served_artifact_version text)",
    "sanket_platform_usage()":
        f"TABLE(tenant_id uuid, period_start {TS}, api_requests numeric, api_first_recorded_at {TS}, "
        f"forecast_runs_30d integer, hybrid_runs_30d integer, imports_30d integer, signal_rows_30d integer)",
    "sanket_platform_module_usage(integer)":
        f"TABLE(tenant_id uuid, module text, requests numeric, last_seen_at {TS})",
    "sanket_platform_api_metrics(timestamptz,timestamptz)":
        f"TABLE(minute {TS}, route_group text, instances integer, requests bigint, errors_4xx bigint, "
        f"errors_5xx bigint, latency_buckets bigint[])",
})
CALLS.update({
    "sanket_platform_jobs(timestamptz,integer)":
        "SELECT * FROM sanket_platform_jobs(now() - interval '30 days', 500)",
    "sanket_platform_models()": "SELECT * FROM sanket_platform_models()",
    "sanket_platform_usage()": "SELECT * FROM sanket_platform_usage()",
    "sanket_platform_module_usage(integer)": "SELECT * FROM sanket_platform_module_usage(30)",
    "sanket_platform_api_metrics(timestamptz,timestamptz)":
        "SELECT * FROM sanket_platform_api_metrics(now() - interval '1 day', now())",
})
CANARIES = (
    "CANARY-SKU-7731", "Canary product 7731", "canary-settings-secret-7731",
    "canary-integration-error-7731", "canary-audit-value-7731", "777.77",
)


@pytest.mark.parametrize("signature", sorted(EXPECTED_RESULTS))
async def test_function_returns_exactly_the_spec_columns(db_session, signature):
    result = await db_session.scalar(
        text("SELECT pg_get_function_result(to_regprocedure(:sig))"), {"sig": f"public.{signature}"}
    )
    assert result == EXPECTED_RESULTS[signature]


@pytest.mark.parametrize("signature", sorted(EXPECTED_RESULTS))
async def test_only_the_platform_read_role_may_execute(db_session, signature):
    owner = await db_session.scalar(text(
        "SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = to_regprocedure(:sig)"
    ), {"sig": f"public.{signature}"})
    assert owner == "sanket_platform_reader"
    for role, allowed in (("sanket_platform_read", True), ("sanket_app", False), ("sanket_scheduler", False)):
        granted = await db_session.scalar(
            text("SELECT has_function_privilege(:role, to_regprocedure(:sig), 'EXECUTE')"),
            {"role": role, "sig": f"public.{signature}"},
        )
        assert granted is allowed, (role, signature)


async def test_platform_read_role_cannot_select_any_table(platform_db):
    for table in ("tenants", "users", "skus", "historical_sales", "platform_audit_events"):
        with pytest.raises(DBAPIError, match="permission denied"):
            async with platform_db.platform_engine.begin() as conn:
                await conn.execute(text(f"SELECT 1 FROM {table} LIMIT 1"))  # noqa: S608


async def _seed_canary_tenant(db_session) -> uuid.UUID:
    tenant_id = uuid.uuid4()
    await db_session.execute(text(
        "INSERT INTO tenants (id, slug, display_name, tier, status, industry, settings) "
        "VALUES (:id, :slug, 'Canary Retail', 'growth', 'active', 'fashion', CAST(:settings AS jsonb))"
    ), {"id": tenant_id, "slug": f"canary-{tenant_id.hex[:8]}",
        "settings": json.dumps({"secret": "canary-settings-secret-7731", "onboarding": {"status": "complete"}})})
    product_id = uuid.uuid4()
    await db_session.execute(text(
        "INSERT INTO products (id, tenant_id, industry, name, category, status) "
        "VALUES (:id, :t, 'fashion', 'Canary product 7731', 'tops', 'active')"
    ), {"id": product_id, "t": tenant_id})
    await db_session.execute(text(
        "INSERT INTO skus (id, tenant_id, product_id, industry, sku_code, unit_price, currency, is_active) "
        "VALUES (:id, :t, :p, 'fashion', 'CANARY-SKU-7731', 777.77, 'INR', TRUE)"
    ), {"id": uuid.uuid4(), "t": tenant_id, "p": product_id})
    await db_session.execute(text(
        "INSERT INTO integration_connections (id, tenant_id, provider, status, target_industry, error_message, "
        "error_code, state, last_sync_stats) VALUES (:id, :t, 'shopify', 'error', 'fashion', "
        "'canary-integration-error-7731', 'auth_failed', '{}'::jsonb, '{}'::jsonb)"
    ), {"id": uuid.uuid4(), "t": tenant_id})
    await db_session.execute(text(
        "INSERT INTO audit_log (tenant_id, action, entity_type, new_value) "
        "VALUES (:t, 'import.confirmed', 'import', CAST(:v AS jsonb))"
    ), {"t": tenant_id, "v": json.dumps({"note": "canary-audit-value-7731"})})
    await db_session.commit()
    return tenant_id


async def test_read_functions_never_return_row_contents(db_session, platform_db, operator_tenant):
    tenant_id = await _seed_canary_tenant(db_session)
    seen_tenant = False
    async with platform_db.platform_engine.begin() as conn:
        for signature, sql in CALLS.items():
            rows = [dict(r) for r in (await conn.execute(text(sql))).mappings()]
            blob = json.dumps(rows, default=str)
            for canary in CANARIES:
                assert canary not in blob, (signature, canary)
            if not signature.startswith("sanket_platform_audit_events"):
                assert str(operator_tenant) not in blob, signature
            seen_tenant = seen_tenant or str(tenant_id) in blob
    assert seen_tenant


async def test_tenant_stats_counts_the_seeded_rows(db_session, platform_db):
    tenant_id = await _seed_canary_tenant(db_session)
    async with platform_db.platform_engine.begin() as conn:
        row = (await conn.execute(
            text("SELECT * FROM sanket_platform_tenant_stats() WHERE tenant_id = :t"), {"t": tenant_id}
        )).mappings().one()
    assert row["active_skus"] == 1
    assert row["products"] == 1
    assert row["integrations_in_error"] == 1
    assert row["last_import_at"] is not None
    assert row["sales_rows"] == 0


async def test_search_needs_two_characters(platform_db):
    async with platform_db.platform_engine.begin() as conn:
        assert (await conn.execute(text("SELECT * FROM sanket_platform_search('c')"))).all() == []


async def test_models_reads_evidence_numbers_and_failed_gates(db_session, platform_db, make_tenant):
    tenant_id = await make_tenant()
    report = {
        "cohort_size": 312, "nominal_coverage": 0.8, "promotable": False,
        "calibrated": {"coverage": 0.71, "pinball": 3.25, "rows": 312},
        "gate": [{"requirement": "coverage_within_band", "passed": False, "detail": "x"},
                 {"requirement": "beats_baseline", "passed": True, "detail": "y"}],
    }
    await db_session.execute(text(
        "INSERT INTO model_release_jobs (tenant_id, industry, kind, status, horizon_weeks, report) "
        "VALUES (:t, 'fashion', 'evaluate', 'succeeded', 12, CAST(:r AS jsonb))"
    ), {"t": tenant_id, "r": json.dumps(report)})
    await db_session.commit()
    async with platform_db.platform_engine.begin() as conn:
        row = (await conn.execute(
            text("SELECT * FROM sanket_platform_models() WHERE tenant_id = :t"), {"t": tenant_id}
        )).mappings().one()
    assert row["cohort_size"] == 312
    assert float(row["coverage"]) == pytest.approx(0.71)
    assert float(row["nominal_coverage"]) == pytest.approx(0.8)
    assert float(row["pinball"]) == pytest.approx(3.25)
    assert row["promotable"] is False
    assert row["failed_requirements"] == ["coverage_within_band"]
    assert row["active_version"] is None
    assert row["last_forecast_at"] is None


async def test_jobs_flags_a_stale_release_job(db_session, platform_db, make_tenant):
    tenant_id = await make_tenant()
    await db_session.execute(text(
        "INSERT INTO model_release_jobs "
        "(tenant_id, industry, kind, status, horizon_weeks, lease_expires_at, created_at) "
        "VALUES (:t, 'fashion', 'train', 'running', 12, now() - interval '1 minute', now() - interval '2 hours')"
    ), {"t": tenant_id})
    await db_session.commit()
    async with platform_db.platform_engine.begin() as conn:
        rows = (await conn.execute(text(
            "SELECT kind, stale FROM sanket_platform_jobs(now() - interval '1 day', 500) WHERE tenant_id = :t"
        ), {"t": tenant_id})).all()
    assert [tuple(r) for r in rows] == [("model_train", True)]


async def test_usage_reports_no_api_history_as_null_first_record(platform_db, make_tenant):
    tenant_id = await make_tenant()
    async with platform_db.platform_engine.begin() as conn:
        row = (await conn.execute(
            text("SELECT * FROM sanket_platform_usage() WHERE tenant_id = :t"), {"t": tenant_id}
        )).mappings().one()
    assert row["api_first_recorded_at"] is None
    assert row["period_start"] is not None


async def test_module_usage_ignores_events_without_a_module(db_session, platform_db, make_tenant):
    tenant_id = await make_tenant()
    await db_session.execute(text(
        "INSERT INTO usage_events (tenant_id, meter, quantity, metadata) VALUES "
        "(:t, 'api_request', 3, CAST(:with_module AS jsonb)), (:t, 'api_request', 9, '{}'::jsonb)"
    ), {"t": tenant_id, "with_module": json.dumps({"module": "forecasts"})})
    await db_session.commit()
    async with platform_db.platform_engine.begin() as conn:
        rows = (await conn.execute(text(
            "SELECT module, requests FROM sanket_platform_module_usage(30) WHERE tenant_id = :t"
        ), {"t": tenant_id})).all()
    assert [(r[0], int(r[1])) for r in rows] == [("forecasts", 3)]


def test_models_reads_keys_the_release_evidence_writes():
    from pathlib import Path

    evidence = Path(__file__).resolve().parents[1] / "ml/sanket_ml/training/release_evidence.py"
    source = evidence.read_text(encoding="utf-8")
    for key in ('"cohort_size"', '"nominal_coverage"', '"calibrated"', '"coverage"', '"pinball"',
                '"promotable"', '"gate"', '"requirement"', '"passed"'):
        assert key in source, key
