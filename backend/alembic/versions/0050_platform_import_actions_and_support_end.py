"""Count v2 imports, and name the tenant when a support session ends.

* ``sanket_platform_tenant_stats()`` and ``sanket_platform_usage()`` (0047)
  counted three import audit actions. The retail v2 upload records
  ``retail_v2.import.confirmed``, so a customer importing that way showed no
  recent import. Both functions are rebuilt from 0047's text with the full list,
  ``app.core.import_actions.IMPORT_ACTIONS`` (copied here as a literal, since
  migrations do not import ``app``).
* ``sanket_platform_end_support_session`` (0044) returned only the end time, so
  the app could not write the customer's own audit row for it (spec §6.2: "both
  logs record it"). It now returns ``(ended_at, tenant_id)``, with the same
  checks and error codes. Its return type changes, so it is dropped and created
  again with 0044's owner and grants.

The downgrade restores all three functions exactly as 0047 and 0044 made them.

Revision ID: 0050
Revises: 0049
Create Date: 2026-12-18
"""

from __future__ import annotations

import importlib.util
from collections.abc import Sequence
from pathlib import Path
from types import ModuleType

from alembic import op

revision: str = "0050"
down_revision: str | None = "0049"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

IMPORT_ACTIONS = (
    "integration.upload",
    "import.confirmed",
    "import.plan_confirmed",
    "retail_v2.import.confirmed",
)
_IMPORT_ACTIONS_0047 = "('integration.upload', 'import.confirmed', 'import.plan_confirmed')"
_IMPORT_ACTIONS_SQL = "(" + ", ".join(f"'{a}'" for a in IMPORT_ACTIONS) + ")"

_STATS_SIG = "sanket_platform_tenant_stats()"
_USAGE_SIG = "sanket_platform_usage()"
_END_SIG = "sanket_platform_end_support_session(uuid,uuid)"
_DEFINER = "SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = on"

_END_BODY = """LANGUAGE plpgsql VOLATILE {definer} AS $$
        #variable_conflict use_column
        DECLARE v_role text; {declare}
        BEGIN
            v_role := public.sanket_platform_actor_role(p_actor);
            IF v_role IS NULL THEN
                RAISE EXCEPTION 'actor is not an active platform admin' USING ERRCODE = '42501';
            END IF;
            UPDATE public.support_access_sessions s SET ended_at = now(), ended_by = p_actor
             WHERE s.id = p_session AND s.ended_at IS NULL
               AND (s.admin_user_id = p_actor OR v_role = 'super_admin')
            RETURNING {returning};
            IF v_ended IS NULL THEN
                RAISE EXCEPTION 'support session not found' USING ERRCODE = 'P0002';
            END IF;
            {result}
        END $$"""

# Exactly as 0044 created it.
_END_0044 = (
    "CREATE FUNCTION public.sanket_platform_end_support_session(p_actor uuid, p_session uuid)\n"
    "        RETURNS timestamptz "
    + _END_BODY.format(
        definer=_DEFINER,
        declare="v_ended timestamptz;",
        returning="s.ended_at INTO v_ended",
        result="RETURN v_ended;",
    )
)

_END_0050 = (
    "CREATE FUNCTION public.sanket_platform_end_support_session(p_actor uuid, p_session uuid)\n"
    "        RETURNS TABLE(ended_at timestamptz, tenant_id uuid) "
    + _END_BODY.format(
        definer=_DEFINER,
        declare="v_ended timestamptz; v_tenant uuid;",
        returning="s.ended_at, s.tenant_id INTO v_ended, v_tenant",
        result="ended_at := v_ended; tenant_id := v_tenant; RETURN NEXT;",
    )
)


def _revision_module(filename: str) -> ModuleType:
    path = Path(__file__).with_name(filename)
    spec = importlib.util.spec_from_file_location(f"_sanket_rev_{path.stem}", path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"0050: cannot load {path.name}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _with_actions(sql: str, actions: str) -> str:
    if sql.count(_IMPORT_ACTIONS_0047) != 1:
        raise RuntimeError("0050: expected exactly one import action list in the original function")
    return sql.replace(_IMPORT_ACTIONS_0047, actions)


def _rebuild_counts(actions: str) -> None:
    m47 = _revision_module("0047_platform_read_functions.py")
    for signature, original in (
        (_STATS_SIG, m47.DIRECTORY_FUNCTIONS[_STATS_SIG]),
        (_USAGE_SIG, m47.ACTIVITY_FUNCTIONS[_USAGE_SIG]),
    ):
        op.execute(f"DROP FUNCTION public.{signature}")
        m47._create({signature: _with_actions(original, actions)}, executable=True)


def _replace_end(sql: str) -> None:
    op.execute(f"DROP FUNCTION public.{_END_SIG}")
    op.execute(sql)
    # 0044's ownership steps: the owner needs CREATE only while it takes ownership.
    op.execute("GRANT CREATE ON SCHEMA public TO sanket_platform_writer")
    op.execute(f"ALTER FUNCTION public.{_END_SIG} OWNER TO sanket_platform_writer")
    op.execute(f"REVOKE ALL ON FUNCTION public.{_END_SIG} FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION public.{_END_SIG} TO sanket_app")
    op.execute("REVOKE CREATE ON SCHEMA public FROM sanket_platform_writer")


def upgrade() -> None:
    _rebuild_counts(_IMPORT_ACTIONS_SQL)
    _replace_end(_END_0050)


def downgrade() -> None:
    _replace_end(_END_0044)
    _rebuild_counts(_IMPORT_ACTIONS_0047)
