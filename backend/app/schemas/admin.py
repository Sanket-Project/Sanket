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
