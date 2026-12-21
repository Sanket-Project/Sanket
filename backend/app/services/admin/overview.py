"""The console Overview (spec §10.2): customers, revenue, runs, models and health.

Every figure is composed from rows the reviewed read functions returned. Only
``account_kind = 'customer'`` workspaces are counted; internal and sandbox
workspaces appear on the separate "not counted" line.
"""

from __future__ import annotations

import asyncio
import ipaddress
import json
from collections import Counter
from collections.abc import Container, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Final

from fastapi import Request

from app.core.platform_authz import PlatformPrincipal
from app.schemas.admin import IntegrationErrorOut, NotCountedOut, OverviewOut, PlatformEventOut
from app.services.admin import health as health_service
from app.services.admin import platform_read
from app.services.admin import tenants as directory_service

SIGNUP_DAYS: Final = 30
TRIAL_WARNING: Final = timedelta(days=7)
PENDING_STATUSES: Final = frozenset({"pending", "queued", "running"})
INTEGRATION_ERRORS_SHOWN: Final = 10
RECENT_LIMIT: Final = 20


@dataclass(frozen=True)
class JobCounts:
    pending: int
    stale: int
    failed_24h: int
    forecast_today: int
    hybrid_today: int
    truncated: bool


def _utc_day_start(now: datetime) -> datetime:
    return now.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)


def signups_by_day(created: Sequence[datetime], now: datetime) -> list[tuple[date, int]]:
    """Exactly 30 UTC days, oldest first, ending today; a day with no sign-ups is a true 0."""
    today = now.astimezone(UTC).date()
    days = [today - timedelta(days=offset) for offset in range(SIGNUP_DAYS - 1, -1, -1)]
    counts = Counter(at.astimezone(UTC).date() for at in created)
    return [(day, counts.get(day, 0)) for day in days]


def job_counts(
    rows: Sequence[Mapping[str, Any]], now: datetime, *, truncated: bool | None = None
) -> JobCounts:
    """Counts over the jobs read; ``truncated`` when the read hit its row limit.

    Pass ``truncated`` when ``rows`` is a filtered part of the read: the cap belongs
    to the whole read, not to what is left after filtering.
    """
    since = now - directory_service.JOBS_WINDOW
    today = _utc_day_start(now)
    return JobCounts(
        pending=sum(1 for r in rows if r.get("status") in PENDING_STATUSES),
        stale=sum(1 for r in rows if r.get("stale")),
        failed_24h=sum(1 for r in rows if directory_service.failed_since(r, since)),
        forecast_today=sum(
            1 for r in rows if r.get("kind") == "forecast" and r["created_at"] >= today
        ),
        hybrid_today=sum(1 for r in rows if r.get("kind") == "hybrid" and r["created_at"] >= today),
        truncated=len(rows) >= directory_service.JOBS_LIMIT if truncated is None else truncated,
    )


def customer_job_counts(
    rows: Sequence[Mapping[str, Any]], customer_tenants: Container[Any], now: datetime
) -> JobCounts:
    """Counts over customers' jobs, still flagged when the unfiltered read hit its cap."""
    return job_counts(
        [r for r in rows if r["tenant_id"] in customer_tenants],
        now,
        truncated=len(rows) >= directory_service.JOBS_LIMIT,
    )


def mrr_cents(subscriptions: Sequence[Mapping[str, Any]], now: datetime) -> tuple[int, int]:
    """Monthly revenue from current, active, priced plans; yearly plans count at a twelfth."""
    amount = counted = 0
    for sub in subscriptions:
        price = int(sub.get("plan_price_cents") or 0)
        end = sub.get("current_period_end")
        if not (
            sub.get("is_current")
            and sub.get("status") == "active"
            and end is not None
            and end > now
            and price > 0
        ):
            continue
        amount += round(price / 12) if sub.get("billing_interval") == "year" else price
        counted += 1
    return amount, counted


def integration_errors(
    tenants: Sequence[Mapping[str, Any]], integrations: Sequence[Mapping[str, Any]]
) -> list[IntegrationErrorOut]:
    """Every customer integration in error, the longest-broken first."""
    names = {t["tenant_id"]: t["display_name"] for t in tenants if t["account_kind"] == "customer"}
    broken = sorted(
        (i for i in integrations if i.get("status") == "error" and i["tenant_id"] in names),
        key=lambda i: (
            i.get("status_changed_at") is None,
            i.get("status_changed_at") or datetime.min.replace(tzinfo=UTC),
        ),
    )
    return [
        IntegrationErrorOut(
            tenant_id=i["tenant_id"],
            display_name=names[i["tenant_id"]],
            provider=i["provider"],
            error_code=i.get("error_code"),
            since=i.get("status_changed_at"),
        )
        for i in broken
    ]


def platform_event_out(row: Mapping[str, Any]) -> PlatformEventOut:
    fields = {key: value for key, value in row.items() if key != "total"}
    detail = fields.get("detail")
    if isinstance(detail, str):
        fields["detail"] = json.loads(detail)
    ip = fields.get("ip_address")
    if isinstance(ip, ipaddress.IPv4Address | ipaddress.IPv6Address):
        fields["ip_address"] = str(ip)
    return PlatformEventOut(**fields)


async def build_overview(
    request: Request,
    principal: PlatformPrincipal,
    *,
    now: datetime,
    max_age_s: float = platform_read.CACHE_TTL_S,
) -> OverviewOut:
    _, overview = await load_overview(request, principal, now=now, max_age_s=max_age_s)
    return overview


async def load_overview(
    request: Request,
    principal: PlatformPrincipal,
    *,
    now: datetime,
    max_age_s: float = platform_read.CACHE_TTL_S,
    components: list[health_service.Component] | None = None,
) -> tuple[directory_service.Directory, OverviewOut]:
    """The directory and the overview from one set of reads; ``components`` skips the health run."""
    directory, observed_at = await directory_service.load_directory(
        request, principal, now=now, max_age_s=max_age_s
    )
    # tenants, subscriptions, jobs and integrations were just read (or refreshed) by
    # load_directory with the same keys, so these four are cache hits.
    (
        tenants_result,
        subscriptions_result,
        jobs_result,
        integrations_result,
        actions_result,
        events_result,
    ) = await asyncio.gather(
        platform_read.call(request, principal, "tenants"),
        platform_read.call(request, principal, "subscriptions"),
        platform_read.call(
            request,
            principal,
            "jobs",
            since=directory_service.jobs_since(now),
            limit=directory_service.JOBS_LIMIT,
        ),
        platform_read.call(request, principal, "integrations"),
        platform_read.call(
            request, principal, "customer_actions", max_age_s=max_age_s, limit=RECENT_LIMIT
        ),
        platform_read.call(
            request,
            principal,
            "audit_events",
            max_age_s=max_age_s,
            actor=None,
            action=None,
            tenant=None,
            outcome=None,
            from_at=None,
            to_at=None,
            limit=RECENT_LIMIT,
            offset=0,
        ),
    )
    if components is None:
        components = await health_service.check_all(request, principal)
    observed_at = min(
        observed_at,
        *(
            r.observed_at
            for r in (
                tenants_result,
                subscriptions_result,
                jobs_result,
                integrations_result,
                actions_result,
                events_result,
            )
        ),
    )

    customers = directory.customers
    customer_tenants = {
        row["tenant_id"]: row for row in tenants_result.rows if row["account_kind"] == "customer"
    }
    customer_subs = [s for s in subscriptions_result.rows if s["tenant_id"] in customer_tenants]
    current_subs = [s for s in customer_subs if s.get("is_current")]

    def named(tenant_id: Any) -> dict[str, Any]:
        tenant = customer_tenants[tenant_id]
        return {
            "tenant_id": tenant_id,
            "display_name": tenant["display_name"],
            "slug": tenant["slug"],
        }

    trials_ending = sorted(
        (
            {**named(s["tenant_id"]), "due_at": s["current_period_end"]}
            for s in current_subs
            if s.get("status") == "trialing"
            and s.get("current_period_end") is not None
            and now < s["current_period_end"] <= now + TRIAL_WARNING
        ),
        key=lambda item: item["due_at"],
    )
    past_due = sorted(
        (
            {**named(s["tenant_id"]), "due_at": s["current_period_end"]}
            for s in current_subs
            if s.get("status") == "past_due"
        ),
        key=lambda item: (item["due_at"] is None, item["due_at"] or now),
    )
    manual_contracts = [
        {
            "tenant_id": s["tenant_id"],
            "display_name": customer_tenants[s["tenant_id"]]["display_name"],
            "contract_reference": s["contract_reference"],
            "period_end": s.get("current_period_end"),
        }
        for s in current_subs
        if s.get("contract_reference")
    ]
    month_start = _utc_day_start(now).replace(day=1)
    cancellations = sum(
        1
        for s in customer_subs
        if s.get("cancelled_at") is not None and s["cancelled_at"] >= month_start
    )
    amount, counted = mrr_cents(customer_subs, now)

    activity = Counter(
        directory_service.activity_bucket(row.last_login_at, now) for row in customers
    )
    models = Counter(row.model_status for row in customers)
    counts = customer_job_counts(jobs_result.rows, customer_tenants, now)
    broken = integration_errors(tenants_result.rows, integrations_result.rows)

    return directory, OverviewOut(
        observed_at=observed_at,
        customers={
            "total": len(customers),
            "active": sum(1 for r in customers if r.status in ("trial", "active") and r.entitled),
            "on_trial": sum(
                1 for r in customers if r.subscription_status == "trialing" and r.entitled
            ),
            "suspended": sum(1 for r in customers if r.status == "suspended"),
            "archived": sum(1 for r in customers if r.status == "cancelled"),
        },
        not_counted=NotCountedOut(**directory.not_counted),
        signups_30d=[
            {"day": day, "count": count}
            for day, count in signups_by_day([r.created_at for r in customers], now)
        ],
        trials_ending_7d=trials_ending,
        past_due=past_due,
        mrr={"amount_cents": amount, "currency": "INR", "subscriptions_counted": counted},
        manual_contracts=manual_contracts,
        cancellations_this_month=cancellations,
        activity={
            "last_7d": activity["7d"],
            "last_30d": activity["30d"],
            "dormant": activity["dormant"],
            "never": activity["never"],
        },
        forecast_runs_today={"forecast": counts.forecast_today, "hybrid": counts.hybrid_today},
        failed_runs_24h=counts.failed_24h,
        jobs={"pending": counts.pending, "stale": counts.stale},
        jobs_truncated=counts.truncated,
        models={
            "promoted": models["promoted"],
            "native": models["native"],
            "none": models["none"],
        },
        integrations_in_error=broken[:INTEGRATION_ERRORS_SHOWN],
        integrations_in_error_total=len(broken),
        health_strip=[{"key": c.key, "name": c.name, "status": c.status} for c in components],
        platform_events=[platform_event_out(row) for row in events_result.rows],
        customer_actions=[
            {
                "tenant_id": a["tenant_id"],
                "display_name": customer_tenants[a["tenant_id"]]["display_name"]
                if a["tenant_id"] in customer_tenants
                else None,
                "action": a["action"],
                "entity_type": a.get("entity_type"),
                "occurred_at": a["occurred_at"],
            }
            for a in actions_result.rows
            if a["tenant_id"] in customer_tenants
        ],
    )
