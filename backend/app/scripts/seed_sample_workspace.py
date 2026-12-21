"""Build the fictional ``sample-ethnicwear`` workspace; dry run unless --apply.

Every article, sale and stock figure here is invented for demonstration, and the
workspace carries ``settings.sample_data`` so the page says so. Forecasts are
never written here: the script asks the running API for a real forecast run and
fails if one does not complete.

Needs the API and ML service running, and SAMPLE_WORKSPACE_PASSWORD set.
"""

import argparse
import asyncio
import os
import random
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import httpx
from sqlalchemy import delete, select, text

from app.config import get_settings
from app.core.database import Database
from app.core.security import hash_password
from app.models.billing import Subscription, SubscriptionStatus
from app.models.enums import IndustryCode, UserRole
from app.models.forecast import ForecastRun
from app.models.inventory import InventoryLevel
from app.models.location import Location
from app.models.product import Product, Sku
from app.models.production_lock import ProductionLock
from app.models.sales import HistoricalSale
from app.models.tenant import Tenant, User
from app.services.locations import sync_locations
from app.services.workspace import create_tenant

SLUG = "sample-ethnicwear"
OWNER_EMAIL = "sample-owner@sanket-dev.com"
SIZES = ("S", "M", "L", "XL", "XXL")
SIZE_CURVE = {"S": 0.15, "M": 0.35, "L": 0.30, "XL": 0.15, "XXL": 0.05}
WEEKS = 20
PLAN_ID = "growth_monthly"
FORECAST_WAIT_S = 1500
TIER_UNITS = {"winning": 34, "moderate": 11, "slow": 4}
# Fictional warehouses, with the share of sales and stock each one holds.
WAREHOUSES = (("Delhi Warehouse", 0.5), ("Mumbai Warehouse", 0.3), ("Bengaluru Warehouse", 0.2))
RUHANI_STOCK = {"Black": {"S": 14, "M": 0, "L": 9, "XL": 6, "XXL": 3}}
FABRICS = ("Muslin", "Chanderi", "Cotton", "Rayon", "Georgette", "Linen")
WORK = ("Thread Embroidery", "Block Print", "Gota Patti", "Mirror Work", "Chikankari", "Bandhani")
FORMS = ("Kurti", "Anarkali Kurta", "Straight Kurta", "A-Line Kurta", "Kurta Set", "Sharara Set")
NAMES = ("Aarohi", "Meher", "Noor", "Saanvi", "Ira", "Zoya", "Kavya", "Tara", "Rangoli", "Inaya")
COLOURS = (("Black", "White"), ("Teal", "Mustard"), ("Maroon", "Ivory"), ("Navy", "Peach"))


@dataclass(frozen=True, slots=True)
class Article:
    code: str
    name: str
    tier: str
    colours: tuple[str, ...]
    sizes: tuple[str, ...] = SIZES


def catalogue() -> list[Article]:
    articles = [
        Article("SKU-1042", "Ruhani Muslin Thread Embroidery Kurti", "winning", ("Black", "White"))
    ]
    tiers = ["winning"] * 29 + ["moderate"] * 12 + ["slow"] * 6
    for i, tier in enumerate(tiers):
        name = " ".join(
            (
                NAMES[i % len(NAMES)],
                FABRICS[i % len(FABRICS)],
                WORK[(i // 2) % len(WORK)],
                FORMS[(i // 3) % len(FORMS)],
            )
        )
        code = f"SKU-{1100 + i}"
        articles.append(Article(code, name, tier, COLOURS[i % len(COLOURS)]))
    return articles


def guard_slug(slug: str) -> str:
    if slug != SLUG:
        raise SystemExit(f"Refusing to seed '{slug}'. This script only writes to '{SLUG}'.")
    return slug


def assert_sample(settings: dict | None) -> None:
    if not (settings or {}).get("sample_data"):
        raise SystemExit(f"'{SLUG}' exists but is not a sample workspace. Nothing was changed.")


def demo_ready(data: dict) -> bool:
    """Every SKU has a usable forecast and Ruhani Black M shows a real order."""
    coverage = data.get("coverage") or {}
    if data.get("state") != "ready" or coverage.get("forecast_skus") != coverage.get("sheet_skus"):
        return False
    ruhani = next((s for s in data["winning"] if s["style_code"] == "SKU-1042"), None)
    black = next((c for c in (ruhani or {}).get("colours", []) if c["colour"] == "Black"), None)
    return bool(black and black["cells"]["M"]["to_order"])


def split_stock(stock: int) -> list[int]:
    """Whole units per warehouse. The first takes the rounding, so the total never changes."""
    rest = [int(stock * share) for _, share in WAREHOUSES[1:]]
    return [stock - sum(rest), *rest]


async def _clear(session, tenant_id) -> None:
    # History is append-only for the app role; this is the same tenant-scoped clear
    # the Sales page uses.
    await session.scalar(text("SELECT sanket_clear_sales(CAST('fashion' AS industry_code))"))
    for model in (Location, ProductionLock, ForecastRun, InventoryLevel, Sku, Product):
        await session.execute(delete(model).where(model.tenant_id == tenant_id))


async def seed(session, tenant_id: uuid.UUID, now: datetime) -> None:
    """Replace this workspace's catalogue, sales and stock with the fictional set."""
    await _clear(session, tenant_id)
    rng = random.Random(1042)  # noqa: S311 -- repeatable sample figures, not security.
    # Separate from ``rng``, so the catalogue's stock and sales figures stay as they were.
    placement = random.Random(7)  # noqa: S311 -- repeatable sample figures, not security.
    names = tuple(name for name, _ in WAREHOUSES)
    shares = tuple(share for _, share in WAREHOUSES)
    industry = IndustryCode.fashion
    for position, article in enumerate(catalogue()):
        product = Product(
            id=uuid.uuid4(),
            tenant_id=tenant_id,
            industry=industry,
            name=article.name,
            category="Ethnic Wear",
        )
        session.add(product)
        await session.flush()
        # Earlier articles sell faster, so tiers rank in catalogue order.
        pace = TIER_UNITS[article.tier] * (1 + (48 - position) / 48)
        for colour in article.colours:
            for size in article.sizes:
                sku = Sku(
                    id=uuid.uuid4(),
                    tenant_id=tenant_id,
                    industry=industry,
                    product_id=product.id,
                    sku_code=f"{article.code}-{colour.upper()}-{size}",
                    attributes={"color": colour, "size": size},
                )
                session.add(sku)
                await session.flush()
                weekly = pace * SIZE_CURVE[size]
                # Slow articles stopped selling over 90 days ago.
                weeks = range(14, WEEKS) if article.tier == "slow" else range(WEEKS)
                for week in weeks:
                    session.add(
                        HistoricalSale(
                            tenant_id=tenant_id,
                            industry=industry,
                            sku_id=sku.id,
                            sale_time=now - timedelta(weeks=week, days=1),
                            location=placement.choices(names, weights=shares)[0],
                            units_sold=max(1, round(weekly * rng.uniform(0.75, 1.25))),
                        )
                    )
                stock = (
                    RUHANI_STOCK.get(colour, {}).get(size) if article.code == "SKU-1042" else None
                )
                if stock is None:
                    cover = 0 if rng.random() < 0.06 else rng.uniform(1.5, 7)
                    stock = round(weekly * cover)
                inbound = rng.choice((0, 0, 0, 0, 12))
                for index, (place, units) in enumerate(zip(names, split_stock(stock), strict=True)):
                    session.add(
                        InventoryLevel(
                            tenant_id=tenant_id,
                            industry=industry,
                            sku_id=sku.id,
                            location=place,
                            on_hand_units=Decimal(units),
                            reserved_units=Decimal(0),
                            inbound_units=Decimal(inbound if index == 0 else 0),
                            as_of=now,
                            source="sample",
                        )
                    )
    await session.flush()
    await sync_locations(session, tenant_id)


async def _ensure_workspace(db, settings, password: str) -> uuid.UUID:
    tenant_id = await db.lookup_tenant("slug", SLUG)
    async with db.session(str(tenant_id) if tenant_id else None) as session:
        if tenant_id is None:
            tenant = await create_tenant(
                session, slug=SLUG, display_name="Sample Ethnic Wear", industry=IndustryCode.fashion
            )
            tenant_id = tenant.id
        else:
            tenant = await session.get(Tenant, tenant_id)
            assert_sample(tenant.settings if tenant else None)
        tenant.settings = {
            **(tenant.settings or {}),
            "sample_data": True,
            "onboarding": {"status": "complete", "current_step": "done", "steps": {}},
            "buying_sheet": {"winning_count": 30, "moderate_count": 12},
        }
        owner = await session.scalar(select(User).where(User.tenant_id == tenant_id))
        if owner is None:
            session.add(
                User(
                    id=uuid.uuid4(),
                    tenant_id=tenant_id,
                    email=OWNER_EMAIL,
                    password_hash=hash_password(password, settings),
                    full_name="Sample Owner",
                    role=UserRole.owner,
                    is_active=True,
                )
            )
        else:
            owner.email = OWNER_EMAIL
        # A local trial, so the fictional workspace clears the same paywall as any other.
        now = datetime.now(UTC)
        await session.execute(delete(Subscription).where(Subscription.tenant_id == tenant_id))
        session.add(
            Subscription(
                tenant_id=tenant_id,
                plan_id=PLAN_ID,
                status=SubscriptionStatus.trialing,
                current_period_start=now,
                current_period_end=now + timedelta(days=30),
            )
        )
    return tenant_id


async def _run_forecast(api: str, password: str) -> None:
    """Queue a durable refresh, because hundreds of series outlast one HTTP request."""
    async with httpx.AsyncClient(base_url=api, timeout=60) as client:
        login = await client.post(
            "/api/v1/auth/dev-login",
            json={"email": OWNER_EMAIL, "password": password, "tenant_slug": SLUG},
        )
        if login.status_code != 200:
            raise SystemExit(f"Sign-in failed ({login.status_code}): {login.text[:200]}")
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        queued = await client.post(
            "/api/v1/forecasts/refresh", headers=headers, json={"horizon": 26, "force": True}
        )
        if queued.status_code != 202:
            raise SystemExit(f"Forecast failed ({queued.status_code}): {queued.text[:300]}")
        deadline = asyncio.get_running_loop().time() + FORECAST_WAIT_S
        data: dict = {}
        while asyncio.get_running_loop().time() < deadline:
            await asyncio.sleep(10)
            sheet = await client.get("/api/v1/buying-sheet?horizon=45", headers=headers)
            data = sheet.json()
            if sheet.status_code == 200 and demo_ready(data):
                return
        raise SystemExit(
            f"Sample sheet is not usable: {data.get('reason') or data.get('coverage') or data}"
        )


async def main(slug: str, *, apply: bool, api: str) -> None:
    guard_slug(slug)
    settings = get_settings()
    if settings.is_production:
        raise SystemExit("The sample workspace is for local demos and cannot run in production.")
    if not apply:
        print(f"Dry run: would rebuild {len(catalogue())} articles in '{slug}'. Pass --apply.")
        return
    password = os.environ.get("SAMPLE_WORKSPACE_PASSWORD")
    if not password:
        raise SystemExit("Set SAMPLE_WORKSPACE_PASSWORD first.")
    db = Database(settings)
    try:
        tenant_id = await _ensure_workspace(db, settings, password)
        async with db.session(str(tenant_id)) as session:
            await seed(session, tenant_id, datetime.now(UTC))
    finally:
        await db.close()
    await _run_forecast(api, password)
    print(f"'{slug}' is ready. Sign in as {OWNER_EMAIL}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--slug", default=SLUG)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    asyncio.run(main(args.slug, apply=args.apply, api=args.api))
