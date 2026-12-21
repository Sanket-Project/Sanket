"""Notifications for the console bell, computed from the directory, overview and health.

Nothing is stored: each read recomputes the list. An item's id is stable for a
day (kind, subject and UTC date), so the console can remember what was seen.
"""

from __future__ import annotations

import hashlib
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Final, Literal

from app.schemas.admin import IntegrationErrorOut, OverviewOut
from app.services.admin.health import Component
from app.services.admin.tenants import Directory

Severity = Literal["critical", "warning", "info"]

NOTIFICATION_LIMIT: Final = 50
HEALTH_HREF: Final = "/admin/health"
_SEVERITY_RANK: Final = {"critical": 0, "warning": 1, "info": 2}


@dataclass(frozen=True)
class Notification:
    id: str
    severity: Severity
    title: str
    href: str
    occurred_at: datetime | None


def _day_month(at: datetime) -> str:
    """``3 Dec``: the day without a leading zero, then the short month, in UTC."""
    at = at.astimezone(UTC)
    return f"{at.day} {at:%b}"


def _customer_href(tenant_id: object, tab: str | None = None) -> str:
    return f"/admin/customers/{tenant_id}" + (f"/{tab}" if tab else "")


def compute_notifications(
    directory: Directory,
    overview: OverviewOut,
    health: Sequence[Component],
    now: datetime,
    *,
    integration_errors: Sequence[IntegrationErrorOut] | None = None,
) -> list[Notification]:
    """Critical, then warning, then info; newest first within each, undated last; at most 50.

    ``integration_errors`` is the full list; without it the overview's first ten are used.
    """
    day = now.astimezone(UTC).date().isoformat()

    def make(
        kind: str,
        subject: object,
        severity: Severity,
        title: str,
        href: str,
        occurred_at: datetime | None,
    ) -> Notification:
        digest = hashlib.sha1(f"{kind}:{subject}:{day}".encode(), usedforsecurity=False)
        return Notification(digest.hexdigest()[:16], severity, title, href, occurred_at)

    items: list[Notification] = []
    for component in health:
        if component.status == "down":
            items.append(
                make(
                    "health_down",
                    component.key,
                    "critical",
                    f"{component.name} is down",
                    HEALTH_HREF,
                    component.checked_at,
                )
            )
        elif component.status == "degraded":
            items.append(
                make(
                    "health_degraded",
                    component.key,
                    "info",
                    f"{component.name} needs a look",
                    HEALTH_HREF,
                    component.checked_at,
                )
            )

    errors = overview.integrations_in_error if integration_errors is None else integration_errors
    for integration in errors:
        since = f" since {_day_month(integration.since)}" if integration.since is not None else ""
        items.append(
            make(
                "integration_error",
                f"{integration.tenant_id}:{integration.provider}",
                "warning",
                f"{integration.display_name}: {integration.provider} has been in error{since}",
                _customer_href(integration.tenant_id, "integrations"),
                integration.since,
            )
        )

    for row in directory.customers:
        if row.failed_jobs_24h:
            n = row.failed_jobs_24h
            jobs = "1 job" if n == 1 else f"{n} jobs"
            items.append(
                make(
                    "jobs_failed",
                    row.tenant_id,
                    "warning",
                    f"{row.display_name}: {jobs} failed in the last 24 hours",
                    _customer_href(row.tenant_id),
                    None,
                )
            )
        if row.stale_jobs:
            items.append(
                make(
                    "job_stale",
                    row.tenant_id,
                    "warning",
                    f"{row.display_name}: a job is stuck",
                    _customer_href(row.tenant_id),
                    None,
                )
            )

    for due in overview.past_due:
        items.append(
            make(
                "past_due",
                due.tenant_id,
                "warning",
                f"{due.display_name}: payment is past due",
                _customer_href(due.tenant_id),
                due.due_at,
            )
        )
    for trial in overview.trials_ending_7d:
        ends = f" {_day_month(trial.due_at)}" if trial.due_at is not None else " soon"
        items.append(
            make(
                "trial_ending",
                trial.tenant_id,
                "info",
                f"{trial.display_name}: trial ends{ends}",
                _customer_href(trial.tenant_id),
                trial.due_at,
            )
        )

    def order(item: Notification) -> tuple[int, int, float]:
        undated = item.occurred_at is None
        newest_first = -item.occurred_at.timestamp() if item.occurred_at is not None else 0.0
        return (_SEVERITY_RANK[item.severity], undated, newest_first)

    return sorted(items, key=order)[:NOTIFICATION_LIMIT]
