"""A malformed product or SKU id is "not found" (404), never an unhandled 500.

Found while building quick-actions search (forecast-first glass redesign, 16 Nov 2026):
GET /products/search was swallowed by GET /products/{product_id}, which crashed on
uuid.UUID("search"). Any bad link (/workspace/products/abc) hit the same crash.
"""

import pytest

BAD = "not-a-uuid"


@pytest.mark.parametrize(
    ("method", "url", "json", "resource"),
    [
        ("get", f"/api/v1/products/{BAD}", None, "Product"),
        ("patch", f"/api/v1/products/{BAD}", {"name": "x"}, "Product"),
        ("delete", f"/api/v1/products/{BAD}", None, "Product"),
        ("get", f"/api/v1/skus/{BAD}", None, "Sku"),
        ("patch", f"/api/v1/skus/{BAD}", {"is_active": False}, "Sku"),
        ("delete", f"/api/v1/skus/{BAD}", None, "Sku"),
    ],
)
async def test_malformed_ids_are_not_found(
    client, signed_in_workspace, method, url, json, resource
):
    _, headers = await signed_in_workspace()
    kwargs = {"headers": headers} if json is None else {"headers": headers, "json": json}
    response = await getattr(client, method)(url, **kwargs)
    assert response.status_code == 404, response.text
    assert response.json()["detail"] == f"{resource} not found"
