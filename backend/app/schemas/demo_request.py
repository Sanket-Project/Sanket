from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models.enums import IndustryCode


class DemoRequestCreate(BaseModel):
    """A lead from someone with no workspace yet.

    `source` defaults to the landing page's form so that page needs no change;
    sign-in's request-access form sends 'request_access'.
    """

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    company: str = Field(min_length=1, max_length=100)
    industry: IndustryCode
    tier: str | None = Field(default=None, max_length=50)
    message: str | None = Field(default=None, max_length=2000)
    source: Literal["landing_demo", "request_access"] = "landing_demo"


class DemoRequestReceived(BaseModel):
    """All an anonymous caller gets back: the lead is never echoed."""

    received: bool = True
