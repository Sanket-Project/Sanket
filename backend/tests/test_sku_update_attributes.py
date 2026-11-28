"""The SKU edit form sends colour and size; it must not erase everything else."""
from __future__ import annotations

import uuid

from sqlalchemy import text


async def test_patch_merges_attributes_and_null_removes_a_key(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace("fashion")
    pid, sid = uuid.uuid4(), uuid.uuid4()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text("INSERT INTO products (id, tenant_id, industry, name, category) "
                             "VALUES (:p, :t, 'fashion', 'Kora Tee', 'Tops')"), {"p": pid, "t": tenant})
        await s.execute(text(
            "INSERT INTO skus (id, tenant_id, industry, product_id, sku_code, attributes) VALUES "
            "(:s, :t, 'fashion', :p, 'AK-TEE-M', CAST(:a AS jsonb))"),
            {"s": sid, "t": tenant, "p": pid,
             "a": '{"source": "upload", "source_columns": {"Fabric": "Linen"}, "color": "Black", "size": "M"}'})
    r = await client.patch(f"/api/v1/skus/{sid}", headers=headers, json={"attributes": {"color": "Olive", "size": None}})
    assert r.status_code == 200, r.text
    assert r.json()["attributes"] == {"source": "upload", "source_columns": {"Fabric": "Linen"}, "color": "Olive"}


async def test_patch_still_refuses_an_invalid_size(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace("fashion")
    pid, sid = uuid.uuid4(), uuid.uuid4()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text("INSERT INTO products (id, tenant_id, industry, name, category) "
                             "VALUES (:p, :t, 'fashion', 'Kora Tee', 'Tops')"), {"p": pid, "t": tenant})
        await s.execute(text("INSERT INTO skus (id, tenant_id, industry, product_id, sku_code) "
                             "VALUES (:s, :t, 'fashion', :p, 'AK-TEE-M')"), {"s": sid, "t": tenant, "p": pid})
    r = await client.patch(f"/api/v1/skus/{sid}", headers=headers, json={"attributes": {"size": "GIANT"}})
    assert r.status_code == 422
