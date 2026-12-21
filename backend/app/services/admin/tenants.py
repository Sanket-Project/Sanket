"""The customer directory: one row per workspace, with its health badge (spec §10.1, §10.3).

Everything here composes rows that the reviewed ``sanket_platform_*`` read
functions already returned; nothing reads a customer table. Internal and
sandbox workspaces are kept apart from customers, and the operator workspace is
never listed.
"""

from __future__ import annotations

import asyncio
import uuid
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Final, Literal

from fastapi import Request

from app.core.platform_authz import PlatformPrincipal
from app.services.admin import platform_read

BadgeLevel = Literal["red", "yellow", "green"]
ActivityBucket = Literal["7d", "30d", "dormant", "never"]
ModelStatus = Literal["promoted", "native", "none"]

REASON_TEXT: Final[dict[str, str]] = {
    "integration_error": "An integration is in error",
    "job_failed_24h": "A job failed in the last 24 hours",
    "past_due": "Payment is past due",
    "job_stale": "A job is stuck",
    "limit_exceeded": "Over its SKU or seat limit",
    "no_entitlement": "No active plan or trial",
}
BADGE_LABEL: Final[dict[str, str]] = {
    "red": "Needs attention",
    "yellow": "Check",
    "green": "Healthy",
}
SORTS: Final = ("health", "name", "last_login", "last_data", "last_forecast", "created")

JOBS_WINDOW: Final = timedelta(hours=24)
JOBS_LIMIT: Final = 500
OTHER_KINDS: Final = ("internal", "sandbox")

_LEVEL_RANK: Final = {"red": 0, "yellow": 1, "green": 2}
_DATE_SORT_FIELD: Final = {
    "last_login": "last_login_at",
    "last_data": "last_sale_at",
    "last_forecast": "last_forecast_at",
    "created": "created_at",
}


@dataclass(frozen=True)
class HealthBadge:
    level: BadgeLevel
    reasons: tuple[str, ...]


@dataclass(frozen=True)
class CustomerRow:
    tenant_id: uuid.UUID
    slug: str
    display_name: str
    account_kind: str
    industry: str | None
    status: str
    created_at: datetime
    onboarding_status: str | None
    plan_id: str | None
    plan_name: str | None
    subscription_status: str | None
    period_end: datetime | None
    entitled: bool
    users_active: int | None
    max_users: int | None
    active_skus: int | None
    max_skus: int | None
    last_login_at: datetime | None
    last_sale_at: datetime | None
    last_forecast_at: datetime | None
    model_status: ModelStatus
    badge: HealthBadge
    integrations_in_error: int
    failed_jobs_24h: int
    stale_jobs: int


@dataclass(frozen=True)
class Directory:
    customers: list[CustomerRow]
    others: list[CustomerRow]
    not_counted: dict[str, int]


def health_badge(
    *,
    integrations_in_error: int,
    failed_jobs_24h: int,
    past_due: bool,
    stale_jobs: int,
    over_limit: bool,
    entitled: bool,
) -> HealthBadge:
    """Red beats yellow beats green; every code that fired is listed, red codes first."""
    red = [
        code
        for code, fired in (
            ("integration_error", integrations_in_error > 0),
            ("job_failed_24h", failed_jobs_24h > 0),
            ("past_due", past_due),
        )
        if fired
    ]
    yellow = [
        code
        for code, fired in (
            ("job_stale", stale_jobs > 0),
            ("limit_exceeded", over_limit),
            ("no_entitlement", not entitled),
        )
        if fired
    ]
    level: BadgeLevel = "red" if red else "yellow" if yellow else "green"
    return HealthBadge(level, tuple(red + yellow))


def is_entitled(sub: Mapping[str, Any] | None, now: datetime) -> bool:
    """An active or trialing subscription whose period has not ended. M3 moves this to core."""
    if sub is None:
        return False
    end = sub.get("current_period_end")
    return sub.get("status") in ("active", "trialing") and end is not None and end > now


def activity_bucket(last_login_at: datetime | None, now: datetime) -> ActivityBucket:
    if last_login_at is None:
        return "never"
    age = now - last_login_at
    if age <= timedelta(days=7):
        return "7d"
    if age <= timedelta(days=30):
        return "30d"
    return "dormant"


def model_status(rows: Sequence[Mapping[str, Any]]) -> ModelStatus:
    """Promoted when any industry has an active version; native when a forecast ran."""
    if any(row.get("active_version") for row in rows):
        return "promoted"
    if any(row.get("last_forecast_at") is not None for row in rows):
        return "native"
    return "none"


def _by_tenant(rows: Iterable[Mapping[str, Any]]) -> dict[Any, list[Mapping[str, Any]]]:
    grouped: dict[Any, list[Mapping[str, Any]]] = defaultdict(list)
    for row in rows:
        grouped[row["tenant_id"]].append(row)
    return grouped


def _current_subscription(rows: Sequence[Mapping[str, Any]]) -> Mapping[str, Any] | None:
    current = [row for row in rows if row.get("is_current")]
    if not current:
        return None
    return max(current, key=lambda row: row.get("created_at") or datetime.min.replace(tzinfo=UTC))


def _over(used: int | None, limit: int | None) -> bool:
    return used is not None and limit is not None and used > limit


def failed_since(job: Mapping[str, Any], since: datetime) -> bool:
    if job.get("status") != "failed":
        return False
    at = job.get("completed_at") or job.get("updated_at")
    return at is not None and at >= since


def _latest(values: Iterable[datetime | None]) -> datetime | None:
    present = [value for value in values if value is not None]
    return max(present) if present else None


def _row(
    tenant: Mapping[str, Any],
    stats: Mapping[str, Any] | None,
    subscriptions: Sequence[Mapping[str, Any]],
    jobs: Sequence[Mapping[str, Any]],
    integrations: Sequence[Mapping[str, Any]],
    models: Sequence[Mapping[str, Any]],
    now: datetime,
) -> CustomerRow:
    stats = stats or {}
    sub = _current_subscription(subscriptions)
    entitled = is_entitled(sub, now)
    since = now - JOBS_WINDOW
    failed = sum(1 for job in jobs if failed_since(job, since))
    stale = sum(1 for job in jobs if job.get("stale"))
    in_error = sum(1 for item in integrations if item.get("status") == "error")
    users_active = stats.get("users_active")
    active_skus = stats.get("active_skus")
    over_limit = _over(active_skus, tenant.get("max_skus")) or _over(
        users_active, tenant.get("max_users")
    )
    return CustomerRow(
        tenant_id=tenant["tenant_id"],
        slug=tenant["slug"],
        display_name=tenant["display_name"],
        account_kind=tenant["account_kind"],
        industry=tenant.get("industry"),
        status=tenant["status"],
        created_at=tenant["created_at"],
        onboarding_status=tenant.get("onboarding_status"),
        plan_id=sub.get("plan_id") if sub else None,
        plan_name=sub.get("plan_name") if sub else None,
        subscription_status=sub.get("status") if sub else None,
        period_end=sub.get("current_period_end") if sub else None,
        entitled=entitled,
        users_active=users_active,
        max_users=tenant.get("max_users"),
        active_skus=active_skus,
        max_skus=tenant.get("max_skus"),
        last_login_at=stats.get("last_login_at"),
        last_sale_at=stats.get("last_sale_at"),
        last_forecast_at=_latest(row.get("last_forecast_at") for row in models),
        model_status=model_status(models),
        badge=health_badge(
            integrations_in_error=in_error,
            failed_jobs_24h=failed,
            past_due=bool(sub and sub.get("status") == "past_due"),
            stale_jobs=stale,
            over_limit=over_limit,
            entitled=entitled,
        ),
        integrations_in_error=in_error,
        failed_jobs_24h=failed,
        stale_jobs=stale,
    )


def build_directory(
    *,
    tenants: Sequence[Mapping[str, Any]],
    stats: Sequence[Mapping[str, Any]],
    subscriptions: Sequence[Mapping[str, Any]],
    jobs: Sequence[Mapping[str, Any]],
    integrations: Sequence[Mapping[str, Any]],
    models: Sequence[Mapping[str, Any]],
    now: datetime,
) -> Directory:
    """Compose the six read functions' rows into customers, others and the not-counted line."""
    stats_by = {row["tenant_id"]: row for row in stats}
    subs_by = _by_tenant(subscriptions)
    jobs_by = _by_tenant(jobs)
    integrations_by = _by_tenant(integrations)
    models_by = _by_tenant(models)

    customers: list[CustomerRow] = []
    others: list[CustomerRow] = []
    not_counted = dict.fromkeys(OTHER_KINDS, 0)
    for tenant in tenants:
        kind = tenant["account_kind"]
        if kind != "customer" and kind not in OTHER_KINDS:
            continue  # the operator workspace is never listed, whatever a function returns
        tid = tenant["tenant_id"]
        row = _row(
            tenant,
            stats_by.get(tid),
            subs_by.get(tid, []),
            jobs_by.get(tid, []),
            integrations_by.get(tid, []),
            models_by.get(tid, []),
            now,
        )
        if kind == "customer":
            customers.append(row)
        else:
            others.append(row)
            not_counted[kind] += 1
    return Directory(customers=customers, others=others, not_counted=not_counted)


def filter_rows(
    rows: Sequence[CustomerRow],
    *,
    q: str | None = None,
    industry: str | None = None,
    status: str | None = None,
    plan: str | None = None,
    health: str | None = None,
    activity: str | None = None,
    now: datetime,
) -> list[CustomerRow]:
    """Search covers name and slug (substring, any case) and the full tenant id."""
    needle = (q or "").strip().casefold()

    def keep(row: CustomerRow) -> bool:
        if needle and not (
            needle in row.display_name.casefold()
            or needle in row.slug.casefold()
            or needle == str(row.tenant_id)
        ):
            return False
        if industry and row.industry != industry:
            return False
        if status and row.status != status:
            return False
        if plan and row.plan_id != plan:
            return False
        if health and row.badge.level != health:
            return False
        return not (activity and activity_bucket(row.last_login_at, now) != activity)

    return [row for row in rows if keep(row)]


def sort_rows(rows: Sequence[CustomerRow], sort: str) -> list[CustomerRow]:
    """``health`` puts red first then name; date sorts put the newest first and nulls last."""
    if sort == "health":
        return sorted(rows, key=lambda r: (_LEVEL_RANK[r.badge.level], r.display_name.casefold()))
    if sort == "name":
        return sorted(rows, key=lambda r: r.display_name.casefold())
    if sort not in _DATE_SORT_FIELD:
        raise ValueError(f"Unknown sort: {sort}")
    field = _DATE_SORT_FIELD[sort]
    by_name = sorted(rows, key=lambda r: r.display_name.casefold())
    dated = [r for r in by_name if getattr(r, field) is not None]
    undated = [r for r in by_name if getattr(r, field) is None]
    return sorted(dated, key=lambda r: getattr(r, field), reverse=True) + undated


def jobs_since(now: datetime) -> datetime:
    """The jobs read's ``since``, floored to the minute so its cache key repeats within a minute."""
    return (now - JOBS_WINDOW).replace(second=0, microsecond=0)


async def load_directory(
    request: Request,
    principal: PlatformPrincipal,
    *,
    now: datetime,
    max_age_s: float = platform_read.CACHE_TTL_S,
) -> tuple[Directory, datetime]:
    """Read the six functions and compose the directory; returns it with the oldest observation."""
    since = jobs_since(now)
    # The platform role has two connections. Do not queue six checkouts per request.
    slots = asyncio.Semaphore(2)

    async def read(name: str, **params: object) -> platform_read.PlatformResult:
        async with slots:
            return await platform_read.call(
                request, principal, name, max_age_s=max_age_s, **params
            )

    tenants, stats, subscriptions, jobs, integrations, models = await asyncio.gather(
        read("tenants"),
        read("tenant_stats"),
        read("subscriptions"),
        read("jobs", since=since, limit=JOBS_LIMIT),
        read("integrations"),
        read("models"),
    )
    results = (tenants, stats, subscriptions, jobs, integrations, models)
    directory = build_directory(
        tenants=tenants.rows,
        stats=stats.rows,
        subscriptions=subscriptions.rows,
        jobs=jobs.rows,
        integrations=integrations.rows,
        models=models.rows,
        now=now,
    )
    return directory, min(result.observed_at for result in results)
