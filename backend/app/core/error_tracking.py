"""Opt-in error tracking for the API (any Sentry-compatible service).

Off unless ``SENTRY_DSN`` is set. When on, it sends no personal data (see
``DATA_COLLECTION``), no performance traces unless
``SENTRY_TRACES_SAMPLE_RATE`` says so, and passes every event through the same
redaction as the logs before it leaves the process.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import sentry_sdk

from app.config import Settings
from app.core.logging import _scrub

if TYPE_CHECKING:
    from sentry_sdk.types import DataCollectionUserOptions, Event, Hint

# sentry-sdk 3 collects most request and runtime data unless told otherwise
# (it replaced send_default_pii with this). Off: who the user is, cookies,
# headers (Authorization, client IP), bodies and query strings, SQL
# parameters, queued job arguments, local variables, and AI prompts. A stack
# trace, the route and the exception remain, which is what a fix needs.
DATA_COLLECTION: DataCollectionUserOptions = {
    "user_info": False,
    "cookies": {"mode": "off"},
    "http_headers": {"request": {"mode": "off"}},
    "http_bodies": [],
    "url_query_params": {"mode": "off"},
    "database_query_data": False,
    "queues": False,
    "stack_frame_variables": False,
    "gen_ai": {"inputs": False, "outputs": False},
}


def _scrub_query_string(value: Any) -> Any:
    # Sentry keeps the raw query without its "?"; the log rules match a
    # secret parameter after "?" or "&".
    if isinstance(value, str):
        return _scrub(f"?{value}")[1:]
    return _scrub(value)


def before_send(event: Event, hint: Hint) -> Event | None:
    """Redact secrets anywhere in the event: names, URLs, messages, extras."""
    scrubbed: Event = _scrub(event)
    request = scrubbed.get("request")
    if isinstance(request, dict) and "query_string" in request:
        request["query_string"] = _scrub_query_string(event["request"]["query_string"])
    return scrubbed


def init_error_tracking(settings: Settings) -> bool:
    """Start error reporting if a DSN is configured; True when it started."""
    if settings.sentry_dsn is None:
        return False
    dsn = settings.sentry_dsn.get_secret_value().strip()
    if not dsn:
        return False
    sentry_sdk.init(
        dsn=dsn,
        environment=settings.app_env,
        release=None if settings.git_sha == "unknown" else settings.git_sha,
        data_collection=DATA_COLLECTION,
        traces_sample_rate=settings.sentry_traces_sample_rate,
        before_send=before_send,
    )
    return True
