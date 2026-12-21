from __future__ import annotations

import logging
import re
import sys
from typing import Any

import structlog
from structlog.types import EventDict, WrappedLogger

from app.config import Settings


def _add_app_info(_logger: WrappedLogger, _method: str, event_dict: EventDict) -> EventDict:
    event_dict["app"] = "sanket"
    return event_dict


REDACTED = "[redacted]"
# A field is secret if any word of its name is one of these ("client_secret",
# "Authorization") or the name ends in one of the suffixes ("refresh_token",
# "api_key"). Counters such as "input_tokens" or flags such as
# "token_reissued" are kept.
_SECRET_WORDS = frozenset(
    {"password", "passwd", "secret", "authorization", "cookie", "credential", "credentials"}
)
_SECRET_SUFFIXES = ("ticket", "token", "api_key", "apikey", "private_key", "dsn", "database_url")
# user:password@ inside any URL in any text, e.g. a driver error naming its DSN.
# The password runs to the LAST "@" before the path, so one containing "@" is
# scrubbed whole.
_URL_CREDENTIALS = re.compile(r"(?i)(\b[a-z][a-z0-9+.-]*://[^:/@\s]*:)[^\s/]+@")
# A secret-named query parameter in any text, e.g. the realtime socket's
# "/ws?token=...": browsers cannot send headers on a socket handshake.
_QUERY_PARAM = re.compile(r"([?&])([A-Za-z0-9_.-]+)=([^&#\s\"']*)")


_EMAIL_TEXT = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_E164_PHONE_TEXT = re.compile(r"(?<!\w)\+[1-9]\d{9,14}\b")


def _is_secret_key(key: str) -> bool:
    name = key.lower().replace("-", "_")
    return bool(_SECRET_WORDS.intersection(name.split("_"))) or name.endswith(
        (
            *_SECRET_SUFFIXES,
            "email",
            "user_emails",
            "phone",
            "mobile",
            "contact",
            "recipient",
            "recipients",
            "address",
            "whatsapp",
            "full_name",
            "phone_number",
            "firebase_uid",
        )
    )


def _redact_query_param(match: re.Match[str]) -> str:
    sep, name, _ = match.groups()
    return f"{sep}{name}={REDACTED}" if _is_secret_key(name) else match.group(0)


def _scrub(value: Any) -> Any:
    if isinstance(value, str):
        value = _URL_CREDENTIALS.sub(rf"\1{REDACTED}@", value)
        value = _QUERY_PARAM.sub(_redact_query_param, value)
        value = _EMAIL_TEXT.sub(REDACTED, value)
        return _E164_PHONE_TEXT.sub(REDACTED, value)
    if isinstance(value, dict):
        return {
            # A flag such as has_password=True cannot leak a secret; keep it.
            k: REDACTED
            if isinstance(k, str) and _is_secret_key(k) and not isinstance(v, bool | None)
            else _scrub(v)
            for k, v in value.items()
        }
    if isinstance(value, list | tuple):
        return type(value)(_scrub(v) for v in value)
    return value


def redact_secrets(_logger: WrappedLogger, _method: str, event_dict: EventDict) -> EventDict:
    """Replace secret-named fields and URL credentials before anything is written.

    Runs for structlog and standard-library records alike (audit 2026-12-15,
    P2-5). Callers should still not pass secrets; this is the backstop.
    """
    return _scrub(event_dict)


class _RedactRecordArgs(logging.Filter):
    """Scrub a standard-library record's message and arguments in place.

    Uvicorn's loggers keep their own handlers, so their lines never pass
    through ``redact_secrets``. Uvicorn logs each socket's URL, which carries
    the sign-in token (signed-in walk 2026-12-15). Arguments are scrubbed one
    by one, not merged into the message, because uvicorn's access formatter
    unpacks them.
    """

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = _scrub(record.msg)
        if isinstance(record.args, tuple):
            record.args = tuple(_scrub(arg) for arg in record.args)
        elif isinstance(record.args, dict):
            record.args = _scrub(record.args)
        return True


def _install_record_redaction(*logger_names: str) -> None:
    for name in logger_names:
        logger = logging.getLogger(name)
        if not any(isinstance(f, _RedactRecordArgs) for f in logger.filters):
            logger.addFilter(_RedactRecordArgs())


def configure_logging(settings: Settings) -> None:
    shared_processors: list[structlog.types.Processor] = [
        structlog.contextvars.merge_contextvars,
        structlog.stdlib.add_logger_name,
        structlog.stdlib.add_log_level,
        structlog.stdlib.PositionalArgumentsFormatter(),
        structlog.processors.TimeStamper(fmt="iso"),
        _add_app_info,
        structlog.processors.StackInfoRenderer(),
        redact_secrets,
    ]

    if settings.log_format == "json":
        renderer: structlog.types.Processor = structlog.processors.JSONRenderer()
    else:
        renderer = structlog.dev.ConsoleRenderer(colors=True)

    structlog.configure(
        processors=[
            *shared_processors,
            structlog.stdlib.ProcessorFormatter.wrap_for_formatter,
        ],
        logger_factory=structlog.stdlib.LoggerFactory(),
        wrapper_class=structlog.stdlib.BoundLogger,
        cache_logger_on_first_use=True,
    )

    formatter = structlog.stdlib.ProcessorFormatter(
        foreign_pre_chain=shared_processors,
        processors=[
            structlog.stdlib.ProcessorFormatter.remove_processors_meta,
            renderer,
        ],
    )

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(formatter)

    root_logger = logging.getLogger()
    root_logger.handlers.clear()
    root_logger.addHandler(handler)
    root_logger.setLevel(getattr(logging, settings.log_level))

    _install_record_redaction("uvicorn.error", "uvicorn.access")

    # Quiet noisy third-party loggers
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
    logging.getLogger("sqlalchemy.engine").setLevel(
        logging.DEBUG if settings.db_echo else logging.WARNING
    )
