"""Baseline migration — applies sql/001_extensions.sql + 002_schema.sql + 003_rls_policies.sql

Future migrations should use op.add_column / op.create_table directly; this
revision exists so that fresh databases can be brought up entirely via Alembic
(`alembic upgrade head`) without requiring operators to run raw .sql files.

Revision ID: 0001
Revises:
Create Date: 2026-05-25
"""

from __future__ import annotations

from pathlib import Path
from typing import Sequence, Union

from alembic import op

revision: str = "0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SQL_DIR = Path(__file__).resolve().parents[2] / "sql"


def _exec_file(name: str) -> None:
    path = SQL_DIR / name
    if not path.exists():
        raise FileNotFoundError(f"SQL file not found: {path}")
    sql = path.read_text(encoding="utf-8")
    # Each .sql file is one transaction unit; split is unnecessary because
    # op.execute hands the whole string to the driver which can parse multiple
    # statements when using SQLAlchemy's text() under asyncpg.
    op.execute(sql)


def upgrade() -> None:
    _exec_file("001_extensions.sql")
    _exec_file("002_schema.sql")
    _exec_file("003_rls_policies.sql")
    # Seed data is run separately so prod environments can opt-out.
    # _exec_file("004_seed.sql")


def downgrade() -> None:
    op.execute(
        """
        DO $$ DECLARE r RECORD;
        BEGIN
            FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public')
            LOOP
                EXECUTE 'DROP TABLE IF EXISTS public.' || quote_ident(r.tablename) || ' CASCADE';
            END LOOP;
            FOR r IN (SELECT typname FROM pg_type WHERE typnamespace =
                      (SELECT oid FROM pg_namespace WHERE nspname='public') AND typtype = 'e')
            LOOP
                EXECUTE 'DROP TYPE IF EXISTS public.' || quote_ident(r.typname) || ' CASCADE';
            END LOOP;
        END $$;
        """
    )
