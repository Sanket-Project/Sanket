from __future__ import annotations

from collections.abc import Collection


def sales_readiness(fields: Collection[str], rows: int) -> dict[str, dict[str, str]]:
    """Describe only analytics supported by the fields actually imported.

    The importer computes revenue as price × quantity when a file has a price
    column and no revenue column, so that counts as revenue here too.
    """
    available = rows > 0
    present = set(fields)
    derived_revenue = "revenue" not in present and {"price", "quantity"} <= present
    if derived_revenue:
        present.add("revenue")
    result: dict[str, dict[str, str]] = {}
    for name, required, label in (
        (
            "revenue_by_date",
            {"timestamp", "revenue"},
            "Revenue by date (price × quantity)" if derived_revenue else "Revenue by date",
        ),
        ("sales_by_product", {"sku", "quantity"}, "Sales by product"),
        ("units_sold", {"quantity"}, "Units sold"),
        ("regional_revenue", {"region", "revenue"}, "Regional revenue"),
        ("gross_margin", {"revenue", "cogs"}, "Gross margin"),
        ("returns", {"returns"}, "Returns"),
    ):
        missing = sorted(required - present)
        if available and not missing:
            result[name] = {"status": "available", "label": label}
        else:
            result[name] = {
                "status": "unavailable",
                "label": label,
                "reason": "No imported records" if not available else f"Missing fields: {', '.join(missing)}",
            }
    return result
