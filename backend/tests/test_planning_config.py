"""Planning settings are read from, and written to, the stores SANKET uses (spec C-D1..C-D3)."""

from __future__ import annotations

import pytest
from sqlalchemy import text

pytestmark = pytest.mark.asyncio


async def test_unsaved_settings_show_what_ordering_uses(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    r = await client.get("/api/v1/planning/config", headers=headers)
    assert r.status_code == 200, r.text
    assert r.json() == {
        "horizon_weeks": 26,
        "industry_default_horizon_weeks": 26,
        "service_level": 0.97,
        "review_cadence": "monthly",
        "saved": False,
    }


async def test_saving_puts_the_horizon_in_the_industry_profile(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    r = await client.put(
        "/api/v1/planning/config",
        json={"horizon_weeks": 20, "service_level": 0.95, "review_cadence": "weekly"},
        headers=headers,
    )
    assert r.status_code == 200, r.text
    assert r.json() == {
        "horizon_weeks": 20,
        "industry_default_horizon_weeks": 26,
        "service_level": 0.95,
        "review_cadence": "weekly",
        "saved": True,
    }
    profile = (await client.get("/api/v1/industry/profile", headers=headers)).json()
    assert profile["effective_horizon"] == 20
    stored = (
        await db_session.execute(
            text(
                "SELECT (settings->'planning'->>'service_level')::float, settings->'planning'->>'review_cadence', "
                "settings->'planning' ? 'calendar' FROM tenants WHERE id = :t"
            ),
            {"t": str(tenant)},
        )
    ).one()
    assert tuple(stored) == (0.95, "weekly", False)


async def test_a_partial_save_keeps_the_other_settings(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    r = await client.put("/api/v1/planning/config", json={"service_level": 0.9}, headers=headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["horizon_weeks"], body["service_level"], body["review_cadence"]) == (26, 0.9, "monthly")


async def test_the_old_onboarding_shape_still_counts(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    await db_session.execute(
        text(
            "UPDATE tenants SET settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{planning}', "
            "'{\"calendar\": {\"horizon_weeks\": 13}, \"rules\": {\"default_service_level\": 0.95, \"review_cadence\": \"weekly\"}}'::jsonb) "
            "WHERE id = :t"
        ),
        {"t": str(tenant)},
    )
    await db_session.commit()
    body = (await client.get("/api/v1/planning/config", headers=headers)).json()
    assert (body["horizon_weeks"], body["service_level"], body["review_cadence"], body["saved"]) == (
        26, 0.95, "weekly", True,
    ), "the old calendar horizon was never used; the industry horizon is the real one"


async def test_out_of_range_values_are_refused(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    for body in ({"horizon_weeks": 60}, {"horizon_weeks": 0}, {"service_level": 1.2}, {"review_cadence": "daily"}):
        r = await client.put("/api/v1/planning/config", json=body, headers=headers)
        assert r.status_code == 422, body
