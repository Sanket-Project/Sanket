"""A process-local pool shared by inference, training and signal readers."""

import os
from functools import lru_cache

from sqlalchemy import Engine, create_engine

from sanket_ml.config import MLSettings


def ml_engine(settings: MLSettings) -> Engine:
    return _pool(
        os.getpid(), settings.database_url, settings.db_pool_size, settings.db_max_overflow
    )


@lru_cache(maxsize=4)
def _pool(pid: int, url: str, size: int, overflow: int) -> Engine:
    # Key on pid as well so a fork cannot reuse a parent connection.
    return create_engine(
        url,
        pool_size=size,
        max_overflow=overflow,
        pool_pre_ping=True,
        pool_recycle=1800,
        connect_args={
            "options": "-c statement_timeout=120000 -c idle_in_transaction_session_timeout=300000"
        },
    )
