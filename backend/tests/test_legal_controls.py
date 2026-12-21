import inspect
from pathlib import Path

from app.routers.industries.pharma import release_batch


def test_release_requires_transactional_evidence():
    code = inspect.getsource(release_batch)
    for guard in ["require_admin_db", "strict=True", "with_for_update()", "client_ip_from_request"]:
        assert guard in code


def test_public_pages_have_no_unverified_promises():
    root = Path(__file__).parents[2]
    legal = (root / "frontend/src/pages/Legal.tsx").read_text(encoding="utf-8")
    for claim in [
        "500 Howard",
        "99.99%",
        "SOC 2 Type II",
        "payment processing",
        "legal@sanket.app",
        "SANKET Technologies, Inc.",
    ]:
        assert claim not in legal
    assert "21 CFR Part 11 compliant" not in (root / "README.md").read_text(encoding="utf-8")
    app = (root / "frontend/src/App.tsx").read_text(encoding="utf-8")
    for route in ["/cookies", "/subprocessors", "/contact"]:
        assert route in app
