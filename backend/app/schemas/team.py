"""Team members: listing and owner/admin changes to role and access."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, model_validator

AssignableRole = Literal["owner", "admin", "analyst", "viewer"]


class TeamMember(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    full_name: str
    role: str
    is_active: bool
    last_login_at: datetime | None
    created_at: datetime


class TeamList(BaseModel):
    members: list[TeamMember]


class TeamMemberUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: AssignableRole | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def _something_to_change(self) -> TeamMemberUpdate:
        if self.role is None and self.is_active is None:
            raise ValueError("Give a new role, a new active state, or both.")
        return self
