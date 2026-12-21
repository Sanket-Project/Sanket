"""Explicit integration entrypoint for frontend/e2e/admin.spec.ts (Docker required)."""

import asyncio
import os
import secrets
import shutil
import socket
import subprocess
from pathlib import Path

import pytest
import uvicorn

from app.config import get_settings
from app.main import create_app
from tests.platform_fixtures import OPERATOR_PASSWORD

pytest_plugins = ["tests.platform_fixtures"]

FRONTEND = Path(__file__).resolve().parents[2] / "frontend"


@pytest.fixture(scope="module")
def walk_build(tmp_path_factory):
    out = tmp_path_factory.mktemp("console")
    subprocess.run(  # noqa: S603 - fixed local Vite CLI with pytest-owned output path
        [
            shutil.which("node"),
            "node_modules/vite/bin/vite.js",
            "build",
            "--config",
            "vite.config.ts",
            "--outDir",
            str(out),
            "--logLevel",
            "warn",
        ],
        cwd=FRONTEND,
        env=dict(os.environ, ADMIN_WALK="1"),
        check=True,
    )
    return str(out)


@pytest.mark.parametrize("mfa", [True, False])
async def test_admin_walk(platform_db, make_operator, seed_customer, monkeypatch, mfa, walk_build):
    customer = await seed_customer(skus=2, integration_status="error", signals=1)
    _, operator = await make_operator()
    _, unprivileged = await make_operator(None)
    monkeypatch.setenv("JWT_SECRET", os.environ.get("JWT_SECRET") or secrets.token_hex(32))
    monkeypatch.setenv("DATABASE_URL", platform_db._settings.database_url)
    monkeypatch.setenv("PLATFORM_DATABASE_URL", platform_db._settings.platform_database_url)
    monkeypatch.setenv("PLATFORM_ADMIN_REQUIRE_MFA", str(mfa))
    monkeypatch.setenv("WEBHOOK_RETRY_WORKER_ENABLED", "false")
    get_settings.cache_clear()
    host = "127.0.0.1"
    with socket.socket() as vite:
        vite.bind((host, 0))
        port = vite.getsockname()[1]
    server = uvicorn.Server(
        uvicorn.Config(create_app(), host=host, port=0, access_log=False, log_level="warning")
    )
    task = asyncio.create_task(server.serve())
    try:
        async with asyncio.timeout(30):
            while not server.started:
                if task.done():
                    await task
                    pytest.fail("API stopped during startup")
                await asyncio.sleep(0.1)
        api = server.servers[0].sockets[0].getsockname()[1]
        env = dict(
            os.environ,
            ADMIN_WALK="1",
            WALK_BUILD=walk_build,
            WALK_OPERATOR=operator,
            WALK_PASSWORD=OPERATOR_PASSWORD,
            WALK_UNPRIVILEGED=unprivileged,
            WALK_CUSTOMER=str(customer.tenant_id),
            WALK_NAME=customer.display_name,
            VITE_PROXY_TARGET=f"http://{host}:{api}",
            E2E_BASE_URL=f"http://{host}:{port}",
            E2E_SKIP_WEBSERVER="0",
        )
        proc = await asyncio.create_subprocess_exec(
            shutil.which("node"),
            "node_modules/@playwright/test/cli.js",
            "test",
            "e2e/admin.spec.ts",
            "--workers=1",
            "--grep" if mfa else "--grep-invert",
            "MFA gate",
            cwd=FRONTEND,
            env=env,
        )
        assert await proc.wait() == 0
    finally:
        server.should_exit = True
        await task
        get_settings.cache_clear()
