"""Viewers are read-only (audit 2026-11-16, finding S1).

``rbac.py`` documents viewers as read-only, but most mutating handlers never
checked the role, so an invited viewer could delete SKUs, disconnect
integrations and start forecast refreshes. The policy is enforced once, in the
tenant middleware, for every write method; only self-service and read-like
writes stay open.
"""
from __future__ import annotations

import pytest

from app.core.rbac import viewer_may_write


@pytest.mark.parametrize(("method", "path"), [
    ("DELETE", "/api/v1/skus/7d1c7f0e-0000-4000-8000-000000000000"),
    ("DELETE", "/api/v1/integrations/shopify"),
    ("DELETE", "/api/v1/integrations/woocommerce"),
    ("POST", "/api/v1/forecasts/refresh"),
    ("POST", "/api/v1/integrations/upload"),
    ("POST", "/api/v1/decisions/abc/accept"),
    ("PATCH", "/api/v1/alerts/abc/acknowledge"),
    ("PUT", "/api/v1/onboarding/state"),
    ("POST", "/api/v1/billing/subscription"),
    ("POST", "/api/create-order"),
    ("POST", "/api/v1/ai/data-qa-something-else"),
])
def test_viewer_writes_are_refused(method, path):
    assert viewer_may_write(method, path) is False


@pytest.mark.parametrize(("method", "path"), [
    ("GET", "/api/v1/skus"),
    ("POST", "/api/v1/auth/logout"),
    ("POST", "/api/v1/auth/session"),
    ("PUT", "/api/v1/communications/preferences"),
    ("POST", "/api/v1/ai/data-qa"),
    ("POST", "/api/v1/ai/summary/forecasts"),
    ("POST", "/api/v1/ai/scenarios/interpret"),
    ("POST", "/api/v1/scenarios/simulate"),
    ("POST", "/api/v1/management/roi/preview"),
    ("POST", "/api/v1/management/supplier/abc/preview"),
])
def test_read_like_and_self_service_requests_stay_open(method, path):
    assert viewer_may_write(method, path) is True
