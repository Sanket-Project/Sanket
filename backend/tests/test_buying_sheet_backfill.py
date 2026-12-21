import pytest
from test_buying_sheet_loader import seed

from app.models.product import Sku
from app.scripts.backfill_variant_attributes import backfill, parse_description, parser


@pytest.mark.parametrize(
    ("description", "expected"),
    [
        ("Kurti - navy blue / 3 xl", {"color": "Navy Blue", "size": "3XL"}),
        ("Kurti - Red / M", {"color": "Red", "size": "M"}),
        ("Kurti", None),
        ("Kurti - Red / Mystery", None),
        (None, None),
    ],
)
def test_parse_description(description, expected):
    assert parse_description(description) == expected


def test_cli_requires_tenant_and_defaults_to_dry_run():
    with pytest.raises(SystemExit):
        parser().parse_args([])
    assert parser().parse_args(["--tenant-slug", "swecha-demo"]).apply is False


async def test_backfill_dry_run_preserves_values_and_reports(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as session:
        ids = await seed(session, tenant)
        for index in range(3):
            row = await session.get(Sku, ids[index])
            row.attributes = {"color": "Existing"} if index == 1 else {}
            row.description = "Style - Red / M" if index < 2 else "Unparseable"
    async with app_role_db.session(str(tenant)) as session:
        counts = await backfill(session)
        assert counts == {"parsed": 2, "skipped": 9, "unparseable": 1}
    async with app_role_db.session(str(tenant)) as session:
        assert (await session.get(Sku, ids[0])).attributes == {}
        assert await backfill(session, apply=True) == counts
    async with app_role_db.session(str(tenant)) as session:
        assert (await session.get(Sku, ids[0])).attributes == {"color": "Red", "size": "M"}
        assert (await session.get(Sku, ids[1])).attributes == {"color": "Existing", "size": "M"}
