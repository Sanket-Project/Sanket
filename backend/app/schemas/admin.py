"""Request and response models for /api/v1/admin (spec §9)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

PlatformRoleName = Literal["support", "admin", "super_admin"]


class AdminMe(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: uuid.UUID
    email: str
    full_name: str
    role: PlatformRoleName
    permissions: list[str]
    mfa_required: bool
    mfa_satisfied: bool
    environment: str
    git_sha: str | None


class AdminSignInRecorded(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recorded_at: datetime


ComponentStatusName = Literal["ok", "degraded", "down", "not_configured"]
OverallStatusName = Literal["ok", "degraded", "down"]
ApiWindow = Literal["1h", "24h", "7d"]


class HealthComponentOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    name: str
    status: ComponentStatusName
    reason: str
    latency_ms: int | None
    checked_at: datetime


class HealthOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    overall: OverallStatusName
    components: list[HealthComponentOut]
    checked_at: datetime


class ApiMetricsPointOut(BaseModel):
    """One step of fleet traffic; latencies are estimated from latency buckets."""

    model_config = ConfigDict(extra="forbid")

    start: datetime
    requests: int
    errors_5xx_rate: float
    p50_ms: float | None
    p95_ms: float | None


class ApiMetricsGroupOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    route_group: str
    requests: int
    errors_5xx: int
    p95_ms: float | None


class ApiMetricsOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    window: ApiWindow
    step_minutes: int
    points: list[ApiMetricsPointOut]
    by_group: list[ApiMetricsGroupOut]
    estimated: bool
    observed_at: datetime


BadgeLevelName = Literal["red", "yellow", "green"]
ActivityName = Literal["7d", "30d", "dormant", "never"]
TenantKindName = Literal["customer", "internal", "sandbox"]
CustomerSortName = Literal["health", "name", "last_login", "last_data", "last_forecast", "created"]


class ReasonOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str
    text: str


class HealthBadgeOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    level: BadgeLevelName
    label: str
    reasons: list[ReasonOut]


class CustomerRowOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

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
    model_status: Literal["promoted", "native", "none"]
    badge: HealthBadgeOut
    integrations_in_error: int
    failed_jobs_24h: int
    stale_jobs: int


class NotCountedOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    internal: int
    sandbox: int


class CustomerListOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[CustomerRowOut]
    total: int
    page: int
    page_size: int
    not_counted: NotCountedOut
    observed_at: datetime
