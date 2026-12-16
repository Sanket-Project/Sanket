"""A seeded weekly panel with the demand shapes of SANKET's five verticals.

Synthetic data supplements, never replaces, the real snapshots: it lets every
model face the patterns the product sells into, with a known generating process.

- apparel: festive (Diwali) and wedding-season peaks, random promotions; a quarter
  of styles launch late and fade to a markdown tail.
- electronics: staggered launches that peak within weeks and decay; evergreen
  accessories with drift; festive and January-sale spikes.
- pharma: smooth chronic lines with mild seasonality, and slow acute lines that
  are intermittent with a monsoon flu bump.
- agro: demand only in the kharif (ISO weeks 22-30) and rabi (40-47) sowing
  windows, scaled by a monsoon shock shared across the vertical each year.
- hardware: lumpy intermittent orders, busier before the monsoon.

From backend/ml:
    python -X utf8 -m benchmarks.harness.synthetic_verticals
writes the ``synthetic-verticals`` snapshot and pins its hash in the lock.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

VERTICALS = ("apparel", "electronics", "pharma", "agro", "hardware")
NAME = "synthetic-verticals"
SEED = 20261118


def _bump(week: np.ndarray, centre: float, width: float) -> np.ndarray:
    """A smooth seasonal bump on the ISO week-of-year circle."""
    distance = np.minimum(np.abs(week - centre), 52 - np.abs(week - centre))
    return np.exp(-0.5 * (distance / width) ** 2)


def _counts(rng: np.random.Generator, mean: np.ndarray, shape: float = 10.0) -> np.ndarray:
    """Gamma-Poisson (negative binomial) counts around ``mean``."""
    return rng.poisson(np.clip(mean, 0, None) * rng.gamma(shape, 1 / shape, len(mean))).astype(float)


def _apparel(rng, week, n, launch):
    level = np.exp(rng.normal(3.0, 0.6))
    season = 1 + rng.uniform(1.0, 2.0) * _bump(week, 43, 2.5) + rng.uniform(0.3, 0.8) * _bump(week, 7, 2.0)
    promo = np.where(rng.random(n) < 0.05, rng.uniform(1.5, 2.5), 1.0)
    mean = level * season * promo
    if launch:
        age = np.arange(n)
        mean = mean * (0.25 + 0.75 * np.exp(-age / rng.uniform(10, 20)))
    return _counts(rng, mean), "apparel_launch" if launch else "apparel_core"


def _electronics(rng, week, n, launch):
    age = np.arange(n)
    festive = 1 + 0.6 * _bump(week, 43, 1.5) + 0.3 * _bump(week, 2, 1.0)
    if launch:
        ramp = np.minimum(1.0, (age + 1) / rng.integers(2, 6))
        decay = 0.15 + 0.85 * np.exp(-np.maximum(age - 4, 0) / rng.uniform(12, 30))
        mean = np.exp(rng.normal(3.6, 0.5)) * ramp * decay * festive
        return _counts(rng, mean, 8.0), "electronics_launch"
    drift = np.exp(rng.normal(0, 0.004) * age)
    return _counts(rng, np.exp(rng.normal(2.5, 0.6)) * drift * festive, 8.0), "electronics_evergreen"


def _pharma(rng, week, n, slow):
    flu = 1 + 0.5 * _bump(week, 32, 4.0)
    if slow:
        return _counts(rng, rng.uniform(0.3, 1.5) * flu, 4.0), "pharma_slow"
    seasonal = 1 + 0.1 * np.sin(2 * np.pi * week / 52) + 0.1 * _bump(week, 32, 4.0)
    growth = np.exp(rng.normal(0.001, 0.002) * np.arange(n))
    return _counts(rng, np.exp(rng.normal(3.5, 0.5)) * seasonal * growth, 30.0), "pharma_chronic"


def _agro(rng, week, years, monsoon, n):
    kharif, rabi = rng.random() < 0.8, rng.random() < 0.7
    if not (kharif or rabi):
        kharif = True
    in_kharif = (week >= 22) & (week <= 30)
    in_rabi = (week >= 40) & (week <= 47)
    window = kharif * in_kharif * _bump(week, 26, 2.5) / 0.6 + rabi * in_rabi * _bump(week, 43, 2.5) / 0.6
    shock = np.array([monsoon[y] for y in years])
    mean = np.exp(rng.normal(3.2, 0.6)) * np.clip(window, 0, 1) * shock
    off_season = rng.poisson(0.05, n) * (~(in_kharif | in_rabi))
    return _counts(rng, mean, 6.0) + off_season, "agro_sowing"


def _hardware(rng, week, n):
    busy = 1 + 0.3 * ((week >= 14) & (week <= 22)) - 0.3 * ((week >= 26) & (week <= 38))
    occurs = rng.random(n) < rng.uniform(0.15, 0.6) * busy
    sizes = np.round(np.exp(rng.normal(rng.normal(2.3, 0.4), 0.8, n)))
    return np.where(occurs, np.maximum(sizes, 1), 0.0), "hardware_lumpy"


def generate(seed: int = SEED, series_per_vertical: int = 40, weeks: int = 156,
             last: str = "2026-10-26") -> tuple[pd.DataFrame, pd.DataFrame]:
    """Return ``(panel, static)``: Monday weekly counts and each SKU's vertical and pattern."""
    rng = np.random.default_rng(seed)
    calendar = pd.date_range(end=pd.Timestamp(last), periods=weeks, freq="W-MON")
    iso = calendar.isocalendar()
    all_weeks = np.minimum(iso.week.to_numpy(dtype=float), 52)
    all_years = iso.year.to_numpy()
    monsoon = {year: float(rng.lognormal(0, 0.3)) for year in np.unique(all_years)}
    panels, statics = [], []
    for vertical in VERTICALS:
        for index in range(series_per_vertical):
            late = vertical in {"apparel", "electronics"} and index % (4 if vertical == "apparel" else 2) == 0
            start = int(rng.integers(20, weeks - 30)) if late else 0
            week, years, n = all_weeks[start:], all_years[start:], weeks - start
            if vertical == "apparel":
                y, pattern = _apparel(rng, week, n, late)
            elif vertical == "electronics":
                y, pattern = _electronics(rng, week, n, late)
            elif vertical == "pharma":
                y, pattern = _pharma(rng, week, n, index % 2 == 1)
            elif vertical == "agro":
                y, pattern = _agro(rng, week, years, monsoon, n)
            else:
                y, pattern = _hardware(rng, week, n)
            uid = f"{vertical[:3].upper()}-{index:03d}"
            panels.append(pd.DataFrame({"unique_id": uid, "ds": calendar[start:], "y": y, "observed": 1}))
            statics.append({"unique_id": uid, "vertical": vertical, "pattern": pattern})
    panel = pd.concat(panels, ignore_index=True).sort_values(["unique_id", "ds"]).reset_index(drop=True)
    return panel, pd.DataFrame(statics)


if __name__ == "__main__":
    from benchmarks.harness.datasets import write_snapshot

    panel, static = generate()
    entry = write_snapshot(NAME, panel, static,
                           note=f"seeded synthetic, five verticals x 40 SKUs, seed={SEED}, generator in synthetic_verticals.py")
    print(entry)
