from app.services.integrations.analytics_readiness import sales_readiness


def test_readiness_does_not_claim_unavailable_metrics_are_zero():
    result = sales_readiness({"sku", "quantity", "timestamp"}, 4)

    assert result["sales_by_product"]["status"] == "available"
    assert result["revenue_by_date"]["status"] == "unavailable"
    assert result["revenue_by_date"]["reason"] == "Missing fields: revenue"


def test_readiness_reports_no_data_explicitly():
    result = sales_readiness({"sku", "quantity", "timestamp", "revenue"}, 0)

    assert all(metric["status"] == "unavailable" for metric in result.values())
    assert result["units_sold"]["reason"] == "No imported records"
