"""Manage SANKET platform operators and workspace kinds (spec §4.3).

The only way to grant or remove a platform role. It connects with
MIGRATION_DATABASE_URL, the operator-held credential that already runs
migrations; no runtime role can write platform_admins.

Usage:
    python -m app.scripts.platform_admin create-operator-workspace
    python -m app.scripts.platform_admin grant --email ops@sanket.app --role admin --name "Ops Person" [--dev-password]
    python -m app.scripts.platform_admin deactivate --email ops@sanket.app
    python -m app.scripts.platform_admin mark-internal --slug swecha-demo
    python -m app.scripts.platform_admin mark-customer --slug swecha-demo
    python -m app.scripts.platform_admin list

Operator emails must not be used by any customer workspace: one Firebase
identity maps to one SANKET user.
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import json
import os
import socket
import sys
import uuid

from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

from app.config import get_settings
from app.core.security import hash_password

ROLES = ("support", "admin", "super_admin")
_EMAIL = TypeAdapter(EmailStr)


class CliError(RuntimeError):
    """A refusal the operator can act on."""


def _cli_actor() -> str:
    return f"cli:{getpass.getuser()}@{socket.gethostname()}"


async def _audit(
    conn: AsyncConnection,
    action: str,
    target_type: str,
    target_id: str,
    tenant_id: uuid.UUID | None,
    detail: dict,
) -> None:
    await conn.execute(
        text(
            "INSERT INTO platform_audit_events (actor_role, action, target_type, target_id, tenant_id, outcome, detail) "
            "VALUES ('cli', :action, :target_type, :target_id, :tenant, 'success', CAST(:detail AS jsonb))"
        ),
        {
            "action": action,
            "target_type": target_type,
            "target_id": target_id,
            "tenant": tenant_id,
            "detail": json.dumps({"cli_actor": _cli_actor(), **detail}),
        },
    )


async def _operator(conn: AsyncConnection, slug: str) -> uuid.UUID:
    tenant_id = await conn.scalar(
        text("SELECT id FROM tenants WHERE account_kind = 'operator' AND slug = :slug"),
        {"slug": slug},
    )
    if tenant_id is None:
        raise CliError("No operator workspace with that slug. Run create-operator-workspace first.")
    return tenant_id


async def create_operator_workspace(conn: AsyncConnection, *, slug: str) -> uuid.UUID:
    existing = (
        await conn.execute(text("SELECT id, slug FROM tenants WHERE account_kind = 'operator'"))
    ).first()
    if existing is not None:
        if existing.slug != slug:
            raise CliError(f"An operator workspace already exists with slug {existing.slug!r}")
        return existing.id
    if await conn.scalar(text("SELECT 1 FROM tenants WHERE slug = :slug"), {"slug": slug}):
        raise CliError(f"Slug {slug!r} belongs to a customer workspace")
    tenant_id = uuid.uuid4()
    await conn.execute(
        text(
            "INSERT INTO tenants (id, slug, display_name, tier, status, industry, account_kind, settings) "
            "VALUES (:id, :slug, 'SANKET Platform', 'enterprise', 'active', 'fashion', 'operator', '{}'::jsonb)"
        ),
        {"id": tenant_id, "slug": slug},
    )
    await _audit(
        conn,
        "platform.tenant.create",
        "tenant",
        str(tenant_id),
        tenant_id,
        {"kind": "operator", "slug": slug},
    )
    return tenant_id


async def grant(
    conn: AsyncConnection,
    *,
    slug: str,
    email: str,
    role: str,
    full_name: str,
    password_hash: str | None = None,
) -> uuid.UUID:
    if role not in ROLES:
        raise CliError(f"Unknown platform role {role!r}; choose one of {', '.join(ROLES)}")
    try:
        # The sign-in API validates emails the same way; one it refuses could never sign in.
        _EMAIL.validate_python(email)
    except ValidationError as exc:
        raise CliError(
            f"{email!r} is not an address the sign-in page accepts. Use a real staff email."
        ) from exc
    tenant_id = await _operator(conn, slug)
    if await conn.scalar(
        text("SELECT 1 FROM users WHERE email = :e AND tenant_id <> :t"),
        {"e": email, "t": tenant_id},
    ):
        raise CliError(
            "That email already belongs to a customer workspace. Use a separate staff email."
        )
    user_id = await conn.scalar(
        text("SELECT id FROM users WHERE tenant_id = :t AND email = :e"),
        {"t": tenant_id, "e": email},
    )
    if user_id is None:
        user_id = uuid.uuid4()
        await conn.execute(
            text(
                "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, active_industry, is_active) "
                "VALUES (:id, :t, :e, :h, :n, 'owner', 'fashion', TRUE)"
            ),
            {"id": user_id, "t": tenant_id, "e": email, "h": password_hash, "n": full_name},
        )
    elif password_hash is not None:
        await conn.execute(
            text("UPDATE users SET password_hash = :h, is_active = TRUE WHERE id = :id"),
            {"h": password_hash, "id": user_id},
        )
    await conn.execute(
        text(
            "INSERT INTO platform_admins (user_id, role, is_active) VALUES (:u, CAST(:r AS platform_role), TRUE) "
            "ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, is_active = TRUE"
        ),
        {"u": user_id, "r": role},
    )
    await _audit(
        conn,
        "platform.admin.grant",
        "user",
        str(user_id),
        tenant_id,
        {"email": email, "role": role},
    )
    return user_id


async def deactivate(conn: AsyncConnection, *, slug: str, email: str) -> uuid.UUID:
    tenant_id = await _operator(conn, slug)
    user_id = await conn.scalar(
        text(
            "UPDATE platform_admins SET is_active = FALSE WHERE user_id = "
            "(SELECT id FROM users WHERE tenant_id = :t AND email = :e) RETURNING user_id"
        ),
        {"t": tenant_id, "e": email},
    )
    if user_id is None:
        raise CliError("No platform admin with that email")
    await _audit(
        conn, "platform.admin.deactivate", "user", str(user_id), tenant_id, {"email": email}
    )
    return user_id


async def set_kind(conn: AsyncConnection, *, slug: str, kind: str) -> uuid.UUID:
    if kind not in ("customer", "internal"):
        raise CliError("Only customer and internal can be set")
    tenant_id = await conn.scalar(
        text(
            "UPDATE tenants SET account_kind = CAST(:kind AS tenant_account_kind) "
            "WHERE slug = :slug AND account_kind IN ('customer', 'internal') RETURNING id"
        ),
        {"kind": kind, "slug": slug},
    )
    if tenant_id is None:
        raise CliError(
            "No customer or internal workspace with that slug (the operator and sandbox cannot change)"
        )
    await _audit(
        conn, "platform.tenant.kind_change", "tenant", str(tenant_id), tenant_id, {"kind": kind}
    )
    return tenant_id


async def list_admins(conn: AsyncConnection) -> list[dict]:
    rows = await conn.execute(
        text(
            "SELECT u.email::text AS email, pa.role::text AS role, pa.is_active, pa.created_at "
            "FROM platform_admins pa JOIN users u ON u.id = pa.user_id ORDER BY u.email"
        )
    )
    return [dict(row) for row in rows.mappings()]


def _link_firebase(
    user_id: uuid.UUID, tenant_id: uuid.UUID, email: str, full_name: str
) -> str | None:
    settings = get_settings()
    if not settings.firebase_enabled:
        return None
    from app.core.firebase_auth import get_verifier

    verifier = get_verifier()
    uid = verifier.create_or_get_user(email=email, password=None, display_name=full_name)
    verifier.set_user_claims(
        uid, puid=str(user_id), tid=str(tenant_id), role="owner", ind="fashion"
    )
    return uid


async def _run(args: argparse.Namespace, url: str) -> None:
    slug = get_settings().platform_operator_tenant_slug
    engine = create_async_engine(
        url,
        pool_recycle=1800,
        connect_args={
            "server_settings": {
                "statement_timeout": "15000",
                "idle_in_transaction_session_timeout": "300000",
            }
        },
    )
    try:
        async with engine.begin() as conn:
            if args.command == "create-operator-workspace":
                print(await create_operator_workspace(conn, slug=slug))
            elif args.command == "grant":
                password_hash = None
                if args.dev_password:
                    password_hash = hash_password(
                        getpass.getpass("Dev-login password: "), get_settings()
                    )
                user_id = await grant(
                    conn,
                    slug=slug,
                    email=args.email,
                    role=args.role,
                    full_name=args.name,
                    password_hash=password_hash,
                )
                uid = _link_firebase(user_id, await _operator(conn, slug), args.email, args.name)
                if uid:
                    await conn.execute(
                        text("UPDATE users SET firebase_uid = :uid WHERE id = :id"),
                        {"uid": uid, "id": user_id},
                    )
                print(user_id)
            elif args.command == "deactivate":
                print(await deactivate(conn, slug=slug, email=args.email))
            elif args.command in ("mark-internal", "mark-customer"):
                kind = "internal" if args.command == "mark-internal" else "customer"
                print(await set_kind(conn, slug=args.slug, kind=kind))
            else:
                for row in await list_admins(conn):
                    print(
                        f"{row['email']}\t{row['role']}\t{'active' if row['is_active'] else 'inactive'}"
                    )
    finally:
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.scripts.platform_admin")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("create-operator-workspace")
    g = sub.add_parser("grant")
    g.add_argument("--email", required=True)
    g.add_argument("--role", required=True, choices=ROLES)
    g.add_argument("--name", required=True)
    g.add_argument(
        "--dev-password",
        action="store_true",
        help="prompt for a dev-login password (development only)",
    )
    d = sub.add_parser("deactivate")
    d.add_argument("--email", required=True)
    for name in ("mark-internal", "mark-customer"):
        sub.add_parser(name).add_argument("--slug", required=True)
    sub.add_parser("list")
    args = parser.parse_args(argv)
    if args.command == "grant" and args.dev_password:
        app_env = get_settings().app_env
        if app_env != "development":
            # dev-login answers 404 outside development: such a password could
            # never be used, so refuse rather than store a dormant credential.
            print(f"--dev-password is for development only, not {app_env}.", file=sys.stderr)
            return 2
    url = os.environ.get("MIGRATION_DATABASE_URL")
    if not url:
        print(
            "MIGRATION_DATABASE_URL is required (the postgres superuser that runs migrations).",
            file=sys.stderr,
        )
        return 2
    try:
        asyncio.run(_run(args, url))
    except CliError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
