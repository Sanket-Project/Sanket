"""Benchmark authenticated GET /buying-sheet; never benchmark an empty state."""

import argparse
import asyncio
import json
import math
import os
import time
from pathlib import Path

import httpx


def percentile95(values):
    return sorted(values)[math.ceil(len(values) * 0.95) - 1]


async def measure(client, samples):
    durations = []
    for _ in range(samples):
        start = time.perf_counter()
        response = await client.get("/buying-sheet")
        response.raise_for_status()
        data = response.json()
        if data["state"] != "ready":
            raise ValueError(f"Buying sheet must be ready, got {data['state']}")
        durations.append(time.perf_counter() - start)
    p95 = percentile95(durations)
    return {
        "samples": samples,
        "p95_seconds": p95,
        "target_seconds": 3,
        "meets_target": p95 < 3,
        "seconds": durations,
        "coverage": data["coverage"],
        "forecast_run_id": data["forecast_run_id"],
    }


async def main(args):
    async with httpx.AsyncClient(base_url=args.base_url, timeout=120) as client:
        if args.credentials:
            credentials = json.loads(Path(args.credentials).read_text())
            response = await client.post(
                "/auth/dev-login",
                json={
                    "tenant_slug": "swecha-demo",
                    "email": credentials["email"],
                    "password": credentials["password"],
                },
            )
            response.raise_for_status()
            token = response.json()["access_token"]
        else:
            token = os.environ["BUYING_SHEET_TOKEN"]
        client.headers["Authorization"] = f"Bearer {token}"
        result = await measure(client, args.samples)
        output = json.dumps(result, indent=2)
        print(output)
        if args.output:
            Path(args.output).write_text(output, encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8010/api/v1")
    parser.add_argument("--samples", type=int, default=30)
    parser.add_argument(
        "--credentials", help="Local demo credentials JSON; otherwise uses BUYING_SHEET_TOKEN"
    )
    parser.add_argument("--output")
    args = parser.parse_args()
    if args.samples < 20:
        parser.error("Use at least 20 samples for p95.")
    asyncio.run(main(args))
