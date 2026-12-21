"""Maintain usage_events partitions; stop exposing the partition helpers.

Production remediation 2026-12-15 (audit P2-3, P2-4):

* ``usage_events`` was created with monthly partitions for 2025-2027 only, and
  ``sanket_maintain_partitions()`` never covered it, so every metered write
  would fail from January 2028 with "no partition of relation usage_events".
  Maintenance now keeps 2 months back and 3 ahead, like ``trend_signals``.
* The partition helpers are SECURITY DEFINER functions owned by the migration
  superuser and, by PostgreSQL default, executable by every role, with
  unbounded window arguments: any database login could create thousands of
  partitions. EXECUTE is revoked from PUBLIC; only ``sanket_app`` (startup
  self-heal and the maintenance CronJob) may run ``sanket_maintain_partitions``,
  and the helpers refuse windows wider than 120 months / 40 quarters.

The function bodies are taken from the migrations that created them (0013,
0024, 0026) so this revision changes only what it says.

Revision ID: 0048
Revises: 0047
Create Date: 2026-12-15
"""

from __future__ import annotations

import importlib.util
from collections.abc import Sequence
from pathlib import Path
from types import ModuleType

from alembic import op

revision: str = "0048"
down_revision: str | None = "0047"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Ten years either way: far beyond any real window (maintenance uses 3 months
# / 4 quarters ahead) yet one call can create at most a few hundred partitions.
MAX_MONTHS = 120
MAX_QUARTERS = 40

_MONTHLY_SIG = "sanket_ensure_monthly_partitions(regclass, int, int, date)"
_QUARTERLY_SIG = "sanket_ensure_quarterly_partitions(regclass, int, int)"
_MAINTAIN_SIG = "sanket_maintain_partitions()"


def _revision_module(filename: str) -> ModuleType:
    path = Path(__file__).with_name(filename)
    spec = importlib.util.spec_from_file_location(f"_sanket_rev_{path.stem}", path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"0048: cannot load {path.name}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _swap(sql: str, old: str, new: str) -> str:
    if sql.count(old) != 1:
        raise RuntimeError(f"0048: expected exactly one {old!r} in the original function")
    return sql.replace(old, new)


def _original_sql() -> tuple[str, str, str]:
    """(quarterly, monthly, maintain) exactly as the head before 0048 had them."""
    quarterly = _revision_module("0013_auto_partition_maintenance.py")._CREATE_ENSURE_FN
    monthly = _revision_module("0024_trend_signal_partitions.py")._CREATE_MONTHLY_FN
    maintain = _revision_module("0026_location_forecast_results.py")._maintain_fn(
        include_location=True
    )
    return quarterly, monthly, maintain


def _bounded_sql() -> tuple[str, str, str]:
    quarterly, monthly, maintain = _original_sql()
    quarterly = _swap(
        quarterly,
        """    IF lookback_quarters < 0 OR lookahead_quarters < 0 THEN
        RAISE EXCEPTION 'lookback/lookahead quarters must be >= 0';""",
        f"""    IF lookback_quarters < 0 OR lookahead_quarters < 0
       OR lookback_quarters > {MAX_QUARTERS} OR lookahead_quarters > {MAX_QUARTERS} THEN
        RAISE EXCEPTION 'lookback/lookahead quarters must be between 0 and {MAX_QUARTERS}';""",
    )
    monthly = _swap(
        monthly,
        """    IF lookback_months < 0 OR lookahead_months < 0 THEN
        RAISE EXCEPTION 'lookback/lookahead months must be >= 0';""",
        f"""    IF lookback_months < 0 OR lookahead_months < 0
       OR lookback_months > {MAX_MONTHS} OR lookahead_months > {MAX_MONTHS} THEN
        RAISE EXCEPTION 'lookback/lookahead months must be between 0 and {MAX_MONTHS}';""",
    )
    maintain = _swap(
        maintain,
        "END;\n$$;",
        """
    parent := 'usage_events';
    created := sanket_ensure_monthly_partitions('usage_events'::regclass, 2, 3);
    RETURN NEXT;
END;
$$;""",
    )
    return quarterly, monthly, maintain


def upgrade() -> None:
    for statement in _bounded_sql():
        op.execute(statement)
    for signature in (_QUARTERLY_SIG, _MONTHLY_SIG, _MAINTAIN_SIG):
        op.execute(f"REVOKE EXECUTE ON FUNCTION {signature} FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION {_MAINTAIN_SIG} TO sanket_app")
    # Provision the usage_events window now rather than at the next boot.
    op.execute("SELECT sanket_maintain_partitions()")


def downgrade() -> None:
    for statement in _original_sql():
        op.execute(statement)
    op.execute(f"REVOKE EXECUTE ON FUNCTION {_MAINTAIN_SIG} FROM sanket_app")
    for signature in (_QUARTERLY_SIG, _MONTHLY_SIG, _MAINTAIN_SIG):
        op.execute(f"GRANT EXECUTE ON FUNCTION {signature} TO PUBLIC")
