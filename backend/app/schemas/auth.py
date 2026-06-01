from __future__ import annotations

import uuid

from pydantic import BaseModel, EmailStr, Field


class SessionInfo(BaseModel):
    """Identity + tenant context returned to the client after authentication.

    The bearer token itself is a Firebase ID token (prod) or a dev token
    (local); this payload only carries the non-secret session metadata the SPA
    needs to render.
    """

    user_id: uuid.UUID
    tenant_id: uuid.UUID
    role: str
    active_industry: str
    email: str
    full_name: str


class DevLoginRequest(BaseModel):
    """Local dev-fallback login (only available when Firebase is not configured)."""

    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    tenant_slug: str = Field(
        min_length=2, max_length=63, pattern=r"^[a-z0-9][a-z0-9\-]*[a-z0-9]$"
    )


class DevLoginResponse(SessionInfo):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class FirebaseConfig(BaseModel):
    """Non-secret Firebase web config surfaced to the SPA (safe to expose)."""

    enabled: bool
    project_id: str | None = None
    api_key: str | None = None
