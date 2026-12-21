"""Tests for the Redis leader lease lock used to make background loops singleton.

These are pure-asyncio unit tests with an in-memory fake Redis — no Postgres
container needed, so they run fast and in isolation.
"""

from __future__ import annotations

import asyncio

import pytest

from app.core.distributed_lock import RedisLeaderLock, run_as_leader


class FakeRedis:
    """Minimal async Redis supporting the lock's SET NX / eval(CAS) usage."""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}

    async def set(self, key, value, nx=False, ex=None, px=None):
        if nx and key in self.store:
            return None
        self.store[key] = value
        return True

    async def eval(self, script, numkeys, *args):
        key = args[0]
        argv = args[1:]
        if "del" in script:  # release: compare-and-delete
            if self.store.get(key) == argv[0]:
                self.store.pop(key, None)
                return 1
            return 0
        if "pexpire" in script:  # renew: compare-and-extend
            return 1 if self.store.get(key) == argv[0] else 0
        return 0


async def test_noop_mode_always_wins_without_redis():
    lock = RedisLeaderLock(None, "x")
    assert await lock.acquire() is True
    assert lock.is_held is True
    await lock.release()
    assert lock.is_held is False


async def test_only_one_holder_at_a_time():
    redis = FakeRedis()
    a = RedisLeaderLock(redis, "singleton", ttl_s=30, renew_interval_s=5)
    b = RedisLeaderLock(redis, "singleton", ttl_s=30, renew_interval_s=5)

    assert await a.acquire() is True
    assert await b.acquire() is False  # a already holds it

    # After the holder releases, the other can take over.
    await a.release()
    assert await b.acquire() is True
    await b.release()


async def test_release_is_owner_checked():
    redis = FakeRedis()
    a = RedisLeaderLock(redis, "owned", ttl_s=30)
    b = RedisLeaderLock(redis, "owned", ttl_s=30)
    await a.acquire()
    # b never owned it; b.release() must not delete a's lease.
    await b.release()
    assert redis.store.get("sanket:leader:owned") == a._identity


async def test_renew_interval_clamped_below_ttl():
    lock = RedisLeaderLock(FakeRedis(), "z", ttl_s=10, renew_interval_s=20)
    assert lock._renew_interval_s < 10


async def test_run_as_leader_runs_guarded_work_then_can_be_cancelled():
    redis = FakeRedis()
    ran = asyncio.Event()

    async def work():
        ran.set()
        await asyncio.sleep(3600)  # hold leadership until cancelled

    task = asyncio.create_task(
        run_as_leader(redis, "job", work, ttl_s=30, renew_interval_s=5, retry_interval_s=0.1)
    )
    await asyncio.wait_for(ran.wait(), timeout=2)
    # The lease is held by the running leader.
    assert redis.store.get("sanket:leader:job") is not None
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    # Lease released on cancellation so a standby can take over.
    assert redis.store.get("sanket:leader:job") is None


async def test_redis_error_does_not_elect_a_leader():
    from unittest.mock import AsyncMock

    redis = AsyncMock()
    redis.set.side_effect = ConnectionError
    assert not await RedisLeaderLock(redis, "test").acquire()


@pytest.mark.parametrize("outage", [False, True])
async def test_lost_lease_cancels_guarded_work(outage):
    redis = FakeRedis()
    stopped = asyncio.Event()

    async def work():
        try:
            redis.store.clear()
            if outage:
                from unittest.mock import AsyncMock

                redis.eval = AsyncMock(side_effect=ConnectionError)
            await asyncio.sleep(20)
        finally:
            stopped.set()

    task = asyncio.create_task(run_as_leader(redis, "loop", work, ttl_s=1, renew_interval_s=0.02))
    try:
        await asyncio.wait_for(stopped.wait(), 1.5)
    finally:
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task


async def test_two_digest_workers_send_once(monkeypatch, make_tenant):
    from datetime import date
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    from app.config import get_settings
    from app.core.database import Database
    from app.workers import whatsapp_digest as worker

    tenant = await make_tenant()
    db = Database(get_settings())

    async def send(*args, **kwargs):
        await asyncio.sleep(0.2)
        return [SimpleNamespace(success=True)]

    monkeypatch.setattr(
        worker.digest_svc,
        "build_digest",
        AsyncMock(return_value=SimpleNamespace(is_empty=False, items=[])),
    )
    monkeypatch.setattr(worker.digest_svc, "render_text", lambda d: "test")
    monkeypatch.setattr(worker.wa, "get_provider", lambda *a: SimpleNamespace(name="test"))
    monkeypatch.setattr(worker.wa, "send_all", AsyncMock(side_effect=send))
    args = (db, None, tenant, SimpleNamespace(recipients=["test"]), date.today(), None)
    try:
        results = await asyncio.gather(
            worker._send_for_tenant(*args), worker._send_for_tenant(*args)
        )
        assert sum(results) == 1
        worker.wa.send_all.assert_awaited_once()
    finally:
        await db.close()
