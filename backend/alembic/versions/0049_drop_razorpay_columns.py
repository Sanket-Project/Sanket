"""Remove Razorpay from the schema.

The payment provider was removed on 2026-12-15
(docs/superpowers/specs/2026-12-15-remove-razorpay-design.md). This revision:

* drops ``plans.razorpay_plan_id``, ``subscriptions.razorpay_customer_id`` and
  ``subscriptions.razorpay_subscription_id``. Their column grants (0021, 0040,
  0047) and the unique constraint on the subscription id go with them;
* rewrites ``sanket_resolve_tenant`` (0040) without its ``subscription`` kind,
  which read the dropped column. That kind now falls through to NULL;
* rebuilds ``sanket_platform_subscriptions()`` (0047) without the
  ``razorpay_billed`` column. Its return type changes, so it is dropped and
  created again with 0047's owner and grants.

Every column was NULL in every known database when this was written. The
downgrade restores the columns (empty), the constraint, the grants and both
functions exactly as 0040 and 0047 created them.

Revision ID: 0049
Revises: 0048
Create Date: 2026-12-15
"""

from __future__ import annotations

import importlib.util
from collections.abc import Sequence
from pathlib import Path
from types import ModuleType

from alembic import op

revision: str = "0049"
down_revision: str | None = "0048"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SUBSCRIPTIONS_SIG = "sanket_platform_subscriptions()"

# sanket_resolve_tenant exactly as 0040 created it (0040 inlines it, so it is
# copied here rather than imported). Only the leading CREATE differs.
_RESOLVE_TENANT_0040 = """CREATE OR REPLACE FUNCTION public.sanket_resolve_tenant(p_kind text,p_key text)
        RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
        SET search_path=pg_catalog,public SET row_security=on AS $$
        DECLARE v_ids uuid[];
        BEGIN
            IF p_key IS NULL OR p_key='' OR length(p_key)>1024 THEN RETURN NULL; END IF;
            CASE p_kind
              WHEN 'slug' THEN SELECT array_agg(id) INTO v_ids FROM public.tenants WHERE slug=p_key;
              WHEN 'uid' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.users WHERE firebase_uid=p_key;
              WHEN 'user_id' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.users WHERE id::text=p_key;
              WHEN 'email' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.users WHERE email=p_key;
              WHEN 'invite' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.invites
                  WHERE token_hash=p_key AND status='pending' AND expires_at>now();
              WHEN 'shopify' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.integration_connections
                  WHERE provider='shopify' AND shop_domain=p_key;
              WHEN 'push' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.integration_connections
                  WHERE provider IN ('rest_api','webhooks') AND status='connected'
                    AND state->'config'->>'push_token_sha256'=p_key;
              WHEN 'subscription' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.subscriptions
                  WHERE razorpay_subscription_id=p_key;
              ELSE RETURN NULL;
            END CASE;
            -- Ambiguous identity must not select an arbitrary workspace.
            IF cardinality(v_ids)=1 THEN RETURN v_ids[1]; END IF;
            RETURN NULL;
        END $$"""

_SUBSCRIPTION_KIND = """              WHEN 'subscription' THEN SELECT array_agg(tenant_id) INTO v_ids FROM public.subscriptions
                  WHERE razorpay_subscription_id=p_key;
"""


def _revision_module(filename: str) -> ModuleType:
    path = Path(__file__).with_name(filename)
    spec = importlib.util.spec_from_file_location(f"_sanket_rev_{path.stem}", path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"0049: cannot load {path.name}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _without(sql: str, part: str) -> str:
    if sql.count(part) != 1:
        raise RuntimeError(f"0049: expected exactly one {part!r} in the original function")
    return sql.replace(part, "")


def _platform_read() -> ModuleType:
    return _revision_module("0047_platform_read_functions.py")


def upgrade() -> None:
    op.execute(_without(_RESOLVE_TENANT_0040, _SUBSCRIPTION_KIND))

    m47 = _platform_read()
    original = m47.DIRECTORY_FUNCTIONS[_SUBSCRIPTIONS_SIG]
    rebuilt = _without(
        _without(original, "razorpay_billed boolean, "), "p.razorpay_plan_id IS NOT NULL, "
    )
    op.execute(f"DROP FUNCTION public.{_SUBSCRIPTIONS_SIG}")
    m47._create({_SUBSCRIPTIONS_SIG: rebuilt}, executable=True)

    op.execute("ALTER TABLE public.plans DROP COLUMN razorpay_plan_id")
    op.execute(
        "ALTER TABLE public.subscriptions "
        "DROP COLUMN razorpay_customer_id, DROP COLUMN razorpay_subscription_id"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE public.plans ADD COLUMN razorpay_plan_id text")
    op.execute(
        "ALTER TABLE public.subscriptions "
        "ADD COLUMN razorpay_customer_id text, ADD COLUMN razorpay_subscription_id text, "
        "ADD CONSTRAINT subscriptions_razorpay_subscription_id_key UNIQUE (razorpay_subscription_id)"
    )
    op.execute("GRANT UPDATE (razorpay_plan_id) ON public.plans TO sanket_app")  # 0021
    op.execute(
        "GRANT SELECT (razorpay_subscription_id) ON public.subscriptions TO sanket_identity_lookup"
    )  # 0040
    op.execute("GRANT SELECT (razorpay_plan_id) ON public.plans TO sanket_platform_reader")  # 0047

    m47 = _platform_read()
    op.execute(f"DROP FUNCTION public.{_SUBSCRIPTIONS_SIG}")
    m47._create({_SUBSCRIPTIONS_SIG: m47.DIRECTORY_FUNCTIONS[_SUBSCRIPTIONS_SIG]}, executable=True)

    op.execute(_RESOLVE_TENANT_0040)
