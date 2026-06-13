"""Export router — download forecast and signal data as XLSX or CSV."""

from __future__ import annotations

import csv
import io
from typing import Any

import structlog
from fastapi import APIRouter, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import select

from app.models.enums import IndustryCode
from app.routers.industry_router import ActiveIndustry, TenantId

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/export", tags=["export"])


@router.get("/forecast.xlsx")
async def export_forecast_xlsx(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
) -> Response:
    """Download the latest forecast results as an Excel workbook."""
    try:
        import openpyxl
        from openpyxl.styles import Alignment, Font, PatternFill
    except ImportError:
        from fastapi.responses import JSONResponse

        return JSONResponse({"error": "openpyxl not installed"}, status_code=501)

    from app.models.forecast import ForecastResult, ForecastRun
    from app.models.product import Sku

    db = request.app.state.db
    industry = IndustryCode(ctx.code)

    async with db.session(str(tenant_id)) as session:
        run = await session.scalar(
            select(ForecastRun)
            .where(
                ForecastRun.tenant_id == tenant_id,
                ForecastRun.industry == industry,
                ForecastRun.status == "completed",
            )
            .order_by(ForecastRun.completed_at.desc())
            .limit(1)
        )

        rows: list[Any] = []
        if run:
            result = await session.execute(
                select(ForecastResult, Sku.sku_code)
                .join(Sku, ForecastResult.sku_id == Sku.id, isouter=True)
                .where(
                    ForecastResult.run_id == run.id,
                    ForecastResult.tenant_id == tenant_id,
                )
                .order_by(ForecastResult.sku_id, ForecastResult.forecast_date)
                .limit(10000)
            )
            rows = result.fetchall()

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Forecast"

    header_fill = PatternFill("solid", fgColor="7C3AED")
    header_font = Font(color="FFFFFF", bold=True)
    headers = ["SKU ID", "SKU Code", "Forecast Date", "P10", "P50 (Median)", "P90", "Model"]
    for col, h in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=h)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center")

    for row_i, (fc, sku_code) in enumerate(rows, 2):
        ws.cell(row=row_i, column=1, value=str(fc.sku_id))
        ws.cell(row=row_i, column=2, value=sku_code or "")
        ws.cell(row=row_i, column=3, value=str(fc.forecast_date))
        ws.cell(row=row_i, column=4, value=float(fc.p10))
        ws.cell(row=row_i, column=5, value=float(fc.p50))
        ws.cell(row=row_i, column=6, value=float(fc.p90))
        ws.cell(row=row_i, column=7, value=fc.model_name)

    # Auto-width
    for col in ws.columns:
        max_len = max((len(str(cell.value or "")) for cell in col), default=10)
        ws.column_dimensions[col[0].column_letter].width = min(max_len + 4, 40)

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    filename = f"prisma_forecast_{ctx.code}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/signals.csv")
async def export_signals_csv(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    days: int = 30,
) -> StreamingResponse:
    """Download recent trend signals as CSV."""
    from datetime import UTC, datetime, timedelta

    from app.models.trend import TrendSignal

    db = request.app.state.db
    industry = IndustryCode(ctx.code)
    cutoff = datetime.now(UTC) - timedelta(days=days)

    async with db.session(str(tenant_id)) as session:
        result = await session.execute(
            select(TrendSignal)
            .where(
                TrendSignal.industry == industry,
                TrendSignal.captured_at >= cutoff,
            )
            .order_by(TrendSignal.captured_at.desc())
            .limit(5000)
        )
        signals = result.scalars().all()

    buf = io.StringIO()
    writer = csv.DictWriter(
        buf,
        fieldnames=[
            "id",
            "source",
            "kind",
            "series_key",
            "industry",
            "normalized_score",
            "confidence",
            "raw_value",
            "category_tags",
            "region",
            "captured_at",
        ],
    )
    writer.writeheader()
    for s in signals:
        writer.writerow(
            {
                "id": str(s.id),
                "source": s.source.value if hasattr(s.source, "value") else s.source,
                "kind": s.kind.value if hasattr(s.kind, "value") else s.kind,
                "series_key": s.series_key,
                "industry": s.industry.value if hasattr(s.industry, "value") else s.industry,
                "normalized_score": float(s.normalized_score),
                "confidence": float(s.confidence),
                "raw_value": float(s.raw_value) if s.raw_value is not None else "",
                "category_tags": "|".join(s.category_tags or []),
                "region": s.region or "",
                "captured_at": str(s.captured_at),
            }
        )
    buf.seek(0)

    filename = f"prisma_signals_{ctx.code}_{days}d.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
