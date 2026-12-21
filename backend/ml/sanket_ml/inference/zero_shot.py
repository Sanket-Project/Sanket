"""Zero-shot forecasting with Chronos-2."""

from __future__ import annotations

import hashlib
import threading
import uuid
from dataclasses import dataclass, field
from datetime import date, timedelta
from importlib.metadata import PackageNotFoundError, version
from typing import Literal

import numpy as np
import pandas as pd
import structlog
import torch

from sanket_ml.config import MLSettings, get_ml_settings
from sanket_ml.data.calendar import CALENDAR, current_week_start
from sanket_ml.data.censoring import correct_censored_demand
from sanket_ml.data.loader import HistoricalSalesLoader, TimeSeriesPanel
from sanket_ml.inference.comparables import estimate_from_comparables
from sanket_ml.models.base import ForecastQuantiles

log = structlog.get_logger(__name__)


# ──────────────────────────────────────────────────────────────────────────
# Pipeline loaders — kept module-level so the same pipeline can be shared
# across requests and across the per-model wrappers in models/foundation/.
# ──────────────────────────────────────────────────────────────────────────

_CHRONOS_PIPELINE = None
_CHRONOS_CACHE_KEY = None
_CHRONOS_LOAD_LOCK = threading.Lock()


def _resolve_device(settings: MLSettings) -> str:
    if settings.device == "cuda" and torch.cuda.is_available():
        return "cuda"
    if settings.device == "mps" and torch.backends.mps.is_available():
        return "mps"
    if settings.device == "auto":
        return "cuda" if torch.cuda.is_available() else "cpu"
    return "cpu"


def chronos_loaded(settings: MLSettings) -> bool:
    """Inspect the published cache without blocking a probe on model loading."""
    key = (settings.chronos_repo, settings.chronos_revision, _resolve_device(settings),
           str(settings.hf_cache_dir))
    return _CHRONOS_CACHE_KEY == key and _CHRONOS_PIPELINE is not None


def get_chronos_pipeline(settings: MLSettings | None = None):
    """Return a process-wide Chronos pipeline, loading it lazily on first call.

    Safe to call from FastAPI lifespan startup or from a request handler.
    Subsequent calls return the cached instance — the actual download/decode
    only happens once per process.
    """
    global _CHRONOS_PIPELINE, _CHRONOS_CACHE_KEY
    settings = settings or get_ml_settings()
    try:
        from chronos import Chronos2Pipeline  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "chronos-forecasting is not installed in this venv. "
            "Run `pip install chronos-forecasting`."
        ) from exc

    device = _resolve_device(settings)
    dtype = torch.bfloat16 if device == "cuda" else torch.float32
    key = (settings.chronos_repo, settings.chronos_revision, device, str(settings.hf_cache_dir))
    with _CHRONOS_LOAD_LOCK:
        if _CHRONOS_PIPELINE is not None and _CHRONOS_CACHE_KEY == key:
            return _CHRONOS_PIPELINE
        log.info("chronos.pipeline.loading", repo=settings.chronos_repo, device=device)
        _CHRONOS_PIPELINE = Chronos2Pipeline.from_pretrained(
            settings.chronos_repo, device_map=device, torch_dtype=dtype,
            revision=settings.chronos_revision, cache_dir=str(settings.hf_cache_dir),
        )
        _CHRONOS_CACHE_KEY = key
        log.info("chronos.pipeline.ready", repo=settings.chronos_repo, device=device)
        return _CHRONOS_PIPELINE


# ──────────────────────────────────────────────────────────────────────────
# ZeroShotForecaster
# ──────────────────────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class ZeroShotResult:
    forecast: ForecastQuantiles
    source_model: str           # "chronos_zero_shot"
    context_source: str         # "request" | "database"
    n_series: int
    used_observations: int
    #: Exclusive end of the history the model saw (a Monday, UTC).
    history_end: date | None = None
    first_forecast_week: date | None = None
    #: Active SKUs with no forecast: {sku_id, reason, observations}.
    omitted: list[dict] = field(default_factory=list)
    calendar: str = CALENDAR
    lineage: dict = field(default_factory=dict)
    #: Weeks between the end of history and the first forecast week that the
    #: model forecast through and that were then dropped.
    bridged_weeks: int = 0
    #: Hybrid only: forecast SKUs that are not a full-history model forecast,
    #: {sku_id, basis: short_history|comparable_skus, observations[, peer_scope, peer_count]}.
    estimated: list[dict] = field(default_factory=list)


# Industry-default frequency for constructing forecast dates.
_INDUSTRY_FREQ = {
    "fashion": "W",
    "electronics": "W",
    "pharma": "W",
}


class ZeroShotForecaster:
    """Forecasts without any tenant-trained artifact.

    Two ways to supply context:
      1. `series_context` dict[sku_id, list[float]] passed in the request.
      2. Otherwise, pull last N weeks of historical_sales from PostgreSQL
         using the tenant's RLS-scoped loader.
    """

    def __init__(self, settings: MLSettings | None = None) -> None:
        self.settings = settings or get_ml_settings()
        self.loader = HistoricalSalesLoader(self.settings)

    # ── public API ────────────────────────────────────────────────────────
    def forecast(
        self,
        *,
        tenant_id: uuid.UUID,
        industry: str,
        horizon: int,
        model: Literal["chronos"] = "chronos",
        series_context: dict[str, list[float]] | None = None,
        freq: str | None = None,

        history_end: date | None = None,
        estimate_missing: bool = False,
    ) -> ZeroShotResult:
        """Forecast every eligible SKU and report the ones that were not.

        ``history_end`` (a Monday) limits the model to history before that
        week — an explicit, leakage-free backtest. Without it the model sees
        every complete week up to now.

        The forecast always starts at that cutoff (this week, live). When the
        sales history ends earlier, the model forecasts through the missing
        weeks and they are dropped (``bridged_weeks``), up to
        ``max_history_gap_weeks``.

        ``estimate_missing`` (hybrid scenarios only) also forecasts SKUs with
        1 to ``min_observations - 1`` weeks of sales, and estimates never-sold
        SKUs from similar SKUs; each is listed in ``estimated`` with its basis.
        """
        freq = freq or _INDUSTRY_FREQ.get(industry, "W")
        min_obs = self.settings.zero_shot_min_observations
        load_min = 1 if estimate_missing else min_obs
        if history_end is not None and history_end.weekday() != 0:
            raise ValueError(f"history_end must be a Monday (week start); got {history_end}")

        omitted: list[dict] = []
        zero_filled_weeks = 0
        panel: TimeSeriesPanel | None = None
        # ── 1. Resolve context (request override > DB) ────────────────────
        if series_context:
            context_source = "request"
            context_arrays: dict[str, np.ndarray] = {
                str(k): np.asarray(v, dtype=np.float32)
                for k, v in series_context.items()
                if v and len(v) >= min_obs
            }
            if not context_arrays:
                raise ValueError(
                    "series_context contained no series with enough history "
                    f"(min={min_obs})."
                )
            # Request context carries no dates: its last value is taken to be the
            # last complete week, so the forecast starts with the current week.
            last_week = pd.Timestamp(current_week_start() - timedelta(weeks=1))
        else:
            context_source = "database"
            panel = self.loader.load(
                tenant_id=tenant_id,
                industry=industry,
                freq=freq,
                min_observations=load_min,
                end=history_end,
            )
            if panel.n_series == 0:
                if estimate_missing:
                    raise ValueError(_no_sales_to_estimate_message(industry))
                raise ValueError(_no_eligible_message(panel, min_obs))
            # Unconstrain censored (stockout) demand so the foundation model
            # conditions on true demand, not on stockout-driven zeros. Same
            # correction as the training path — keeps the two serving paths
            # consistent. No-ops when disabled or nothing is safe to correct.
            panel_df = panel.data
            if self.settings.censoring_enabled:
                panel_df = correct_censored_demand(
                    panel_df,
                    availability_threshold=self.settings.censoring_availability_threshold,
                    heuristic_when_missing=self.settings.censoring_heuristic_when_missing,
                    local_window=self.settings.censoring_local_window,
                    seasonal_period=self.settings.censoring_seasonal_period,
                    min_history=self.settings.censoring_min_history,
                ).data
            context_arrays = _panel_to_context_arrays(
                panel_df,
                max_series=self.settings.zero_shot_max_series,
                context_weeks=self.settings.zero_shot_default_context_weeks,
            )
            last_week = panel.last_week if panel.last_week is not None else panel_df["ds"].max()
            omitted = _omissions(panel, load_min, set(context_arrays))
            # A week with no sales rows is zero demand: the loader fills it only
            # inside weeks the feed demonstrably covers. Record how many of the
            # weeks the model saw were filled this way.
            if "observed" in panel_df:
                weeks = self.settings.zero_shot_default_context_weeks
                seen = panel_df[panel_df["unique_id"].astype(str).isin(context_arrays)]
                zero_filled_weeks = int(sum(
                    int((g.sort_values("ds")["observed"].tail(weeks) == 0).sum())
                    for _, g in seen.groupby("unique_id")
                ))

        used_obs = int(sum(len(v) for v in context_arrays.values()))

        # ── 2. Generate future timestamps ─────────────────────────────────
        # Continue the history's own buckets: weekly history is Monday-anchored
        # (calendar W-MON-UTC), so the week after the last observed one is a
        # Monday — never the pandas default Sunday. The forecast itself starts
        # at the cutoff (this week, live): weeks between the two are forecast
        # through and dropped, so an export that ended weeks ago still yields
        # a forecast dated from now instead of being refused.
        bridged = 0
        if freq == "W":
            first = last_week + pd.Timedelta(weeks=1)
            origin = pd.Timestamp(history_end or current_week_start())
            bridged = max(0, (origin - first).days // 7)
            if bridged > self.settings.max_history_gap_weeks:
                raise ValueError(_stale_history_message(last_week, bridged, self.settings.max_history_gap_weeks))
            future_dates = pd.date_range(first + pd.Timedelta(weeks=bridged), periods=horizon, freq="W-MON")
        else:
            offset = pd.tseries.frequencies.to_offset(freq)
            future_dates = pd.date_range(last_week + offset, periods=horizon, freq=freq)

        if model != "chronos":
            raise ValueError(f"Unknown zero-shot model: {model}")
        p10, p50, p90 = self._chronos_predict(context_arrays, horizon + bridged)
        source = "chronos_zero_shot"
        p50 = np.clip(np.asarray(p50, dtype="float32")[:, bridged:], 0.0, None)
        p10 = np.clip(np.asarray(p10, dtype="float32")[:, bridged:], 0.0, None)
        p90 = np.maximum(np.asarray(p90, dtype="float32")[:, bridged:], p50)

        # ── 3. Hybrid only: label short histories, estimate unsold SKUs ───
        sku_ids = list(context_arrays.keys())
        estimated: list[dict] = []
        if estimate_missing and panel is not None:
            counts = panel.observation_counts
            estimated = [
                {"sku_id": sku, "basis": "short_history", "observations": int(counts.get(sku, 0))}
                for sku in sku_ids if counts.get(sku, 0) < min_obs
            ]
            unsold = [o["sku_id"] for o in omitted if o["reason"] == "no_sales_history"]
            comps = estimate_from_comparables(
                targets=unsold,
                forecasts={sku: (p10[i], p50[i], p90[i]) for i, sku in enumerate(sku_ids)},
                metadata=self.loader.load_comparable_groups(tenant_id, industry) if unsold else None,
                min_peers=self.settings.comparable_min_peers,
            )
            if comps:
                sku_ids += list(comps)
                p10 = np.vstack([p10, *[c.p10 for c in comps.values()]])
                p50 = np.vstack([p50, *[c.p50 for c in comps.values()]])
                p90 = np.vstack([p90, *[c.p90 for c in comps.values()]])
                estimated += [
                    {"sku_id": sku, "basis": "comparable_skus", "observations": 0,
                     "peer_scope": c.peer_scope, "peer_count": c.peer_count}
                    for sku, c in comps.items()
                ]
                omitted = [o for o in omitted if o["sku_id"] not in comps]

        # ── 4. Assemble ForecastQuantiles ─────────────────────────────────
        n = len(sku_ids)
        fc = ForecastQuantiles(
            unique_id=[sku for sku in sku_ids for _ in range(horizon)],
            ds=list(future_dates) * n,
            p10=np.asarray(p10, dtype="float32").reshape(-1),
            p50=np.asarray(p50, dtype="float32").reshape(-1),
            p90=np.asarray(p90, dtype="float32").reshape(-1),
            model_name=source,
        )

        log.info(
            "zero_shot.forecast.done",
            tenant=str(tenant_id),
            industry=industry,
            model=source,
            context_source=context_source,
            n_series=n,
            horizon=horizon,
            used_observations=used_obs,
            bridged_weeks=bridged,
            estimated=len(estimated),
        )
        versions = {}
        for package in ("torch", "transformers", "chronos-forecasting", "numpy"):
            try:
                versions[package] = version(package)
            except PackageNotFoundError:
                versions[package] = None
        digest = hashlib.sha256()
        for uid, values in sorted(context_arrays.items()):
            digest.update(uid.encode())
            digest.update(b"\0")
            digest.update(np.asarray(values, dtype="<f4").tobytes())
        dropped_partial = getattr(panel, "dropped_partial_week", None) if panel is not None else None
        return ZeroShotResult(
            forecast=fc,
            source_model=source,
            context_source=context_source,
            n_series=n,
            used_observations=used_obs,
            history_end=(last_week + pd.Timedelta(weeks=1)).date() if freq == "W" else None,
            first_forecast_week=pd.Timestamp(future_dates[0]).date() if horizon else None,
            omitted=omitted,
            bridged_weeks=bridged,
            estimated=estimated,
            lineage={
                "repo": self.settings.chronos_repo,
                "weights_revision": self.settings.chronos_revision,
                "seed": self.settings.random_seed, "num_samples": None,
                "quantile_method": "direct",
                "library_versions": versions, "input_digest": digest.hexdigest(),
                "zero_filled_weeks": zero_filled_weeks,
                "bridged_weeks": bridged,
                "partial_week_dropped": dropped_partial.date().isoformat() if dropped_partial is not None else None,
                "interval_nominal_level": .8, "interval_validation": "unvalidated",
            },
        )

    # ── per-model adapters ────────────────────────────────────────────────
    def _chronos_predict(
        self,
        context_arrays: dict[str, np.ndarray],
        horizon: int,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        return predict_chronos(self.settings, context_arrays, horizon)


def predict_chronos(
    settings: MLSettings,
    context_arrays: dict[str, np.ndarray],
    horizon: int,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return P10, P50 and P90 in input order using bounded model batches."""
    pipeline = get_chronos_pipeline(settings)
    contexts = [torch.tensor(values, dtype=torch.float32) for values in context_arrays.values()]
    batch_size = max(1, int(settings.zero_shot_batch_size))
    parts: list[np.ndarray] = []
    with torch.no_grad():
        for start in range(0, len(contexts), batch_size):
            q, _ = pipeline.predict_quantiles(
                contexts[start : start + batch_size], prediction_length=horizon,
                quantile_levels=[0.1, 0.5, 0.9],
                cross_learning=settings.zero_shot_cross_learning,
            )
            parts.append(torch.stack([series[0] for series in q]).float().cpu().numpy())
    q = np.concatenate(parts, axis=0)
    return q[..., 0], q[..., 1], q[..., 2]


def _omissions(panel: TimeSeriesPanel, min_obs: int, forecast_ids: set[str]) -> list[dict]:
    """Every active SKU not in the forecast, with the reason it is not."""
    out: list[dict] = []
    for sku_id in panel.active_sku_ids:
        if sku_id in forecast_ids:
            continue
        n = int(panel.observation_counts.get(sku_id, 0))
        if n == 0:
            reason = "no_sales_history"
        elif n < min_obs:
            reason = "insufficient_history"
        else:
            reason = "series_cap"
        out.append({"sku_id": sku_id, "reason": reason, "observations": n})
    return out


def _no_eligible_message(panel: TimeSeriesPanel, min_obs: int) -> str:
    if not panel.active_sku_ids and not panel.observation_counts:
        return (
            "Cannot forecast: this workspace has no active SKUs and no sales history for "
            "this industry. Import products and sales first."
        )
    unsold = sum(1 for s in panel.active_sku_ids if not panel.observation_counts.get(s))
    short = sum(1 for n in panel.observation_counts.values() if 0 < n < min_obs)
    return (
        f"Cannot zero-shot forecast: no SKU has the {min_obs} weekly observations this model "
        f"needs. {unsold} active SKU(s) have no sales history and {short} have fewer than "
        f"{min_obs} weeks. Zero-shot means no tenant-trained model, not no history — load "
        "more sales history first."
    )


def _stale_history_message(last_week: pd.Timestamp, gap: int, cap: int) -> str:
    return (
        f"Your sales data ends with the week of {pd.Timestamp(last_week):%d %b %Y}; the {gap} weeks since "
        f"have no sales data. A forecast can bridge at most {cap} weeks without sales data, so upload "
        "sales up to a recent week first."
    )


def _no_sales_to_estimate_message(industry: str) -> str:
    return (
        f"Cannot estimate demand: this workspace has no sales history for {industry}. Trend signals "
        "show the direction demand is moving, not how many units, so they need at least a few weeks "
        "of your own sales to anchor them. Import sales history first."
    )


def _panel_to_context_arrays(
    panel: pd.DataFrame,
    *,
    max_series: int,
    context_weeks: int,
) -> dict[str, np.ndarray]:
    """Convert a long-format panel into per-series 1D arrays sorted by ds.

    Trims each series to the last `context_weeks` observations. Series are
    ordered by total demand desc, then truncated to `max_series` to keep
    cold-start latency bounded.
    """
    if panel.empty:
        return {}

    totals = panel.groupby("unique_id")["y"].sum().sort_values(ascending=False)
    keep_ids = totals.head(max_series).index.astype(str).tolist()

    out: dict[str, np.ndarray] = {}
    for uid, g in panel[panel["unique_id"].isin(keep_ids)].groupby("unique_id", sort=False):
        arr = g.sort_values("ds")["y"].to_numpy(dtype=np.float32)
        if len(arr) >= context_weeks:
            arr = arr[-context_weeks:]
        out[str(uid)] = arr
    return out
