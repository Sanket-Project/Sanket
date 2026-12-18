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
