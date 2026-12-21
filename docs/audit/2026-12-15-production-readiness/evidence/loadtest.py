"""In-process concurrent load test against the real FastAPI app + throwaway Postgres.

Synthetic tenant only (seeded in the disposable sanket-audit-pg container).
Runs the full middleware stack and lifespan; one event loop ~= one uvicorn worker.
"""
from __future__ import annotations

import asyncio
import json
import os
import statistics
import sys
import time
from datetime import UTC, datetime, timedelta

os.environ.update({
    "APP_ENV": "development",
    "DATABASE_URL": "postgresql+asyncpg://sanket_app:loadtest-app-pw@127.0.0.1:55432/sanket",
    "JWT_SECRET": "loadtest-throwaway-secret-0123456789abcdef",
    "REDIS_URL": "",
    "SCHEDULER_DATABASE_URL": "",
    "PLATFORM_DATABASE_URL": "",
    "RATE_LIMIT_PER_MINUTE": "1000000",
    "RATE_LIMIT_PER_USER_PER_MINUTE": "1000000",
    "RATE_LIMIT_HEAVY_PER_MINUTE": "1000000",
    "SIGNAL_PIPELINE_ENABLED": "false",
    "SHOPIFY_POLL_ENABLED": "false",
    "WEBHOOK_RETRY_WORKER_ENABLED": "false",
    "WHATSAPP_DIGEST_WORKER_ENABLED": "false",
    "BUYING_SHEET_SEND_WORKER_ENABLED": "false",
    "METRICS_ENABLED": "false",
    "ML_API_URL": "http://127.0.0.1:9",
    "FIREBASE_PROJECT_ID": "",
    "LLM_ENABLED": "false",
})

import httpx  # noqa: E402
import jwt  # noqa: E402

TID = "11111111-1111-1111-1111-111111111111"
UID = "22222222-2222-2222-2222-222222222222"


def token() -> str:
    now = datetime.now(tz=UTC)
    return jwt.encode({
        "sub": UID, "uid": UID, "puid": UID, "email": "owner@loadtest.com", "tid": TID,
        "role": "owner", "ind": "fashion", "iat": now, "exp": now + timedelta(hours=1),
        "dev_identity": True,
    }, os.environ["JWT_SECRET"], algorithm="HS256")


async def run(client: httpx.AsyncClient, path: str, concurrency: int, seconds: float) -> dict:
    lat: list[float] = []
    codes: dict[int, int] = {}
    stop = time.perf_counter() + seconds

    async def worker() -> None:
        while time.perf_counter() < stop:
            t0 = time.perf_counter()
            try:
                r = await client.get(path)
                codes[r.status_code] = codes.get(r.status_code, 0) + 1
            except Exception as exc:  # noqa: BLE001
                codes[-1] = codes.get(-1, 0) + 1
                print("error", type(exc).__name__, exc, file=sys.stderr)
            lat.append((time.perf_counter() - t0) * 1000)

    t_start = time.perf_counter()
    await asyncio.gather(*(worker() for _ in range(concurrency)))
    elapsed = time.perf_counter() - t_start
    lat.sort()
    q = lambda p: lat[min(len(lat) - 1, int(p * len(lat)))] if lat else None  # noqa: E731
    return {
        "path": path, "concurrency": concurrency, "requests": len(lat),
        "rps": round(len(lat) / elapsed, 1), "p50_ms": round(q(0.50), 1), "p95_ms": round(q(0.95), 1),
        "p99_ms": round(q(0.99), 1), "max_ms": round(lat[-1], 1),
        "mean_ms": round(statistics.fmean(lat), 1), "status_codes": codes,
    }


async def main() -> None:
    from app.main import create_app

    app = create_app()
    results = []
    async with app.router.lifespan_context(app):
        await asyncio.sleep(2)  # let background db initialisation finish
        transport = httpx.ASGITransport(app=app)
        headers = {"Authorization": f"Bearer {token()}"}
        async with httpx.AsyncClient(transport=transport, base_url="http://lt", headers=headers, timeout=60) as c:
            probe = await c.get("/api/v1/skus?limit=5")
            print("probe", probe.status_code, probe.text[:200])
            paths = sys.argv[1:] or ["/health", "/api/v1/skus?limit=50"]
            for path in paths:
                for conc in (10, 50, 100):
                    res = await run(c, path, conc, 15)
                    print(json.dumps(res))
                    results.append(res)
    print("RESULTS", json.dumps(results))


asyncio.run(main())
