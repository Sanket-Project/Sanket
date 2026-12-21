import asyncio
from unittest.mock import AsyncMock, MagicMock

from app.realtime.connection_manager import ConnectionManager


async def test_consumer_reconnects_and_drains():
    manager = ConnectionManager()
    client = MagicMock()
    client.aclose = AsyncMock()
    manager._redis = client
    channel = client.pubsub.return_value
    ready = asyncio.Event()

    async def subscribe(*args):
        if channel.psubscribe.await_count == 1:
            raise ConnectionError
        ready.set()
        await asyncio.sleep(10)

    channel.psubscribe = AsyncMock(side_effect=subscribe)
    channel.aclose = AsyncMock()
    task = asyncio.create_task(manager._consume_redis())
    manager._pubsub_task = task
    try:
        await asyncio.wait_for(ready.wait(), 2)
    finally:
        await manager.shutdown()
    assert task.done()
    client.aclose.assert_awaited_once()
    assert channel.aclose.await_count == 2
