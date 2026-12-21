"""Indian Regional Product Demand signal connector using Google Trends.

Queries national search volume distributions in India (Geo 'IN') and maps city and district level interest
for key SKUs (e.g. sneakers in Bangalore, printed t-shirts in Hyderabad, steel in Mumbai, pesticides in Siddipet)
categorised dynamically by City Tiers (Tier 1, Tier 2, Tier 3).
"""

from __future__ import annotations

from datetime import UTC, datetime

import structlog

from app.services.external_signals.base import SignalConnector, SignalSample
from app.services.external_signals.trends_ratelimit import cooldown, is_rate_limited

log = structlog.get_logger(__name__)

# Core product categories and keywords to query per industry
INDUSTRY_DEMAND_KEYWORDS: dict[str, list[tuple[str, str]]] = {
    "fashion": [
        ("sneakers", "Footwear"),
        ("printed t-shirts", "Tops"),
        ("jeans", "Bottoms"),
    ],
    "electronics": [
        ("gaming laptops", "Computing"),
        ("smartphones", "Mobile"),
        ("smart watches", "Wearables"),
    ],
    "pharma": [
        ("allergy medicine", "OTC"),
        ("vaccines", "Clinical"),
        ("cough syrup", "Generic"),
    ],
    "agrocenter": [
        ("pesticides", "Agricultural Inputs"),
        ("urea fertilizer", "Commodity Inputs"),
        ("tractors", "Machinery"),
    ],
    "hardware": [
        ("power tools", "Power Tools"),
        ("cement", "Building Materials"),
        ("pvc pipes", "Plumbing"),
    ],
}

# Municipal City Tier definitions for classification
TIER_1_METROS = {
    "bangalore",
    "mumbai",
    "delhi",
    "chennai",
    "hyderabad",
    "kolkata",
    "pune",
    "ahmedabad",
}
TIER_2_CITIES = {
    "lucknow",
    "jaipur",
    "patna",
    "bhopal",
    "kochi",
    "surat",
    "nagpur",
    "visakhapatnam",
    "indore",
    "coimbatore",
    "bhubaneswar",
    "thiruvaninjury",
    "thiruvananthapuram",
}
# Tier 3 covers rural/agricultural districts (e.g., Siddipet, Punjab centers, Udaipur, Raipur, etc.)

# High-fidelity Indian city to state mapping for regional analytics and filtering
CITY_STATE_MAP = {
    # Tier 1 Metros
    "bangalore": "Karnataka",
    "mumbai": "Maharashtra",
    "delhi": "Delhi",
    "delhi ncr": "Delhi",
    "chennai": "Tamil Nadu",
    "hyderabad": "Telangana",
    "kolkata": "West Bengal",
    "pune": "Maharashtra",
    "ahmedabad": "Gujarat",
    # Tier 2 Growth Hubs
    "lucknow": "Uttar Pradesh",
    "jaipur": "Rajasthan",
    "patna": "Bihar",
    "bhopal": "Madhya Pradesh",
    "kochi": "Kerala",
    "surat": "Gujarat",
    "nagpur": "Maharashtra",
    "visakhapatnam": "Andhra Pradesh",
    "indore": "Madhya Pradesh",
    "coimbatore": "Tamil Nadu",
    "bhubaneswar": "Odisha",
    "thiruvananthapuram": "Kerala",
    # Tier 3 Districts & Rural Centers
    "siddipet": "Telangana",
    "amritsar": "Punjab",
    "karnal": "Haryana",
    "udaipur": "Rajasthan",
    "raipur": "Chhattisgarh",
    "shimla": "Himachal Pradesh",
    "salem": "Tamil Nadu",
    "thrissur": "Kerala",
}

INDIAN_STATES = {
    "Andhra Pradesh",
    "Arunachal Pradesh",
    "Assam",
    "Bihar",
    "Chhattisgarh",
    "Goa",
    "Gujarat",
    "Haryana",
    "Himachal Pradesh",
    "Jharkhand",
    "Karnataka",
    "Kerala",
    "Madhya Pradesh",
    "Maharashtra",
    "Manipur",
    "Meghalaya",
    "Mizoram",
    "Nagaland",
    "Odisha",
    "Punjab",
    "Rajasthan",
    "Sikkim",
    "Tamil Nadu",
    "Telangana",
    "Tripura",
    "Uttar Pradesh",
    "Uttarakhand",
    "West Bengal",
    "Andaman and Nicobar Islands",
    "Chandigarh",
    "Dadra and Nagar Haveli and Daman and Diu",
    "Delhi",
    "Jammu and Kashmir",
    "Ladakh",
    "Lakshadweep",
    "Puducherry",
}


def region_metadata(name: str) -> dict:
    """A provider CITY request can return states; retain the actual granularity.

    Unknown places do not become rural/tier-three cities. A city sharing a
    district name is still city evidence, not evidence for the entire district.
    """
    clean = name.strip().casefold()
    state = next((s for s in INDIAN_STATES if s.casefold() == clean), None)
    if state:
        return {
            "state": state,
            "city": None,
            "district": None,
            "geography_level": "state",
            "tier": None,
        }
    if clean in CITY_STATE_MAP:
        tier = "TIER1" if clean in TIER_1_METROS else "TIER2" if clean in TIER_2_CITIES else "TIER3"
        return {
            "state": CITY_STATE_MAP[clean],
            "city": name.strip().title(),
            "district": None,
            "geography_level": "city",
            "tier": tier,
        }
    return {
        "state": None,
        "city": None,
        "district": None,
        "geography_level": "unknown",
        "tier": None,
    }


class RegionalDemandConnector(SignalConnector):
    """Fetches nationwide regional demand distribution across Indian cities and districts (Tier 1/2/3)."""

    name = "google_trends"  # Persists under search_interest kind

    async def fetch(self, industry: str) -> list[SignalSample]:
        keywords = INDUSTRY_DEMAND_KEYWORDS.get(industry, [])
        if not keywords:
            return []

        try:
            # We attempt to fetch the national distribution from Google Trends for each keyword.
            # Missing dependencies, rate limits and offline sources yield no evidence.
            import asyncio

            return await asyncio.to_thread(self._fetch_distribution, industry, keywords)
        except Exception as exc:
            log.warning("regional_demand.fetch.failed", industry=industry, error=str(exc))
            return []

    def _fetch_distribution(
        self,
        industry: str,
        keywords: list[tuple[str, str]],
    ) -> list[SignalSample]:
        try:
            from pytrends.request import TrendReq  # type: ignore

            pytrend = TrendReq(hl="en-IN", tz=330, timeout=(5, 10))
        except ImportError:
            log.info("regional_demand.pytrends.missing")
            return []

        parked = cooldown.seconds_remaining()
        if parked:
            log.debug(
                "regional_demand.cooldown.skipped",
                industry=industry,
                resumes_in_s=round(parked),
            )
            return []

        out: list[SignalSample] = []
        now = datetime.now(UTC)

        for kw, cat in keywords:
            try:
                # Query interest by sub-region or city in India
                pytrend.build_payload(kw_list=[kw], timeframe="today 1-m", geo="IN")

                # Fetch interest by city (resolution='CITY').
                # Note: pytrends>=4.9 interest_by_region() has no `inc_no_data`
                # arg — passing it raises TypeError and silently returns no samples.
                df = pytrend.interest_by_region(resolution="CITY", inc_low_vol=True)
                if df is not None and not df.empty and kw in df.columns:
                    # Sort by interest to find top regional demand centers
                    df_sorted = df.sort_values(by=kw, ascending=False).head(30)
                    for city_name, row in df_sorted.iterrows():
                        interest_val = float(row[kw])
                        if interest_val <= 0:
                            continue

                        city_str = str(city_name).strip().lower()
                        geography = region_metadata(str(city_name))
                        tier = (geography["tier"] or "unknown").lower()

                        # Calculate normalized score in [-1.0, +1.0] from search interest (0-100)
                        score = (interest_val - 50.0) / 50.0

                        out.append(
                            SignalSample(
                                source="google_trends",
                                kind="search_interest",
                                series_key=f"trends:regional_demand:{city_str}:{kw.replace(' ', '_')}",
                                industry=industry,
                                captured_at=now,
                                raw_value=interest_val,
                                normalized_score=round(score, 4),
                                confidence=0.80,
                                category_tags=[
                                    "regional_demand",
                                    tier,
                                    cat.lower().replace(" ", "_"),
                                ],
                                region=f"IN-{tier.capitalize()}-{city_str.capitalize()}",
                                payload={
                                    **geography,
                                    "place_name": str(city_name).strip(),
                                    "product": kw,
                                    "category": cat,
                                    "relative_search_interest": interest_val,
                                },
                            )
                        )
            except Exception as exc:
                log.warning("regional_demand.keyword.failed", kw=kw, error=str(exc))
                if is_rate_limited(exc):
                    # Per-IP throttle: the rest of the keywords are hopeless.
                    cooldown.record_rate_limited(self.name)
                    break

        # A missing observation remains missing.
        if not out:
            return []
        cooldown.record_success()
        return out

    def _classify_tier(self, city_name: str) -> str:
        city_clean = city_name.strip().lower()
        if city_clean in TIER_1_METROS:
            return "tier1"
        elif city_clean in TIER_2_CITIES:
            return "tier2"
        else:
            return "tier3"
