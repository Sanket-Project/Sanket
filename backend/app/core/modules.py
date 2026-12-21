"""Which product module an API path belongs to (spec 2026-11-27 §11.1).

Usage metering tags every customer API request with a module so the console can
show adoption. The map is keyed by the path after ``/api/v1/`` and matched on
whole segments, longest prefix first, so ``integrations/upload`` is an import
while ``integrations/shopify`` is an integration.
"""

from __future__ import annotations

from typing import Final

_API_PREFIX: Final = "/api/v1/"

MODULE_NAMES: Final[frozenset[str]] = frozenset(
    {
        "forecasts",
        "buying_sheet",
        "decisions",
        "inventory",
        "catalog",
        "analytics",
        "imports",
        "integrations",
        "data_quality",
        "ai",
        "notifications",
        "release_admin",
        "settings",
        "industry_tools",
        "other",
    }
)

MODULE_BY_PREFIX: Final[dict[str, str]] = {
    "integrations/import": "imports",
    "integrations/upload": "imports",
    "integrations/v2": "imports",
    "integrations": "integrations",
    "webhooks": "integrations",
    "forecast": "forecasts",
    "forecasts": "forecasts",
    "scenarios": "forecasts",
    "anomaly": "forecasts",
    "buying-sheet": "buying_sheet",
    "decisions": "decisions",
    "roi": "decisions",
    "management": "decisions",
    "inventory": "inventory",
    "locations": "inventory",
    "alerts": "inventory",
    "products": "catalog",
    "skus": "catalog",
    "analytics": "analytics",
    "financial": "analytics",
    "export": "analytics",
    "trends": "analytics",
    "signals": "analytics",
    "data-quality": "data_quality",
    "ai": "ai",
    "notifications": "notifications",
    "communications": "notifications",
    "release-admin": "release_admin",
    "auth": "settings",
    "billing": "settings",
    "industry": "settings",
    "invites": "settings",
    "team": "settings",
    "onboarding": "settings",
    "planning": "settings",
    "demo-requests": "settings",
    "fashion": "industry_tools",
    "electronics": "industry_tools",
    "pharma": "industry_tools",
    "agrocenter": "industry_tools",
    "hardware": "industry_tools",
}

# Longest prefixes first, as segment tuples, so the first match is the most specific.
_PREFIXES: Final = sorted(
    ((tuple(prefix.split("/")), module) for prefix, module in MODULE_BY_PREFIX.items()),
    key=lambda item: len(item[0]),
    reverse=True,
)


def module_for_path(path: str) -> str | None:
    """The module a request path belongs to, or ``None`` when it is not metered.

    ``None`` covers everything outside ``/api/v1/`` and the platform console
    under ``/api/v1/admin``; an unknown API segment is ``"other"``.
    """
    if not path.startswith(_API_PREFIX):
        return None
    segments = tuple(s for s in path[len(_API_PREFIX) :].split("/") if s)
    if not segments or segments[0] == "admin":
        return None
    for prefix, module in _PREFIXES:
        if segments[: len(prefix)] == prefix:
            return module
    return "other"
