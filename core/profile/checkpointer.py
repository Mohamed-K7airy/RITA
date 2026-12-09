"""LangGraph Postgres Checkpointer Factory (`core/profile/checkpointer.py` — Owner: خيري).

Implements `CheckpointerFactoryProtocol` consumed by `core/orchestrator`.
Supports:
  - `MemorySaver` automatically when `postgres_dsn` is omitted (local dev & unit tests).
  - `AsyncPostgresSaver` + `AsyncConnectionPool` (with `prepare_threshold=0` for Supabase
    PgBouncer compatibility) in staging/production so LangGraph sessions survive restarts.
  - Strict tenant thread isolation via `make_thread_id(business_id, session_id)`.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from langgraph.checkpoint.memory import MemorySaver


def make_thread_id(business_id: str, session_id: str) -> str:
    """Build a tenant-isolated LangGraph thread_id keyed by `(business_id, session_id)`."""
    biz = business_id.strip()
    sess = session_id.strip()
    if not biz or not sess:
        raise ValueError("Both business_id and session_id must be non-empty.")
    return f"{biz}:{sess}"


def normalize_psycopg_dsn(postgres_dsn: str) -> str:
    """Convert SQLAlchemy-style Postgres URLs to a clean psycopg3 DSN."""
    for prefix in ("postgresql+asyncpg://", "postgresql+psycopg://", "postgres://"):
        if postgres_dsn.startswith(prefix):
            return "postgresql://" + postgres_dsn[len(prefix) :]
    return postgres_dsn


class PostgresCheckpointerFactory:
    """Builds LangGraph checkpointers (AsyncPostgresSaver in prod, MemorySaver locally)."""

    def __init__(
        self,
        *,
        max_pool_size: int = 10,
        min_pool_size: int = 1,
        auto_setup: bool = True,
    ) -> None:
        self.max_pool_size = max_pool_size
        self.min_pool_size = min_pool_size
        self.auto_setup = auto_setup

    def build_checkpointer(self, postgres_dsn: str | None = None) -> Any:
        """Synchronous factory method satisfying `CheckpointerFactoryProtocol`.

        Returns `MemorySaver()` when `postgres_dsn` is None. For async FastAPI/LangGraph
        production servers, prefer `async with factory.open_async_checkpointer(dsn)` so the
        underlying `AsyncConnectionPool` is cleanly initialized and closed on shutdown.
        """
        if not postgres_dsn:
            return MemorySaver()

        dsn = normalize_psycopg_dsn(postgres_dsn)
        try:
            from langgraph.checkpoint.postgres import (
                PostgresSaver,  # type: ignore[import-not-found]
            )
            from psycopg_pool import ConnectionPool  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "Install `langgraph-checkpoint-postgres` and `psycopg[binary,pool]` "
                "to enable Postgres LangGraph state persistence."
            ) from exc

        pool = ConnectionPool(
            conninfo=dsn,
            min_size=self.min_pool_size,
            max_size=self.max_pool_size,
            kwargs={"autocommit": True, "prepare_threshold": 0},
        )
        saver = PostgresSaver(pool)
        if self.auto_setup:
            saver.setup()
        return saver

    @asynccontextmanager
    async def open_async_checkpointer(
        self,
        postgres_dsn: str | None = None,
    ) -> AsyncIterator[Any]:
        """Async lifecycle manager yielding `AsyncPostgresSaver` (or `MemorySaver` locally).

        Example (FastAPI lifespan):
            ```python
            async with factory.open_async_checkpointer(dsn) as checkpointer:
                orch = RitaOrchestrator(OrchestratorDependencies(checkpointer=checkpointer))
                yield
            ```
        """
        if not postgres_dsn:
            yield MemorySaver()
            return

        dsn = normalize_psycopg_dsn(postgres_dsn)
        try:
            from langgraph.checkpoint.postgres.aio import (
                AsyncPostgresSaver,  # type: ignore[import-not-found]
            )
            from psycopg_pool import AsyncConnectionPool  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "Install `langgraph-checkpoint-postgres` and `psycopg[binary,pool]` "
                "to enable async Postgres LangGraph state persistence."
            ) from exc

        async with AsyncConnectionPool(
            conninfo=dsn,
            min_size=self.min_pool_size,
            max_size=self.max_pool_size,
            kwargs={"autocommit": True, "prepare_threshold": 0},
        ) as pool:
            saver = AsyncPostgresSaver(pool)
            if self.auto_setup:
                await saver.setup()
            yield saver
