"""Opt-in error tracking for the ML API (any Sentry-compatible service).

Off unless ``ML_SENTRY_DSN`` is set. When on, it sends no personal data or
tenant rows (``DATA_COLLECTION``), no performance traces, and passes every
event through the backend's log redaction rules before it leaves the process.

The ML image ships only ``sanket_ml``, so those rules are copied here from
``app/core/logging.py``; ``backend/tests/test_error_tracking.py`` fails if the
two copies drift apart.
"""

from __future__ import annotations

import os
import re
from typing import TYPE_CHECKING, Any

import sentry_sdk

if TYPE_CHECKING:
    from sanket_ml.config import MLSettings

REDACTED = "[redacted]"

# --- copied from app/core/logging.py: keep identical ---------------------------
_SECRET_WORDS = frozenset(
    {"password", "passwd", "secret", "authorization", "cookie", "credential", "credentials"}
)
_SECRET_SUFFIXES = ("ticket", "token", "api_key", "apikey", "private_key", "dsn", "database_url")
_URL_CREDENTIALS = re.compile(r"(?i)(\b[a-z][a-z0-9+.-]*://[^:/@\s]*:)[^\s/]+@")
_QUERY_PARAM = re.compile(r"([?&])([A-Za-z0-9_.-]+)=([^&#\s\"']*)")


def _is_secret_key(key: str) -> bool:
    name = key.lower().replace("-", "_")
    return bool(_SECRET_WORDS.intersection(name.split("_"))) or name.endswith(_SECRET_SUFFIXES)


def _redact_query_param(match: re.Match[str]) -> str:
    sep, name, _ = match.groups()
    return f"{sep}{name}={REDACTED}" if _is_secret_key(name) else match.group(0)


def _scrub(value: Any) -> Any:
    if isinstance(value, str):
        value = _URL_CREDENTIALS.sub(rf"\1{REDACTED}@", value)
        return _QUERY_PARAM.sub(_redact_query_param, value)
    if isinstance(value, dict):
        return {
            k: REDACTED
            if isinstance(k, str) and _is_secret_key(k) and not isinstance(v, bool | None)
            else _scrub(v)
            for k, v in value.items()
        }
    if isinstance(value, list | tuple):
        return type(value)(_scrub(v) for v in value)
    return value


# --- end of the copy ------------------------------------------------------------

# Same policy as app/core/error_tracking.py: sentry-sdk 3 collects most
# request and runtime data unless told otherwise.
DATA_COLLECTION: dict[str, Any] = {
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


def before_send(event: dict[str, Any], hint: dict[str, Any]) -> dict[str, Any] | None:
    """Redact secrets anywhere in the event: names, URLs, messages, extras."""
    scrubbed: dict[str, Any] = _scrub(event)
    request = scrubbed.get("request")
    query = (
        event.get("request", {}).get("query_string")
        if isinstance(event.get("request"), dict)
        else None
    )
    if isinstance(request, dict) and isinstance(query, str):
        # The raw query has no "?", which the parameter rule needs.
        request["query_string"] = _scrub(f"?{query}")[1:]
    return scrubbed


def init_error_tracking(settings: MLSettings) -> bool:
    """Start error reporting if a DSN is configured; True when it started."""
    if settings.sentry_dsn is None:
        return False
    dsn = settings.sentry_dsn.get_secret_value().strip()
    if not dsn:
        return False
    # The image bakes in the commit it was built from (Dockerfile ARG GIT_SHA).
    git_sha = os.environ.get("GIT_SHA", "unknown")
    sentry_sdk.init(
        dsn=dsn,
        environment=settings.environment,
        release=None if git_sha == "unknown" else git_sha,
        traces_sample_rate=0.0,
        data_collection=DATA_COLLECTION,
        before_send=before_send,
    )
    return True
