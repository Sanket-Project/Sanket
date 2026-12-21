from sqlalchemy import text


async def test_export_consent_and_pseudonymization(client, signed_in_workspace, db_session):
    tenant, headers = await signed_in_workspace()
    url = "/api/v1/auth/privacy"
    response = await client.post(
        url + "/consents",
        headers=headers,
        json={"purpose": "optional_messages", "granted": True, "version": "2026-12"},
    )
    assert response.status_code == 200
    export = await client.get(url + "/export", headers=headers)
    assert export.status_code == 200
    assert export.json()["consents"][0]["granted"]
    assert "password_hash" not in export.text
    assert "mfa_secret" not in export.text
    assert (
        await client.post(url + "/offboard", headers=headers, json={"confirm": str(tenant)})
    ).status_code == 403
    result = await client.post(url + "/erase", headers=headers, json={"confirm": str(tenant)})
    assert result.status_code == 200
    row = (
        await db_session.execute(
            text("SELECT email,is_active FROM users WHERE tenant_id=:t"), {"t": tenant}
        )
    ).one()
    assert row.email.endswith("@erased.invalid")
    assert not row.is_active


async def test_owner_grace_and_retention(client, signed_in_workspace, db_session, app_role_db):
    from app.services.privacy import maintain_workspace

    tenant, headers = await signed_in_workspace()
    await db_session.execute(
        text("UPDATE users SET role='owner' WHERE tenant_id=:t"), {"t": tenant}
    )
    await db_session.commit()
    url = "/api/v1/auth/privacy/offboard"
    response = await client.post(url, headers=headers, json={"confirm": str(tenant)})
    assert response.status_code == 200, response.text
    async with app_role_db.session(str(tenant)) as session:
        await maintain_workspace(session, tenant)
        assert await session.scalar(
            text("SELECT is_active FROM users WHERE tenant_id=:t"), {"t": tenant}
        )
    await db_session.execute(
        text("UPDATE privacy_offboarding SET due_at=now()-interval '1 day' WHERE tenant_id=:t"),
        {"t": tenant},
    )
    await db_session.commit()
    async with app_role_db.session(str(tenant)) as session:
        await maintain_workspace(session, tenant)
        assert (
            await session.scalar(
                text("SELECT status::text FROM tenants WHERE id=:t"), {"t": tenant}
            )
            == "cancelled"
        )
        assert not await session.scalar(
            text("SELECT is_active FROM users WHERE tenant_id=:t"), {"t": tenant}
        )
        assert (
            await session.scalar(
                text(
                    "SELECT count(*) FROM audit_log WHERE action='privacy.closed' AND tenant_id=:t"
                ),
                {"t": tenant},
            )
            == 1
        )


async def test_consent_isolation(make_tenant, app_role_db):
    first, second = await make_tenant(), await make_tenant()
    async with app_role_db.session(str(first)) as session:
        assert (
            await session.scalar(
                text("SELECT count(*) FROM privacy_consents WHERE tenant_id=:t"), {"t": second}
            )
            == 0
        )


async def test_retention_only_removes_expired_rows_of_one_workspace(app_role_db, make_tenant):
    from app.services.privacy import maintain_workspace

    first, second = await make_tenant(), await make_tenant()
    for tenant in (first, second):
        async with app_role_db.session(str(tenant)) as s:
            await s.execute(
                text("UPDATE tenants SET data_retention_days=1 WHERE id=:t"), {"t": tenant}
            )
            await s.execute(
                text("""INSERT INTO usage_events(tenant_id, meter,quantity,occurred_at)
                VALUES(:t,'api_request',1,now()-interval '3 days'),(:t,'api_request',1,now())"""),
                {"t": tenant},
            )
    async with app_role_db.session(str(first)) as s:
        await maintain_workspace(s, first)
    for tenant, expected in [(first, 1), (second, 2)]:
        async with app_role_db.session(str(tenant)) as s:
            assert (
                await s.scalar(
                    text("SELECT count(*) FROM usage_events WHERE tenant_id=:t"), {"t": tenant}
                )
                == expected
            )
