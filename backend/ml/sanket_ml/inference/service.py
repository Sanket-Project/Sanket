from __future__ import annotations

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path

import joblib
import pandas as pd
import structlog
from sqlalchemy import create_engine, text

from sanket_ml.config import MLSettings, get_ml_settings
from sanket_ml.data.calendar import current_week_start
from sanket_ml.data.loader import HistoricalSalesLoader
from sanket_ml.inference.guard import tenant_inference_slot
from sanket_ml.models.artifacts import verified_artifact_bytes, verify_manifest
from sanket_ml.models.base import BaseForecaster, ForecastQuantiles
from sanket_ml.models.ensemble import StackedEnsemble

log = structlog.get_logger(__name__)


@dataclass(frozen=True, slots=True)
class InferenceResult:
    tenant_id: uuid.UUID
    industry: str
    run_id: uuid.UUID
    forecast: ForecastQuantiles


class InferenceService:
    """Loads a trained ensemble + per-model artifacts for a tenant/industry
    and writes forecasts to the forecast_results table."""

    def __init__(self, settings: MLSettings | None = None) -> None:
        self.settings = settings or get_ml_settings()
        self.loader = HistoricalSalesLoader(self.settings)
        self._engine = create_engine(self.settings.database_url, pool_pre_ping=True)

    def tenant_slot(self, tenant_id: uuid.UUID):
        return tenant_inference_slot(self._engine, tenant_id)

    def active_release_version(self, tenant_id: uuid.UUID, industry: str) -> str | None:
        with self._engine.begin() as conn:
            scope = {"tenant_id": str(tenant_id), "industry": industry}
            conn.execute(text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"), scope)
            return conn.execute(text("""
                SELECT active_version FROM model_release_state
                WHERE tenant_id = :tenant_id AND industry = CAST(:industry AS industry_code)
            """), scope).scalar_one_or_none()

    def assert_tenant_isolation(self) -> None:
        """The ML service must fail closed on privileged or legacy RLS roles too."""
        try:
            with self._engine.begin() as conn:
                conn.execute(text("SELECT set_config('app.bypass_rls','true',true)"))
                unsafe = conn.execute(text("""
                    SELECT r.rolsuper OR r.rolbypassrls OR public.bypass_rls()
                        OR pg_has_role(current_user,'sanket_identity_lookup','MEMBER')
                        OR pg_has_role(current_user,'sanket_scheduler','MEMBER')
                        OR EXISTS (SELECT 1 FROM pg_class c
                            WHERE c.relrowsecurity AND c.relowner=r.oid)
                        -- A non-owner role is subject to RLS even for partition
                        -- parents whose FORCE flag was not set by legacy DDL.
                        -- Table ownership is rejected independently above.
                        OR ((SELECT count(*)=3 AND bool_and(relrowsecurity)
                            FROM pg_class WHERE oid IN ('public.historical_sales'::regclass,
                                'public.forecast_runs'::regclass,'public.forecast_results'::regclass)) IS NOT TRUE)
                    FROM pg_roles r WHERE r.rolname=current_user
                """)).scalar()
        except Exception as exc:
            raise RuntimeError("ML database tenant isolation could not be verified") from exc
        if unsafe is not False:
            raise RuntimeError("Unsafe ML database tenant isolation configuration")

    def find_refresh(self, tenant_id: uuid.UUID, refresh_id: uuid.UUID) -> dict | None:
        """Recover a committed refresh after its caller or worker disappeared.

        Called while holding the tenant compute lock, so a retry cannot race
        the original inference. Both queries also carry explicit tenant filters
        in addition to the normal RLS transaction context.
        """
        with self._engine.begin() as conn:
            conn.execute(
                text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
                {"tenant_id": str(tenant_id)},
            )
            run = conn.execute(text("""
                SELECT id, model_stack, metrics FROM forecast_runs
                WHERE tenant_id = :tenant_id AND status = 'completed'
                  AND metrics->>'refresh_id' = :refresh_id
                ORDER BY completed_at DESC LIMIT 1
            """), {"tenant_id": str(tenant_id), "refresh_id": str(refresh_id)}).mappings().first()
            if run is None:
                return None
            rows = conn.execute(text("""
                SELECT sku_id, forecast_date, AVG(p10) AS p10,
                       AVG(p50) AS p50, AVG(p90) AS p90
                FROM forecast_results WHERE tenant_id = :tenant_id AND run_id = :run_id
                GROUP BY sku_id, forecast_date ORDER BY sku_id, forecast_date
            """), {"tenant_id": str(tenant_id), "run_id": str(run["id"])}).mappings().all()
        meta = run["metrics"] or {}
        lineage = meta.get("model_lineage")
        source = meta.get("model")
        if source not in ("chronos_zero_shot", "timesfm_zero_shot"):
            stack = run["model_stack"] or []
            source = next((m for m in stack if m in ("chronos_zero_shot", "timesfm_zero_shot")), "trained")
        return {
            "run_id": str(run["id"]), "n_predictions": len(rows),
            "source": source, "context_source": meta.get("context_source", "artifact"),
            "n_series": len({row["sku_id"] for row in rows}),
            "rows": [{
                "sku_id": str(row["sku_id"]), "forecast_date": row["forecast_date"].isoformat(),
                "p10": float(row["p10"]), "p50": float(row["p50"]), "p90": float(row["p90"]),
            } for row in rows],
            "calendar": meta.get("calendar"), "history_end": meta.get("history_end"),
            "first_forecast_week": meta.get("first_forecast_week"),
            "omitted": meta.get("omitted", []),
            "validation_status": meta.get("validation_status"),
            "artifact_version": lineage.get("artifact_version") if isinstance(lineage, dict) else None,
        }

    def load_artifacts(self, artifact_dir: Path, tenant_id: uuid.UUID, industry: str) -> tuple[list[BaseForecaster], StackedEnsemble]:
        root = (self.settings.artifact_root / str(tenant_id) / industry).resolve()
        if not artifact_dir.resolve().is_relative_to(root):
            raise ValueError("Artifact path belongs to another tenant or industry")
        key = self.settings.artifact_signing_key
        manifest = verify_manifest(artifact_dir, key.get_secret_value() if key else None, str(tenant_id), industry)
        if manifest.get("state") != "champion":
            raise ValueError("Artifact candidate has not been promoted")
        if manifest.get("first_forecast_week") != current_week_start().isoformat():
            raise ValueError("Artifact does not cover the current forecast origin")
        models: list[BaseForecaster] = []
        ensemble_path = artifact_dir / "ensemble.joblib"
        if not ensemble_path.exists():
            raise FileNotFoundError(f"ensemble.joblib not found in {artifact_dir}")
        # Deserialize exactly the verified bytes, never reopen a mutable path
        # after checking its digest (which would leave a TOCTOU race).
        ensemble: StackedEnsemble = joblib.load(BytesIO(verified_artifact_bytes(
            artifact_dir, "ensemble.joblib", manifest["files"]["ensemble.joblib"])))
        for name, digest in sorted(manifest["files"].items()):
            if name == "ensemble.joblib":
                continue
            m = joblib.load(BytesIO(verified_artifact_bytes(artifact_dir, name, digest)))
            models.append(m)
        if not models:
            raise ValueError("Artifact contains no fitted models")
        return models, ensemble

    def forecast(
        self,
        tenant_id: uuid.UUID,
        industry: str,
        artifact_dir: Path,
        horizon: int,
        run_metadata: dict | None = None,
    ) -> InferenceResult:
        log.info("inference.start", tenant=str(tenant_id), industry=industry, horizon=horizon)
        models, ensemble = self.load_artifacts(artifact_dir, tenant_id, industry)
        forecasts = [m.predict(horizon=horizon) for m in models]
        combined = ensemble.predict(forecasts)
        combined.validate()
        run_id = self._persist(tenant_id, industry, combined, horizon, models, run_metadata)
        log.info("inference.done", run_id=str(run_id), n_predictions=len(combined.unique_id))
        return InferenceResult(
            tenant_id=tenant_id,
            industry=industry,
            run_id=run_id,
            forecast=combined,
        )

    def _persist(
        self,
        tenant_id: uuid.UUID,
        industry: str,
        fc: ForecastQuantiles,
        horizon: int,
        models: Iterable[BaseForecaster],
        run_metadata: dict | None = None,
    ) -> uuid.UUID:
        return self.persist_forecast(
            tenant_id=tenant_id,
            industry=industry,
            fc=fc,
            horizon=horizon,
            model_stack=[m.name for m in models],
            run_metadata=run_metadata,
        )

    def persist_forecast(
        self,
        *,
        tenant_id: uuid.UUID,
        industry: str,
        fc: ForecastQuantiles,
        horizon: int,
        model_stack: list[str],
        run_metadata: dict | None = None,
    ) -> uuid.UUID:
        """Persist any ForecastQuantiles to forecast_runs + forecast_results.

        Public entry point so zero-shot, stacked-ensemble, and ad-hoc
        forecasts all share the same audit trail and RLS-scoped write path.
        """
        import json
        fc.validate()
        run_id = uuid.uuid4()
        meta_json = json.dumps(run_metadata or {})
        with self._engine.begin() as conn:
            conn.execute(text("SET LOCAL app.current_tenant_id = :tid"), {"tid": str(tenant_id)})
            conn.execute(
                text(
                    """
                    INSERT INTO forecast_runs (
                        id, tenant_id, industry, model_stack, horizon_weeks,
                        granularity, status, started_at, completed_at, metrics
                    ) VALUES (
                        :id, :tenant_id, CAST(:industry AS industry_code), :model_stack, :horizon,
                        'weekly', 'completed', :started_at, :completed_at, CAST(:metrics AS jsonb)
                    )
                    """
                ),
                {
                    "id": str(run_id),
                    "tenant_id": str(tenant_id),
                    "industry": industry,
                    "model_stack": model_stack,
                    "horizon": horizon,
                    "started_at": datetime.now(tz=UTC),
                    "completed_at": datetime.now(tz=UTC),
                    "metrics": meta_json,
                },
            )
            df = fc.to_frame()
            df["tenant_id"] = str(tenant_id)
            df["run_id"] = str(run_id)
            df["forecast_date"] = pd.to_datetime(df["ds"]).dt.date
            df["created_at"] = datetime.now(tz=UTC)
            df_out = df[[
                "tenant_id", "run_id", "unique_id", "forecast_date",
                "p10", "p50", "p90", "model_name", "created_at",
            ]].rename(columns={"unique_id": "sku_id"})
            df_out.to_sql(
                "forecast_results",
                conn,
                if_exists="append",
                index=False,
                method="multi",
                chunksize=1000,
            )
        return run_id
