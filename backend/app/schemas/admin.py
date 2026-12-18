"""Request and response models for /api/v1/admin (spec §9)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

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


class _Out(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PlatformEventOut(_Out):
    """One platform_audit_events row."""

    id: int
    occurred_at: datetime
    actor_user_id: uuid.UUID | None
    actor_email: str | None
    actor_role: str | None
    action: str
    target_type: str
    target_id: str | None
    tenant_id: uuid.UUID | None
    outcome: str
    detail: dict[str, Any] | None
    ip_address: str | None
    user_agent: str | None
    request_id: str | None


class CustomerCountsOut(_Out):
    total: int
    active: int
    on_trial: int
    suspended: int
    archived: int


class SignupDayOut(_Out):
    day: date
    count: int


class DueTenantOut(_Out):
    tenant_id: uuid.UUID
    display_name: str
    slug: str
    due_at: datetime | None


class MrrOut(_Out):
    amount_cents: int
    currency: Literal["INR"]
    subscriptions_counted: int


class ManualContractOut(_Out):
    tenant_id: uuid.UUID
    display_name: str
    contract_reference: str
    period_end: datetime | None


class ActivityOut(_Out):
    last_7d: int
    last_30d: int
    dormant: int
    never: int


class RunsTodayOut(_Out):
    forecast: int
    hybrid: int


class JobBacklogOut(_Out):
    pending: int
    stale: int


class ModelCountsOut(_Out):
    promoted: int
    native: int
    none: int


class IntegrationErrorOut(_Out):
    tenant_id: uuid.UUID
    display_name: str
    provider: str
    error_code: str | None
    since: datetime | None


class HealthStripItemOut(_Out):
    key: str
    name: str
    status: ComponentStatusName


class CustomerActionOut(_Out):
    tenant_id: uuid.UUID
    display_name: str | None
    action: str
    entity_type: str | None
    occurred_at: datetime


class OverviewOut(_Out):
    observed_at: datetime
    customers: CustomerCountsOut
    not_counted: NotCountedOut
    signups_30d: list[SignupDayOut]
    trials_ending_7d: list[DueTenantOut]
    past_due: list[DueTenantOut]
    mrr: MrrOut
    manual_contracts: list[ManualContractOut]
    cancellations_this_month: int
    activity: ActivityOut
    forecast_runs_today: RunsTodayOut
    failed_runs_24h: int
    jobs: JobBacklogOut
    jobs_truncated: bool
    models: ModelCountsOut
    integrations_in_error: list[IntegrationErrorOut]
    integrations_in_error_total: int
    health_strip: list[HealthStripItemOut]
    platform_events: list[PlatformEventOut]
    customer_actions: list[CustomerActionOut]


class SearchResultOut(_Out):
    kind: Literal["tenant", "user"]
    id: uuid.UUID
    tenant_id: uuid.UUID
    label: str
    secondary: str | None
    href: str


class SearchOut(_Out):
    results: list[SearchResultOut]


class NotificationOut(_Out):
    id: str
    severity: Literal["critical", "warning", "info"]
    title: str
    href: str
    occurred_at: datetime | None


class NotificationsOut(_Out):
    items: list[NotificationOut]
    attention: int
    observed_at: datetime


class TenantProfileOut(_Out):
    id: uuid.UUID
    slug: str
    display_name: str
    account_kind: str
    status: str
    industry: str
    tier: str
    created_at: datetime
    trial_ends_at: datetime | None
    contract_ends_at: datetime | None
    max_skus: int | None
    max_users: int | None
    onboarding_status: str | None
    onboarding_completed_at: datetime | None


class SupportSessionOut(_Out):
    session_id: uuid.UUID
    tenant_id: uuid.UUID
    reason: str
    expires_at: datetime


class TenantDetailOut(_Out):
    profile: TenantProfileOut
    summary: CustomerRowOut | None
    summary_unavailable_reason: str | None
    observed_at: datetime | None
    support_session: SupportSessionOut | None


class MemberOut(_Out):
    user_id: uuid.UUID
    email: str
    full_name: str | None
    role: str
    is_active: bool
    last_login_at: datetime | None
    created_at: datetime


class PendingInviteOut(_Out):
    invite_id: uuid.UUID
    email: str
    role: str
    invitee_name: str | None
    expires_at: datetime
    created_at: datetime


class TenantUsersOut(_Out):
    members: list[MemberOut]
    pending_invites: list[PendingInviteOut]


class QualitySummaryOut(_Out):
    score: int | float
    grade: str
    critical: int
    warnings: int
    issues_found: int


class DataCoverageOut(_Out):
    active_skus: int
    products: int
    active_locations: int
    sales_rows: int
    first_sale_at: datetime | None
    last_sale_at: datetime | None
    weeks_covered: int | None
    last_import_at: datetime | None
    quality: QualitySummaryOut | None
    quality_unavailable_reason: str | None


class ConnectionOut(_Out):
    connection_id: uuid.UUID
    provider: str
    status: str
    last_sync_at: datetime | None
    last_sync_status: str | None
    error_code: str | None
    status_changed_at: datetime | None
    created_at: datetime
    has_error_detail: bool


class SignalCountOut(_Out):
    signal_type: str
    status: str
    count: int


class SignalsOut(_Out):
    total: int
    last_30d: int
    last_arrival_at: datetime | None
    by_type: list[SignalCountOut]


class TenantAuditItemOut(_Out):
    audit_id: int
    action: str
    entity_type: str
    entity_id: str | None
    user_email: str | None
    occurred_at: datetime
    has_values: bool


class TenantAuditPageOut(_Out):
    items: list[TenantAuditItemOut]
    total: int
    page: int
    page_size: int


class OpenSupportSessionIn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    reason: str = Field(min_length=10, max_length=500)
    duration_minutes: int = Field(default=60, ge=1)


class ActiveSupportSessionOut(_Out):
    session: SupportSessionOut | None


class SupportSessionEndedOut(_Out):
    session_id: uuid.UUID
    tenant_id: uuid.UUID
    ended_at: datetime


class DataQualityReportOut(BaseModel):
    """The full data_quality_audit.audit() result, findings and samples included. 🔒"""

    model_config = ConfigDict(extra="allow")

    industry: str
    health_score: int | float
    grade: str
    checks_run: int
    issues_found: int
    critical: int
    warnings: int
    fixable_automatically: list[str]
    findings: list[dict[str, Any]]
    generated_at: str


class AdminSkuOut(_Out):
    sku_id: uuid.UUID
    sku_code: str
    product_name: str | None
    category: str | None
    is_active: bool
    created_at: datetime


class SkuPageOut(_Out):
    items: list[AdminSkuOut]
    total: int


class ImportOut(_Out):
    audit_id: int
    action: str
    user_email: str | None
    occurred_at: datetime
    detail: dict[str, Any]


class ImportPageOut(_Out):
    items: list[ImportOut]
    total: int


class IntegrationErrorDetailOut(_Out):
    connection_id: uuid.UUID
    provider: str
    error_code: str | None
    error_message: str | None
    status_changed_at: datetime | None


class TenantAuditDetailOut(_Out):
    audit_id: int
    action: str
    entity_type: str
    entity_id: str | None
    user_email: str | None
    occurred_at: datetime
    old_value: dict[str, Any] | list[Any] | None
    new_value: dict[str, Any] | list[Any] | None
    request_id: str | None


class AuditPageOut(_Out):
    items: list[PlatformEventOut]
    total: int
    page: int
    page_size: int
    observed_at: datetime
