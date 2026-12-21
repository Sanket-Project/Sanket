from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core import database


@pytest.mark.parametrize("env", ["production", "staging", "development"])
async def test_seed_reuses_only_the_development_pool(env, monkeypatch):
    db = MagicMock()
    db._settings = SimpleNamespace(is_development=env == "development")
    db.lookup_tenant = AsyncMock()
    db.session.return_value.__aenter__.return_value.scalar = AsyncMock(return_value=MagicMock())
    monkeypatch.setattr(database, "Database", lambda *_: pytest.fail("duplicate pool"))
    await database.seed_database_if_empty(db)
    assert db.lookup_tenant.await_count == int(env == "development")
    assert db.session.call_count == int(env == "development")
    db.close.assert_not_called()
