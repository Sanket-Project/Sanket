"""ROI dashboard and read-only working capital audit endpoints."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from typing import Any

import httpx
import structlog
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from python_multipart.exceptions import MultipartParseError
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.config import get_settings
from app.routers.industry_router import ActiveIndustry, TenantId, UserId
from app.services import roi
from app.services import working_capital_audit as audit
from app.services.audit_monitoring import AuditRun

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/roi", tags=["roi"])


@router.get("/summary")
async def roi_summary(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    window_days: int = Query(default=roi.DEFAULT_WINDOW_DAYS, ge=7, le=730),
) -> dict[str, Any]:
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        return await roi.summary(
            session, tenant_id=tenant_id, industry=ctx.code, window_days=window_days
        )


class _OversizeUpload(MultiPartException):
    pass


async def _bounded_stream(request: Request) -> AsyncGenerator[bytes, None]:
    received = 0
    max_body_bytes = audit.MAX_UPLOAD_BYTES + 16 * 1024  # bounded envelope for multipart headers
    async for chunk in request.stream():
        received += len(chunk)
        if received > max_body_bytes:
            raise _OversizeUpload("Upload a CSV no larger than 2 MiB")
        yield chunk


async def _read_csv(request: Request) -> bytes:
    media_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    if media_type != "multipart/form-data":
        raise HTTPException(status_code=422, detail="Attach one CSV file as multipart field file")
    try:
        form = await MultiPartParser(
            request.headers, _bounded_stream(request), max_files=1, max_fields=0
        ).parse()
    except _OversizeUpload as exc:
        raise HTTPException(status_code=413, detail=exc.message) from exc
    except (MultiPartException, MultipartParseError) as exc:
        raise HTTPException(
            status_code=422, detail="Attach one valid CSV file as multipart field file"
        ) from exc
    try:
        attachment = form.get("file")
        if not isinstance(attachment, UploadFile) or not (
            attachment.filename or ""
        ).lower().endswith(".csv"):
            raise HTTPException(
                status_code=422, detail="Attach one CSV file as multipart field file"
            )
        content = await attachment.read(audit.MAX_UPLOAD_BYTES + 1)
    finally:
        await form.close()
    if len(content) > audit.MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Upload a CSV no larger than 2 MiB")
    return content


@router.post(
    "/working-capital-audit",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "multipart/form-data": {
                    "schema": {
                        "type": "object",
                        "properties": {"file": {"type": "string", "format": "binary"}},
                        "required": ["file"],
                    }
                }
            },
        },
    },
)
async def working_capital_audit(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
) -> dict[str, Any]:
    """Forecast an authenticated workspace's upload and replay both order policies in memory."""
    run = AuditRun(tenant_id, ctx.code, user_id)
    db = request.app.state.db
    try:
        await run.start(db)
    except Exception as exc:
        log.warning("roi.audit_metadata.unavailable", error_type=type(exc).__name__)
        raise HTTPException(503, "The audit service could not start. Try again shortly.") from exc
    try:
        result = await _run_audit(request, run)
        run.complete(result)
        return result
    except HTTPException as exc:
        run.error_code = {
            413: "upload_too_large",
            422: "invalid_upload",
            429: "forecast_busy",
            503: "forecast_unavailable",
            504: "forecast_timeout",
        }.get(exc.status_code, "audit_unavailable")
        raise
    except Exception as exc:
        run.error_code = "audit_unavailable"
        log.warning("roi.audit_unavailable", error_type=type(exc).__name__)
        raise HTTPException(503, "The audit could not complete. Try again shortly.") from exc
    finally:
        await run.finish(db)


async def _run_audit(request: Request, run: AuditRun) -> dict[str, Any]:
    file_content = await _read_csv(request)
    run.upload_bytes = len(file_content)
    try:
        inputs = await run_in_threadpool(audit.parse_csv, file_content)
    except audit.AuditInputError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    run.sku_count = len(inputs.skus)
    run.row_count = sum(len(sku.rows) for sku in inputs.skus)

    settings = get_settings()
    try:
        response = await request.app.state.http.post(
            f"{settings.ml_api_url.rstrip('/')}/forecast/audit",
            json=audit.forecast_payload(inputs, str(run.tenant)),
            headers={"Authorization": f"Bearer {settings.ml_service_token_effective}"},
            timeout=settings.ml_api_timeout_s,
        )
        response.raise_for_status()
        predictions = response.json()
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=504, detail="The audit forecast timed out. Try a CSV with fewer SKUs."
        ) from exc
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 429:
            raise HTTPException(
                status_code=429, detail="The forecast service is busy. Try again shortly."
            ) from exc
        log.warning("roi.audit_forecast.unavailable", status=exc.response.status_code)
        raise HTTPException(
            status_code=503, detail="Audit forecasts are currently unavailable"
        ) from exc
    except (httpx.RequestError, ValueError) as exc:
        log.warning("roi.audit_forecast.unavailable", error_type=type(exc).__name__)
        raise HTTPException(
            status_code=503, detail="Audit forecasts are currently unavailable"
        ) from exc

    try:
        return await run_in_threadpool(audit.run_audit, inputs, predictions)
    except audit.AuditForecastError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
