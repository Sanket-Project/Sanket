"""Logs carry no secrets and no email addresses (production remediation 2026-12-15, P2-5).

Sign-up, invite and demo-request logs wrote customers' email addresses, and
nothing stopped a secret passed as a log field (or a credentialed URL inside
an error message) from reaching the log stream. SQL errors could also echo
bound parameters.
"""

from __future__ import annotations

import ast
from pathlib import Path

from app.config import get_settings
from app.core.database import Database
from app.core.logging import redact_secrets

APP = Path(__file__).resolve().parents[1] / "app"
LEVELS = {"debug", "info", "warning", "error", "exception", "critical"}


def test_secret_fields_are_redacted_at_any_depth():
    event = {
        "event": "x",
        "password": "hunter2",
        "client_secret": "abc",
        "refresh_token": "r1",
        "Authorization": "Bearer t",
        "api_key": "k",
        "dsn": "postgresql://u:p@h/db",
        "database_url": "postgresql://u:p@h/db",
        "nested": {"access_token": "a", "list": [{"key_secret": "s"}], "count": 3},
    }

    out = redact_secrets(None, "info", event)

    for key in (
        "password",
        "client_secret",
        "refresh_token",
        "Authorization",
        "api_key",
        "dsn",
        "database_url",
    ):
        assert out[key] == "[redacted]", key
    assert out["nested"]["access_token"] == "[redacted]"
    assert out["nested"]["list"][0]["key_secret"] == "[redacted]"
    assert out["nested"]["count"] == 3


def test_ordinary_fields_are_kept():
    event = {
        "event": "x",
        "tenant_id": "t",
        "input_tokens": 120,
        "token_reissued": True,
        "status": 200,
    }

    out = redact_secrets(None, "info", dict(event))

    assert out == event


def test_credentials_inside_urls_are_scrubbed_from_any_text():
    out = redact_secrets(
        None,
        "warning",
        {
            "event": "could not reach postgresql+asyncpg://sanket_app:s3cret@db:5432/sanket",
            "error": "redis://:pw@cache:6379/0 refused",
        },
    )

    assert "s3cret" not in out["event"]
    assert "sanket_app:[redacted]@db" in out["event"]
    assert "pw@" not in out["error"]


# Deferred minors from the 15 Dec review: private keys and credential blobs
# were kept, a password containing "@" leaked its tail, and boolean flags
# about secrets ("has_password") were blanked for nothing.
def test_private_keys_and_credentials_are_redacted():
    out = redact_secrets(
        None,
        "info",
        {
            "event": "x",
            "private_key": "-----BEGIN PRIVATE KEY-----abc",
            "credentials": {"client_email": "svc@x.iam"},
            "firebase_credentials_json": '{"private_key": "abc"}',
        },
    )

    for key in ("private_key", "credentials", "firebase_credentials_json"):
        assert out[key] == "[redacted]", key


def test_a_password_containing_at_is_scrubbed_whole():
    out = redact_secrets(None, "error", {"event": "cannot reach postgresql://app:p@ss@word@db:5432/x"})

    assert "ss@word" not in out["event"]
    assert "word@" not in out["event"]
    assert "app:[redacted]@db:5432/x" in out["event"]


def test_boolean_flags_about_secrets_are_kept():
    event = {"event": "x", "has_password": True, "password_set": False, "token": None}

    out = redact_secrets(None, "info", dict(event))

    assert out == event


def test_redaction_runs_for_every_log_line(capsys):
    import logging

    import structlog

    from app.core.logging import configure_logging

    root = logging.getLogger()
    saved = (root.handlers[:], root.level)
    try:
        configure_logging(get_settings())
        structlog.get_logger("probe").warning("probe", password="hunter2")  # noqa: S106 - the secret under test
        logging.getLogger("third.party").warning("cannot reach postgresql://u:hunter3@db/x")
        out = capsys.readouterr().out
    finally:
        root.handlers[:] = saved[0]
        root.setLevel(saved[1])

    assert "hunter2" not in out
    assert "hunter3" not in out
    assert out.count("[redacted]") >= 2


def test_sql_errors_do_not_echo_parameters():
    db = Database(get_settings())
    try:
        assert db._engine.sync_engine.hide_parameters is True
    finally:
        db._engine.sync_engine.dispose()


def _email_log_calls() -> list[str]:
    found = []
    for path in APP.rglob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr in LEVELS
                and isinstance(node.func.value, ast.Name)
                and node.func.value.id in {"log", "logger", "_log", "LOG"}
            ):
                for kw in node.keywords:
                    if kw.arg and "email" in kw.arg.lower():
                        found.append(f"{path.relative_to(APP)}:{node.lineno} {kw.arg}")
    return found


def test_no_log_call_records_an_email_address():
    assert _email_log_calls() == []


def test_secret_query_parameters_are_scrubbed_from_any_text():
    out = redact_secrets(
        None,
        "info",
        {"event": "GET /ws?token=eyJ.payload.sig&page=3 and /x?api_key=k1&input_tokens=5"},
    )

    assert "payload" not in out["event"]
    assert "k1" not in out["event"]
    assert "/ws?token=[redacted]&page=3" in out["event"]
    assert "api_key=[redacted]&input_tokens=5" in out["event"]


def test_socket_sign_in_tokens_never_reach_the_server_log(capsys):
    """Uvicorn logs each socket's URL, and browsers put the token in it (walk 2026-12-15).

    Uvicorn's own loggers have their own handlers and skip the app's structlog
    chain, so this reproduces how uvicorn sets them up before loading the app.
    """
    import logging
    import logging.config

    from uvicorn.config import LOGGING_CONFIG

    from app.core.logging import configure_logging

    names = ("", "uvicorn", "uvicorn.error", "uvicorn.access")
    saved = {
        n: (lg.handlers[:], lg.filters[:], lg.level, lg.propagate, lg.disabled)
        for n in names
        for lg in [logging.getLogger(n)]
    }
    try:
        logging.config.dictConfig(LOGGING_CONFIG)
        configure_logging(get_settings())
        logging.getLogger("uvicorn.error").info(
            '%s - "WebSocket %s" [accepted]', "127.0.0.1:5000", "/ws?token=eyJ.member-token.sig"
        )
        logging.getLogger("uvicorn.access").warning(
            '%s - "%s %s HTTP/%s" %d', "127.0.0.1:5000", "GET", "/x?token=eyJ.other.sig", "1.1", 200
        )
        captured = capsys.readouterr()
    finally:
        for n, (handlers, filters, level, propagate, disabled) in saved.items():
            lg = logging.getLogger(n)
            lg.handlers[:] = handlers
            lg.filters[:] = filters
            lg.setLevel(level)
            lg.propagate = propagate
            lg.disabled = disabled

    out = captured.out + captured.err
    assert "WebSocket /ws?token=[redacted]" in out
    assert "member-token" not in out
    assert "other" not in out


def test_contact_fields_are_redacted():
    for key in ["phone", "email", "whatsapp", "full_name", "actor_email"]:
        assert redact_secrets(None,"info",{key:"private"})[key]=="[redacted]"
