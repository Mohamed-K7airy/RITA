"""LangGraph Postgres Checkpointer Factory (`core/profile/checkpointer.py` — Owner: خيري).

Implements `CheckpointerFactoryProtocol` consumed by `core/orchestrator`.
"""

from __future__ import annotations

from typing import Any

from langgraph.checkpoint.memory import MemorySaver


class PostgresCheckpointerFactory:
    """Builds LangGraph checkpointer (Postgres in staging/prod, MemorySaver locally).

    TODO (خيري):
        1. Install & configure `langgraph-checkpoint-postgres` + `psycopg[binary,pool]`.
        2. Manage async connection pool lifecycle cleanly (`AsyncPostgresSaver`) and run
           `.setup()` on startup / Alembic migration.
        3. Support thread isolation keyed by `(business_id, session_id)`.
    """

    def build_checkpointer(self, postgres_dsn: str | None = None) -> Any:
        if not postgres_dsn:
            return MemorySaver()
        try:
            from langgraph.checkpoint.postgres import (
                PostgresSaver,  # type: ignore[import-not-found]
            )

            return PostgresSaver.from_conn_string(postgres_dsn)
        except ImportError as exc:
            raise RuntimeError(
                "Install `langgraph-checkpoint-postgres` and `psycopg` to enable Postgres state."
            ) from exc
