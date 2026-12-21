"""Validated daily email settings stored alongside buying-sheet ranking counts."""

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services.notifications.email import address


class SendSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool = Field(default=False, strict=True)
    recipients: list[str] = Field(default_factory=list, max_length=5)
    send_hour: int = Field(default=8, ge=0, le=23, strict=True)
    timezone: str = Field(default="Asia/Kolkata", max_length=64)

    @field_validator("recipients")
    @classmethod
    def validate_recipients(cls, values):
        return list(dict.fromkeys(address(value) for value in values))

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Choose a valid IANA timezone") from None
        return value


def send_settings(settings):
    stored = ((settings or {}).get("buying_sheet") or {}).get("send") or {}
    return {
        **SendSettings().model_dump(),
        "configured_by": None,
        "last_attempt_on": None,
        "last_sent_on": None,
        "last_status": None,
        **stored,
    }


def merge_send(tenant, updates):
    settings = dict(tenant.settings or {})
    buying = dict(settings.get("buying_sheet") or {})
    buying["send"] = {**(buying.get("send") or {}), **updates}
    tenant.settings = {**settings, "buying_sheet": buying}
