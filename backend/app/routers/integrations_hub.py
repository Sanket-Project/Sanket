"""Integrations Hub — the catalog of every connectable data source, plus the
generic connect/disconnect and file-upload endpoints.

The Shopify-specific endpoints live in ``integrations.py``; this router adds the
provider-agnostic surface that makes the full catalog available:

    GET    /integrations/catalog              → all providers + per-tenant status
    POST   /integrations/{provider}/connect   → connect or request any provider
    DELETE /integrations/{provider}           → disconnect/forget any provider
    POST   /integrations/upload               → CSV/Excel → canonical schema

Credentials are encrypted at rest (secret fields → ``state.credentials_enc``);
non-secret config is kept in ``state.config``. For ``planned`` providers — the
ones whose sync adapter isn't built yet — connecting records the request
(status ``requested``) so the adapter can be enabled later with zero UI change.
"""

from __future__ import annotations

import asyncio
import csv
import hashlib
import io
import json
import secrets
import uuid
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

import structlog
from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from sqlalchemy import select, update

from app.config import get_settings
from app.connectors import ConnectorAvailability, get_spec, grouped_catalog
from app.core.crypto import decrypt_secret, encrypt_secret
from app.core.industry_scope import TenantIndustry, assert_industry
from app.core.rbac import require_admin_db
from app.models.enums import IndustryCode
from app.models.integration import IntegrationConnection
from app.routers.industry_router import TenantId, UserId
from app.schemas.integrations import (
    AuthFieldOut,
    CatalogOut,
    CategoryGroupOut,
    ConnectorOut,
    GenericConnectRequest,
    SyncAccepted,
    UploadResult,
)
from app.services import audit
from app.services.integrations import sql_source
from app.services.integrations.file_import import import_rows, parse_table
from app.services.integrations.import_review import analyze_import, confirm_import
from app.services.integrations.smart_import import MAX_FILES, confirm_plan, plan_files, preview_plan
from app.services.integrations.v2 import upload as v2_upload
from app.services.integrations.woocommerce_client import WooCommerceClient, WooCommerceError
from app.services.integrations.woocommerce_sync import run_woocommerce_sync
from app.services.llm.policy import AIContext

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/integrations", tags=["integrations"])

# Providers with their own dedicated connect flow (handled elsewhere) or no
# connect step at all (files use the upload endpoint).
_DEDICATED = {"shopify"}
_FILE_PROVIDERS = {"csv_upload", "excel_upload"}
# Direct-SQL providers: connect via the generic flow below, but also support
# an on-demand sync (pull each configured feed query) via /sync.
_SQL_PROVIDERS = {"postgres", "mysql"}
_SYNCABLE_PROVIDERS = {"postgres", "mysql", "woocommerce"}
# Max upload size (20 MiB) — guards memory on the in-process parse.
_MAX_UPLOAD_BYTES = 20 * 1024 * 1024


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


async def _load_all(db, tenant_id: uuid.UUID) -> dict[str, IntegrationConnection]:
    async with db.session(str(tenant_id)) as session:
        rows = await session.scalars(
            select(IntegrationConnection).where(IntegrationConnection.tenant_id == tenant_id)
        )
        return {c.provider: c for c in rows.all()}


def _to_connector_out(spec, conn: IntegrationConnection | None) -> ConnectorOut:
    status = conn.status if conn else "disconnected"
    return ConnectorOut(
        key=spec.key,
        name=spec.name,
        category=spec.category.value,
        availability=spec.availability.value,
        summary=spec.summary,
        feeds=list(spec.feeds),
        auth_fields=[
            AuthFieldOut(
                key=f.key,
                label=f.label,
                type=f.type,
                required=f.required,
                placeholder=f.placeholder,
                help=f.help,
                options=list(f.options) if f.options else None,
                secret=f.secret,
            )
            for f in spec.auth_fields
        ],
        docs_url=spec.docs_url,
        icon=spec.icon,
        accent=spec.accent,
        region=spec.region,
        status=status,
        connected=status in ("connected", "syncing"),
        last_sync_at=conn.last_sync_at if conn else None,
        last_sync_status=conn.last_sync_status if conn else None,
        error_message=conn.error_message if conn else None,
        supports_sync=spec.key in _SYNCABLE_PROVIDERS,
    )


@router.get("/catalog", response_model=CatalogOut)
async def catalog(request: Request, tenant_id: TenantId) -> CatalogOut:
    """The full connector catalog, grouped by category, with this tenant's
    connection state merged in."""
    conns = await _load_all(request.app.state.db, tenant_id)
    groups: list[CategoryGroupOut] = []
    total = live = connected = 0
    for grp in grouped_catalog():
        out_conns = [_to_connector_out(spec, conns.get(spec.key)) for spec in grp.connectors]
        groups.append(
            CategoryGroupOut(category=grp.category.value, label=grp.label, connectors=out_conns)
        )
        for c in out_conns:
            total += 1
            if c.availability == "live":
                live += 1
            if c.connected:
                connected += 1
    return CatalogOut(groups=groups, total=total, live=live, connected=connected)


@router.post("/{provider}/connect", response_model=ConnectorOut, dependencies=[require_admin_db])
async def connect_provider(
    provider: str,
    body: GenericConnectRequest,
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    industry: TenantIndustry,
) -> ConnectorOut:
    """Connect (or, for not-yet-live providers, request) any catalog provider.

    Secret credential fields are encrypted at rest; non-secret fields are stored
    as plain config. Shopify and file providers are rejected here — they have
    dedicated flows.

    The connection always lands in the workspace's own industry. A client that
    supplies a different ``target_industry`` is refused (403) rather than
    quietly redirected.
    """
    target_industry = assert_industry(body.target_industry, industry)
    spec = get_spec(provider)
    if spec is None:
        raise HTTPException(status_code=404, detail=f"Unknown provider: {provider}")
    if provider in _DEDICATED:
        raise HTTPException(
            status_code=400, detail="Use POST /integrations/shopify/connect for Shopify"
        )
    if provider in _FILE_PROVIDERS:
        raise HTTPException(
            status_code=400, detail="File sources connect via POST /integrations/upload"
        )

    # Validate required credential fields are present.
    missing = [f.key for f in spec.auth_fields if f.required and not body.credentials.get(f.key)]
    if missing:
        raise HTTPException(
            status_code=400, detail=f"Missing required field(s): {', '.join(missing)}"
        )

    # Direct-SQL providers: need at least one feed query, and the DSN must
    # actually connect — validated live, the same way Shopify checks its token
    # before persisting anything.
    if provider in _SQL_PROVIDERS:
        if not any(body.credentials.get(k) for k in sql_source.FEED_QUERY_KEYS.values()):
            raise HTTPException(
                status_code=400,
                detail="Provide at least one of: " + ", ".join(sql_source.FEED_QUERY_KEYS.values()),
            )
        try:
            await sql_source.validate_connection(provider, body.credentials.get("dsn", ""))
        except sql_source.SqlSourceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    elif provider == "woocommerce":
        base_url = body.credentials.get("base_url")
        consumer_key = body.credentials.get("consumer_key")
        consumer_secret = body.credentials.get("consumer_secret")
        if not base_url or not consumer_key or not consumer_secret:
            raise HTTPException(status_code=400, detail="Missing WooCommerce credentials")
        try:
            async with WooCommerceClient(base_url, consumer_key, consumer_secret) as client:
                await client.validate_credentials()
        except WooCommerceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Could not connect: {exc}") from exc

    # Split secret vs config; encrypt secrets.
    secret_keys = {f.key for f in spec.auth_fields if f.secret}
    creds_enc: dict[str, str] = {}
    config: dict[str, str] = {}
    for k, v in body.credentials.items():
        if not v:
            continue
        if k in secret_keys:
            creds_enc[k] = encrypt_secret(v)
        else:
            config[k] = v

    # Push providers (rest_api / webhooks) are immediately usable and get a push
    # token minted; we store only its SHA-256 (used to resolve the tenant on
    # ingest) and return the raw token to the caller ONCE. Planned providers
    # record a connection request for an adapter to be enabled later.
    push_token_plain: str | None = None
    config_extra: dict[str, str] = {}
    if provider in ("rest_api", "webhooks"):
        status = "connected"
        push_token_plain = secrets.token_urlsafe(32)
        config_extra["push_token_sha256"] = _hash_token(push_token_plain)
    elif spec.availability == ConnectorAvailability.live:
        status = "connected"
    else:
        status = "requested"

    state = {"credentials_enc": creds_enc, "config": {**config, **config_extra}}
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        existing = await session.scalar(
            select(IntegrationConnection).where(
                IntegrationConnection.tenant_id == tenant_id,
                IntegrationConnection.provider == provider,
            )
        )
        if existing is None:
            session.add(
                IntegrationConnection(
                    tenant_id=tenant_id,
                    provider=provider,
                    status=status,
                    shop_domain=body.credentials.get("base_url")
                    if provider == "woocommerce"
                    else None,
                    target_industry=target_industry,
                    state=state,
                    last_sync_stats={},
                    error_message=None,
                )
            )
        else:
            existing.status = status
            existing.target_industry = target_industry
            if provider == "woocommerce":
                existing.shop_domain = body.credentials.get("base_url")
            existing.state = {**(existing.state or {}), **state}
            existing.error_message = None
        await audit.record(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            action="integration.connect",
            entity_type="integration_connection",
            entity_id=provider,
            new_value={"status": status},
        )

    conns = await _load_all(db, tenant_id)
    out = _to_connector_out(spec, conns.get(provider))
    out.push_token = push_token_plain  # one-time reveal; not stored in plaintext
    return out


@router.delete("/{provider}", response_model=ConnectorOut, dependencies=[require_admin_db])
async def disconnect_provider(
    provider: str, request: Request, tenant_id: TenantId, user_id: UserId
) -> ConnectorOut:
    spec = get_spec(provider)
    if spec is None:
        raise HTTPException(status_code=404, detail=f"Unknown provider: {provider}")
    if provider in _DEDICATED:
        raise HTTPException(status_code=400, detail="Use DELETE /integrations/shopify for Shopify")

    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        existing = await session.scalar(
            select(IntegrationConnection).where(
                IntegrationConnection.tenant_id == tenant_id,
                IntegrationConnection.provider == provider,
            )
        )
        if existing is not None:
            existing.status = "disconnected"
            existing.access_token_encrypted = None
            existing.state = {}
            existing.error_message = None
        await audit.record(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            action="integration.disconnect",
            entity_type="integration_connection",
            entity_id=provider,
        )
    conns = await _load_all(db, tenant_id)
    return _to_connector_out(spec, conns.get(provider))


@router.post(
    "/{provider}/sync",
    status_code=202,
    response_model=SyncAccepted,
    dependencies=[require_admin_db],
)
async def sync_provider(
    provider: str, request: Request, tenant_id: TenantId, user_id: UserId
) -> SyncAccepted:
    """Trigger an on-demand pull for a direct-SQL provider (postgres / mysql).

    Same status machine as the Shopify backfill: ``connected`` → ``syncing`` →
    ``connected`` (success) or ``error``, run as an in-process background task
    since this is IO-bound, not CPU heavy.
    """
    spec = get_spec(provider)
    if spec is None:
        raise HTTPException(status_code=404, detail=f"Unknown provider: {provider}")
    if provider not in _SYNCABLE_PROVIDERS:
        raise HTTPException(status_code=400, detail=f"{spec.name} does not support on-demand sync")

    db = request.app.state.db
    conns = await _load_all(db, tenant_id)
    conn = conns.get(provider)
    if conn is None or conn.status == "disconnected":
        raise HTTPException(status_code=400, detail=f"{spec.name} is not connected")
    if conn.status == "syncing":
        raise HTTPException(status_code=409, detail="A sync is already running")

    async with db.session(str(tenant_id)) as session:
        await session.execute(
            update(IntegrationConnection)
            .where(
                IntegrationConnection.tenant_id == tenant_id,
                IntegrationConnection.provider == provider,
            )
            .values(status="syncing", error_message=None)
        )
        await audit.record(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            action="integration.sync",
            entity_type="integration_connection",
            entity_id=provider,
        )

    if provider == "woocommerce":
        asyncio.create_task(_run_woocommerce_sync_task(db, tenant_id))
    else:
        asyncio.create_task(_run_sql_sync_task(db, tenant_id, provider))
    return SyncAccepted(status="syncing", detail="Sync started")


async def _run_woocommerce_sync_task(db, tenant_id: uuid.UUID) -> None:
    """Background sync for a WooCommerce connection."""
    conns = await _load_all(db, tenant_id)
    conn = conns.get("woocommerce")
    if conn is None:
        return
    try:
        stats = await run_woocommerce_sync(db=db, tenant_id=tenant_id, connection=conn)
        async with db.session(str(tenant_id)) as session:
            await session.execute(
                update(IntegrationConnection)
                .where(
                    IntegrationConnection.tenant_id == tenant_id,
                    IntegrationConnection.provider == "woocommerce",
                )
                .values(
                    status="connected",
                    last_sync_at=datetime.now(tz=UTC),
                    last_sync_status="success",
                    last_sync_stats=stats,
                    error_message=None,
                )
            )
        log.info("woocommerce.sync.task.ok", tenant=str(tenant_id))
    except Exception as exc:  # noqa: BLE001 - record any failure
        log.error("woocommerce.sync.task.failed", tenant=str(tenant_id), error=str(exc))
        async with db.session(str(tenant_id)) as session:
            await session.execute(
                update(IntegrationConnection)
                .where(
                    IntegrationConnection.tenant_id == tenant_id,
                    IntegrationConnection.provider == "woocommerce",
                )
                .values(status="error", last_sync_status="error", error_message=str(exc)[:500])
            )


async def _run_sql_sync_task(db, tenant_id: uuid.UUID, provider: str) -> None:
    """Background pull for a direct-SQL connection. Reloads the connection,
    runs the sync, records the result — mirrors Shopify's `_run_sync_task`."""
    conns = await _load_all(db, tenant_id)
    conn = conns.get(provider)
    if conn is None:
        return
    try:
        creds_enc = (conn.state or {}).get("credentials_enc", {})
        config = (conn.state or {}).get("config", {})
        dsn_enc = creds_enc.get("dsn")
        if not dsn_enc:
            raise sql_source.SqlSourceError("No connection string stored for this connection")
        dsn = decrypt_secret(dsn_enc)
        queries = {key: config.get(key) for key in sql_source.FEED_QUERY_KEYS.values()}
        industry = (
            conn.target_industry
            if isinstance(conn.target_industry, IndustryCode)
            else IndustryCode(conn.target_industry)
        )
        stats = await sql_source.run_sql_sync(
            db=db,
            tenant_id=tenant_id,
            provider=provider,
            industry=industry,
            dsn=dsn,
            queries=queries,
        )
        async with db.session(str(tenant_id)) as session:
            await session.execute(
                update(IntegrationConnection)
                .where(
                    IntegrationConnection.tenant_id == tenant_id,
                    IntegrationConnection.provider == provider,
                )
                .values(
                    status="connected",
                    last_sync_at=datetime.now(tz=UTC),
                    last_sync_status="success",
                    last_sync_stats=stats,
                    error_message=None,
                )
            )
        log.info("sql_source.sync.task.ok", provider=provider, tenant=str(tenant_id))
    except Exception as exc:  # noqa: BLE001 - record any failure to the row
        log.error(
            "sql_source.sync.task.failed", provider=provider, tenant=str(tenant_id), error=str(exc)
        )
        async with db.session(str(tenant_id)) as session:
            await session.execute(
                update(IntegrationConnection)
                .where(
                    IntegrationConnection.tenant_id == tenant_id,
                    IntegrationConnection.provider == provider,
                )
                .values(status="error", last_sync_status="error", error_message=str(exc)[:500])
            )


@router.post("/upload/analyze")
async def analyze_file(
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    tenant_industry: TenantIndustry,
    file: Annotated[UploadFile, File()],
    kind: Annotated[str, Form()],
    header_overrides: Annotated[str | None, Form()] = None,
    suggest_table: Annotated[str | None, Form(max_length=64)] = None,
) -> dict[str, Any]:
    """Parse an uploaded file and return headers, suggested column mapping, and sample rows."""
    if kind not in ("sales", "inventory", "products"):
        raise HTTPException(status_code=400, detail="kind must be sales, inventory, or products")

    content = await file.read(_MAX_UPLOAD_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(content) > _MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds the 20 MB limit")

    try:
        overrides = json.loads(header_overrides) if header_overrides else None
        if overrides is not None and not isinstance(overrides, dict):
            raise ValueError("Header selection must be an object")
        return await analyze_import(
            request.app.state.db,
            getattr(request.app.state, "ai", None),
            AIContext(tenant_id, user_id, tenant_industry),
            get_settings().jwt_secret,
            file.filename or "",
            content,
            kind,
            header_overrides=overrides,
            suggest_table=suggest_table,
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


async def _read_upload(file: UploadFile) -> bytes:
    content = await file.read(_MAX_UPLOAD_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail=f"{file.filename or 'Uploaded file'} is empty")
    if len(content) > _MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413, detail=f"{file.filename or 'File'} exceeds the 20 MB limit"
        )
    return content


def _decision_json(raw: str) -> Any:
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="decision must be JSON") from exc


@router.post("/import/plan")
async def plan_import(
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    tenant_industry: TenantIndustry,
    files: Annotated[list[UploadFile], File()],
) -> dict[str, Any]:
    """Smart import, step 1: propose an editable plan for each of up to 10 files. Writes nothing."""
    if not 1 <= len(files) <= MAX_FILES:
        raise HTTPException(
            status_code=400, detail=f"Upload between 1 and {MAX_FILES} files at once"
        )
    contents = [(f.filename or f"file-{i + 1}", await _read_upload(f)) for i, f in enumerate(files)]
    try:
        return await plan_files(
            request.app.state.db,
            getattr(request.app.state, "ai", None),
            AIContext(tenant_id, user_id, tenant_industry),
            get_settings().jwt_secret,
            contents,
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/import/plan/preview")
async def preview_import_plan(
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    tenant_industry: TenantIndustry,
    file: Annotated[UploadFile, File()],
    plan_token: Annotated[str, Form(max_length=16000)],
    decision: Annotated[str, Form(max_length=64000)],
) -> dict[str, Any]:
    """Smart import: re-run one file's plan with the user's edits. Writes nothing."""
    content = await _read_upload(file)
    try:
        return await preview_plan(
            request.app.state.db,
            AIContext(tenant_id, user_id, tenant_industry),
            get_settings().jwt_secret,
            file.filename or "",
            content,
            plan_token,
            _decision_json(decision),
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/import/plan/confirm")
async def confirm_import_plan(
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    tenant_industry: TenantIndustry,
    file: Annotated[UploadFile, File()],
    plan_token: Annotated[str, Form(max_length=16000)],
    decision: Annotated[str, Form(max_length=64000)],
) -> dict[str, Any]:
    """Smart import, step 2: import one file as confirmed, in a single transaction."""
    content = await _read_upload(file)
    try:
        return await confirm_plan(
            request.app.state.db,
            AIContext(tenant_id, user_id, tenant_industry),
            get_settings().jwt_secret,
            file.filename or "",
            content,
            plan_token,
            _decision_json(decision),
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/upload", response_model=UploadResult)
async def upload_file(
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    file: Annotated[UploadFile, File()],
    kind: Annotated[str, Form()],
    tenant_industry: TenantIndustry,
    target_industry: Annotated[str | None, Form()] = None,
    column_mapping: Annotated[str | None, Form()] = None,
    identity: Annotated[Literal["transaction", "period"], Form()] = "transaction",
    currency: Annotated[str | None, Form(pattern=r"^[A-Z]{3}$")] = None,
    analysis_token: Annotated[str | None, Form(max_length=16000)] = None,
    table_selections: Annotated[str | None, Form(max_length=64000)] = None,
    remember_mapping: Annotated[bool, Form()] = False,
) -> UploadResult:
    """Upload a CSV/Excel file of sales, inventory, or products and ingest it
    into the canonical schema.

    Sales uploads are replay-safe: rows already imported are skipped, and
    ``identity`` says how a row is recognised — ``transaction`` lines (order
    and line id, else content plus occurrence in the file) or ``period``
    totals (one row per SKU, location, channel and day, so a corrected export
    replaces the earlier value).

    Rows always land in the workspace's own industry. ``target_industry`` is
    deprecated and optional: omitted is the normal path, the workspace's own is
    accepted, and anything else is refused (403) rather than silently written
    somewhere the caller did not intend.
    """
    if kind not in ("sales", "inventory", "products"):
        raise HTTPException(status_code=400, detail="kind must be sales, inventory, or products")
    industry = assert_industry(target_industry, tenant_industry)

    content = await file.read(_MAX_UPLOAD_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(content) > _MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds the 20 MB limit")

    # V2-marked files must never fall through to a permissive V1 mapping.
    try:
        v2_headers, v2_rows = v2_upload.parse_v2_csv(content)
        if v2_upload.detect_v2_schema(v2_headers, v2_rows[0] if v2_rows else None):
            raise HTTPException(
                status_code=400,
                detail="V2 files use /integrations/v2/preview and /integrations/v2/confirm",
            )
    except ValueError:
        try:
            raw_headers = next(csv.reader(io.StringIO(content.decode("utf-8-sig"))))
        except (UnicodeDecodeError, StopIteration, csv.Error):
            raw_headers = []
        if (
            v2_upload.detect_v2_schema([str(header).strip() for header in raw_headers])
            in v2_upload.SUPPORTED_SCHEMAS
        ):
            raise HTTPException(
                status_code=400,
                detail="Malformed V2 file; use the V2 preview endpoint to review actionable errors",
            )

    if analysis_token or table_selections:
        try:
            if not analysis_token or not table_selections:
                raise ValueError(
                    "Analyze the file and confirm the selected mapping before importing"
                )
            selections = json.loads(table_selections)
            stats = await confirm_import(
                request.app.state.db,
                AIContext(tenant_id, user_id, tenant_industry),
                get_settings().jwt_secret,
                file.filename or "",
                content,
                kind,
                analysis_token,
                selections,
                remember=remember_mapping,
                identity=identity,
                currency=currency,
            )
            provider = (
                "excel_upload"
                if (file.filename or "").lower().endswith((".xlsx", ".xlsm"))
                else "csv_upload"
            )
            return UploadResult(provider=provider, kind=kind, **stats)
        except (ValueError, TypeError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        headers, records = parse_table(file.filename or "", content)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not records:
        raise HTTPException(status_code=400, detail="No data rows found in the file")

    parsed_mapping = None
    if column_mapping:
        try:
            parsed_mapping = json.loads(column_mapping)
            if not isinstance(parsed_mapping, dict):
                raise ValueError("column_mapping must be a JSON object")
        except Exception as exc:
            raise HTTPException(
                status_code=400, detail=f"Invalid column_mapping JSON: {exc}"
            ) from exc

    db = request.app.state.db
    try:
        stats = await import_rows(
            db=db,
            tenant_id=tenant_id,
            industry=industry,
            kind=kind,
            headers=headers,
            records=records,
            column_mapping=parsed_mapping,
            identity=identity,
            currency=currency,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    provider = (
        "excel_upload"
        if (file.filename or "").lower().endswith((".xlsx", ".xlsm"))
        else "csv_upload"
    )

    # Record the upload as a connection so the Hub shows it as "connected" with
    # last-sync stats, and write an audit entry.
    async with db.session(str(tenant_id)) as session:
        existing = await session.scalar(
            select(IntegrationConnection).where(
                IntegrationConnection.tenant_id == tenant_id,
                IntegrationConnection.provider == provider,
            )
        )
        sync_stats = {k: v for k, v in stats.items() if isinstance(v, int)}
        if existing is None:
            session.add(
                IntegrationConnection(
                    tenant_id=tenant_id,
                    provider=provider,
                    status="connected",
                    target_industry=industry,
                    last_sync_at=datetime.now(tz=UTC),
                    last_sync_status="success",
                    last_sync_stats=sync_stats,
                    state={},
                )
            )
        else:
            existing.status = "connected"
            existing.target_industry = industry
            existing.last_sync_at = datetime.now(tz=UTC)
            existing.last_sync_status = "success"
            existing.last_sync_stats = sync_stats
        await audit.record(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            action="integration.upload",
            entity_type="integration_connection",
            entity_id=provider,
            new_value={"kind": kind, "rows": stats["rows_imported"]},
        )

    return UploadResult(provider=provider, kind=kind, **stats)


# ── Generic push ingest (rest_api / webhooks) ────────────────────────────────
def _extract_events(payload: object) -> list[dict]:
    """Accept a single event, {"events": [...]}, or a top-level list."""
    if isinstance(payload, list):
        return [e for e in payload if isinstance(e, dict)]
    if isinstance(payload, dict):
        if isinstance(payload.get("events"), list):
            return [e for e in payload["events"] if isinstance(e, dict)]
        return [payload]
    return []


@router.post("/ingest")
async def ingest_push(request: Request) -> dict:
    """Token-authenticated canonical sale-event ingest for the rest_api /
    webhooks connectors.

    Auth: send the push token from the connect step as ``X-Sanket-Token: <token>``
    or ``Authorization: Bearer <token>``. The token's SHA-256 resolves the
    tenant + connection, so this endpoint is public (no session cookie/JWT).

    Body (single object, ``{"events": [...]}``, or a JSON array) of canonical
    events::

        {"sku": "SKU001", "quantity": 2, "revenue": 2500,
         "timestamp": "2026-06-15T14:20:00Z", "channel": "pos"}
    """
    from app.realtime.events import EVENT_SALE_CREATED, RealtimeEvent
    from app.services.integrations import file_import as fi

    token = request.headers.get("X-Sanket-Token") or ""
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.lower().startswith("bearer "):
            token = auth[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Missing push token")

    token_hash = _hash_token(token)
    db = request.app.state.db
    resolved_tenant = await db.lookup_tenant("push", token_hash)
    async with db.session(str(resolved_tenant) if resolved_tenant else None) as session:
        conn = await session.scalar(
            select(IntegrationConnection).where(
                IntegrationConnection.provider.in_(("rest_api", "webhooks")),
                IntegrationConnection.status == "connected",
                IntegrationConnection.state["config"]["push_token_sha256"].astext == token_hash,
            )
        )
    if conn is None:
        raise HTTPException(status_code=401, detail="Invalid push token")

    try:
        payload = await request.json()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail="Invalid JSON body") from exc
    events = _extract_events(payload)
    if not events:
        raise HTTPException(status_code=400, detail="No events in payload")

    tenant_id = conn.tenant_id
    industry = (
        conn.target_industry.value
        if hasattr(conn.target_industry, "value")
        else str(conn.target_industry)
    )
    industry_enum = IndustryCode(industry)
    accepted = 0
    skipped = 0
    units = 0
    revenue = 0.0

    unchanged = 0
    async with db.session(str(tenant_id)) as session:
        import_product_id = await fi._ensure_import_product(session, tenant_id, industry_enum)
        sku_map = await fi._load_sku_map(session, tenant_id)
        rows: list[dict[str, Any]] = []
        for ev in events:
            sku = str(ev.get("sku") or ev.get("sku_code") or "").strip()
            if not sku:
                skipped += 1
                continue
            try:
                qty = fi._to_int(ev.get("quantity") or ev.get("units") or ev.get("qty"))
            except ValueError as exc:
                raise HTTPException(
                    status_code=400, detail="Event quantity must be a positive whole number"
                ) from exc
            if qty is None or qty <= 0:
                raise HTTPException(
                    status_code=400, detail="Event quantity must be a positive whole number"
                )
            # An event without its own timestamp (or order id) cannot be
            # recognised if redelivered — senders should include both.
            when = fi._to_datetime(ev.get("timestamp") or ev.get("date"))
            if when is None:
                raise HTTPException(
                    status_code=400, detail="Each sales event requires an unambiguous timestamp"
                )
            if not (fi._MIN_SALE_DATE <= when.date() <= fi._max_sale_date()):
                skipped += 1
                continue
            rev = fi._to_decimal(ev.get("revenue") or ev.get("amount"))
            order_id = str(ev.get("order_id")).strip() if ev.get("order_id") else None
            try:
                sku_id = await fi._get_or_create_sku(
                    session,
                    tenant_id,
                    industry_enum,
                    sku,
                    sku_map,
                    import_product_id,
                )
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            rows.append(
                {
                    "_sku_code": sku,
                    "_order_id": order_id or None,
                    "_line_id": str(ev["line_id"]) if ev.get("line_id") else None,
                    "sku_id": sku_id,
                    "sale_time": when,
                    "channel": str(ev.get("channel") or conn.provider),
                    "region": (str(ev.get("region")) if ev.get("region") else None),
                    "location": (str(ev.get("location")) if ev.get("location") else None),
                    "units_sold": qty,
                    "gross_revenue": rev,
                    "net_revenue": rev,
                }
            )
        if rows:
            outcome = await fi.upsert_sales_rows(
                session,
                tenant_id=tenant_id,
                industry=industry_enum,
                rows=rows,
                identity="transaction",
                source=conn.provider,
                upload_id=f"push-{uuid.uuid4().hex}",
            )
            accepted = outcome["rows_inserted"] + outcome["rows_updated"]
            unchanged = outcome["rows_unchanged"]
            units = outcome["units_inserted"]
            revenue = outcome["revenue_inserted"]

    # Best-effort live event so dashboards update in real time.
    realtime = getattr(request.app.state, "realtime", None)
    if realtime is not None and units > 0:
        try:
            await realtime.publish(
                RealtimeEvent(
                    type=EVENT_SALE_CREATED,
                    tenant_id=tenant_id,
                    industry=industry,
                    data={"orders": accepted, "units": units, "revenue": round(revenue, 2)},
                )
            )
        except Exception as exc:  # noqa: BLE001 - realtime is best-effort
            log.warning("ingest.realtime.publish_failed", error=str(exc))

    log.info(
        "integrations.ingest",
        provider=conn.provider,
        tenant=str(tenant_id),
        accepted=accepted,
        unchanged=unchanged,
        skipped=skipped,
    )
    return {"ok": True, "accepted": accepted, "unchanged": unchanged, "skipped": skipped}


@router.post("/v2/preview")
async def preview_v2_file(
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    tenant_industry: TenantIndustry,
    file: Annotated[UploadFile, File()],
) -> dict[str, Any]:
    content = await _read_upload(file)
    try:
        result = v2_upload.preview(content, tenant_id, user_id, get_settings().jwt_secret)
        return await v2_upload.validate_tenant_references(
            request.app.state.db, tenant_id, result, content
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/v2/confirm")
async def confirm_v2_file(
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    tenant_industry: TenantIndustry,
    file: Annotated[UploadFile, File()],
    preview_token: Annotated[str, Form(max_length=16000)],
) -> dict[str, Any]:
    content = await _read_upload(file)
    try:
        return await v2_upload.confirm(
            request.app.state.db,
            content,
            preview_token,
            tenant_id,
            user_id,
            tenant_industry,
            get_settings().jwt_secret,
            validate_references=True,
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
