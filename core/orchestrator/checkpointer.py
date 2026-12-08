"""LangGraph State Persistence Hook (`core/orchestrator/checkpointer.py`).

Owner: يوسف مصطفى (`core/orchestrator`), wired to خيري's `core/profile/checkpointer.py`.
Uses Postgres Checkpointer in staging/production when `postgres_dsn` is configured,
and falls back cleanly to LangGraph `MemorySaver` in local dev & automated tests.
"""

from __future__ import annotations

from typing import Any

from langgraph.checkpoint.memory import MemorySaver

from core.contracts.protocols import CheckpointerFactoryProtocol


def create_orchestrator_checkpointer(
    *,
    postgres_dsn: str | None = None,
    factory: CheckpointerFactoryProtocol | None = None,
) -> Any:
    """Resolve the LangGraph checkpointer for session state persistence."""
    if factory is not None:
        return factory.build_checkpointer(postgres_dsn=postgres_dsn)
    if postgres_dsn:
        try:
            from langgraph.checkpoint.postgres import (
                PostgresSaver,  # type: ignore[import-not-found]
            )

            return PostgresSaver.from_conn_string(postgres_dsn)
        except ImportError as exc:
            raise RuntimeError(
                "postgres_dsn was provided, but `langgraph-checkpoint-postgres` is not installed. "
                "Install it or wire `core.profile.PostgresCheckpointerFactory`."
            ) from exc
    return MemorySaver()
