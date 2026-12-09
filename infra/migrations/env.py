"""Async Alembic migration environment for Rita (`infra/migrations/env.py`)."""

from __future__ import annotations

import asyncio
import os
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from core.profile.models import ProfileBase
from core.profile.repository import normalize_async_database_url

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = ProfileBase.metadata


def _resolve_url() -> str:
    raw = os.getenv("RITA_DATABASE_URL") or os.getenv("DATABASE_URL") or config.get_main_option(
        "sqlalchemy.url"
    )
    if not raw:
        raise RuntimeError(
            "Set `RITA_DATABASE_URL` (e.g. your Supabase PostgreSQL URI) before running Alembic."
        )
    return normalize_async_database_url(raw)


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode (emits SQL without connecting)."""
    context.configure(
        url=_resolve_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata)
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    url = _resolve_url()
    connect_args = {"statement_cache_size": 0} if url.startswith("postgresql+asyncpg") else {}
    connectable = async_engine_from_config(
        {"sqlalchemy.url": url},
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
        connect_args=connect_args,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
