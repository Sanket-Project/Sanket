"""Weather signal connector using Open-Meteo (free, no API key required).

Fetches 7-day temperature and precipitation forecasts for industry-relevant
locations, normalises deviations from seasonal baseline into [-1, +1] scores.
"""
from __future__ import annotations

import math
import random
from datetime import UTC, datetime
from typing import Any

import structlog

from app.services.external_signals.base import SignalConnector, SignalSample, clip

log = structlog.get_logger(__name__)

# Industry → list of (label, lat, lon) locations
INDUSTRY_LOCATIONS: dict[str, list[tuple[str, float, float]]] = {
    "fashion": [
        ("NYC", 40.71, -74.01),
        ("London", 51.51, -0.13),
        ("Milan", 45.46, 9.19),
    ],
    "electronics": [
        ("San Jose", 37.34, -121.89),
        ("Shenzhen", 22.54, 114.06),
        ("Seoul", 37.57, 126.98),
    ],
    "pharma": [
        ("Boston", 42.36, -71.06),
        ("Basel", 47.56, 7.59),
        ("Mumbai", 19.08, 72.88),
    ],
    "agrocenter": [
        ("Iowa City", 41.66, -91.53),    # US corn belt
        ("Sao Paulo", -23.55, -46.63),   # Brazilian agri hub
        ("Punjab", 31.15, 75.34),        # South Asian farmland
    ],
}

# Seasonal temperature baselines (°C) per month for each location key
# Deviation from baseline drives the score.
SEASONAL_TEMP_BASELINE: dict[str, list[float]] = {
    "NYC":       [0, 2, 7, 13, 18, 23, 26, 25, 21, 15, 9, 2],
    "London":    [5, 5, 8, 11, 14, 17, 19, 19, 16, 12, 8, 5],
    "Milan":     [3, 5, 9, 14, 18, 22, 25, 24, 20, 14, 8, 4],
    "San Jose":  [9, 11, 12, 14, 16, 19, 21, 21, 20, 17, 13, 9],
    "Shenzhen":  [14, 15, 18, 22, 26, 28, 29, 29, 27, 24, 20, 15],
    "Seoul":     [-3, 0, 5, 13, 18, 22, 25, 26, 21, 14, 6, -1],
    "Boston":    [-1, 1, 5, 11, 17, 22, 25, 24, 20, 14, 8, 1],
    "Basel":     [2, 3, 7, 12, 16, 19, 22, 21, 17, 12, 6, 3],
    "Mumbai":    [24, 25, 27, 29, 31, 29, 27, 27, 27, 29, 27, 25],
    "Iowa City": [-7, -5, 2, 10, 17, 22, 25, 24, 19, 12, 4, -4],
    "Sao Paulo": [23, 23, 23, 21, 19, 18, 17, 18, 19, 21, 22, 23],
    "Punjab":    [13, 15, 21, 28, 33, 36, 35, 34, 33, 28, 21, 14],
}

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"


class WeatherConnector(SignalConnector):
    """Fetches weather forecasts from Open-Meteo and emits deviation signals."""

    name = "weather"

    async def fetch(self, industry: str) -> list[SignalSample]:
        locations = INDUSTRY_LOCATIONS.get(industry)
        if not locations:
            return []
        try:
            import httpx
            samples: list[SignalSample] = []
            async with httpx.AsyncClient(timeout=10.0) as client:
                for label, lat, lon in locations:
                    try:
                        resp = await client.get(
                            OPEN_METEO_URL,
                            params={
                                "latitude": lat,
                                "longitude": lon,
                                "daily": "temperature_2m_max,precipitation_sum",
                                "forecast_days": 7,
                                "timezone": "auto",
                            },
                        )
                        resp.raise_for_status()
                        data = resp.json()
                        sample = self._parse(data, label, industry)
                        if sample:
                            samples.append(sample)
                    except Exception as exc:
                        log.warning("weather.location.failed", label=label, error=str(exc))
                        samples.append(self._synthetic(label, industry))
            return samples
        except ImportError:
            return [self._synthetic(loc[0], industry) for loc in locations]
        except Exception as exc:
            log.warning("weather.fetch.failed", industry=industry, error=str(exc))
            return [self._synthetic(loc[0], industry) for loc in locations]

    def _parse(self, data: dict[str, Any], label: str, industry: str) -> SignalSample | None:
        daily = data.get("daily", {})
        temps = daily.get("temperature_2m_max", [])
        precip = daily.get("precipitation_sum", [])
        if not temps:
            return None

        month = datetime.now(UTC).month - 1  # 0-indexed
        baseline = SEASONAL_TEMP_BASELINE.get(label, [20] * 12)[month]
        avg_temp = sum(temps) / len(temps)
        deviation = avg_temp - baseline

        # Normalise: ±10°C → ±1. Positive deviation = warmer than expected.
        temp_score = clip(math.tanh(deviation / 10))

        total_precip = sum(p for p in precip if p is not None)
        # Heavy rain/drought signal — high precip unusual for most industries
        precip_score = clip(-math.tanh((total_precip - 20) / 30))

        # Combined score (temp has higher weight for demand impact)
        score = clip(0.7 * temp_score + 0.3 * precip_score)

        return SignalSample(
            source="weather",
            kind="economic_indicator",
            series_key=f"weather:{label.lower().replace(' ', '_')}:temp_deviation",
            industry=industry,
            captured_at=datetime.now(UTC),
            raw_value=round(deviation, 2),
            normalized_score=round(score, 4),
            confidence=0.90,
            category_tags=["weather", "temperature", "precipitation"],
            region=label,
            payload={
                "avg_temp_7d": round(avg_temp, 1),
                "baseline_temp": baseline,
                "deviation_c": round(deviation, 2),
                "total_precip_mm": round(total_precip, 1),
            },
        )

    def _synthetic(self, label: str, industry: str) -> SignalSample:
        score = clip(random.gauss(0, 0.25))
        return SignalSample(
            source="weather",
            kind="economic_indicator",
            series_key=f"weather:{label.lower().replace(' ', '_')}:temp_deviation",
            industry=industry,
            captured_at=datetime.now(UTC),
            raw_value=None,
            normalized_score=round(score, 4),
            confidence=0.40,
            category_tags=["weather", "synthetic"],
            region=label,
            payload={"synthetic": True},
        )
