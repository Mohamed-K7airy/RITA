"""Living Business Profile Repository (`core/profile/repository.py` — Owner: خيري).

Implements `ProfileRepositoryProtocol` with strict Fact provenance & version history.
Zero dependency on `core/orchestrator` (one-way DAG).
"""

from __future__ import annotations

from core.contracts.facts import BusinessProfileSnapshot, Fact


class VersionedProfileRepository:
    """In-memory versioned `ProfileRepositoryProtocol` implementation (dev/test baseline).

    Maintains full append-only Fact history per `(business_id, key)` so every stored
    number has an auditable `source_ref`, `provenance_type`, and monotonic `version`.
    """

    def __init__(self) -> None:
        self._snapshots: dict[str, BusinessProfileSnapshot] = {}
        self._history: dict[str, list[Fact]] = {}

    async def get_snapshot(self, business_id: str) -> BusinessProfileSnapshot | None:
        return self._snapshots.get(business_id)

    async def upsert_facts(
        self,
        business_id: str,
        facts: list[Fact],
    ) -> BusinessProfileSnapshot:
        existing = self._snapshots.get(business_id) or BusinessProfileSnapshot(
            business_id=business_id
        )
        updated = existing.upsert_facts(facts)
        self._snapshots[business_id] = updated

        hist = self._history.setdefault(business_id, [])
        for fact in facts:
            hist.append(updated.facts[fact.key])
        return updated

    def get_fact_history(self, business_id: str, key: str | None = None) -> list[Fact]:
        """Return full version audit trail for a business (optionally filtered by key)."""
        items = self._history.get(business_id, [])
        if key is None:
            return list(items)
        return [f for f in items if f.key == key]


class PostgresProfileRepository:
    """Production Postgres/SQLAlchemy 2.0 Async repository (TODO: خيري).

    TODO (خيري):
        1. Define SQLAlchemy 2.0 ORM tables (`businesses`, `business_facts` with
           append-only `(business_id, key, version)` unique index + Alembic migration).
        2. Enforce PostgreSQL Row-Level Security (RLS) by `business_id` / tenant ID.
        3. Implement `get_snapshot` (latest version per canonical key) and `upsert_facts`
           (atomic version increment + provenance persistence).
    """

    def __init__(self, database_url: str) -> None:
        self.database_url = database_url

    async def get_snapshot(self, business_id: str) -> BusinessProfileSnapshot | None:
        _ = business_id
        raise NotImplementedError(
            "TODO (خيري): implement SQLAlchemy 2.0 Async get_snapshot against PostgreSQL."
        )

    async def upsert_facts(
        self,
        business_id: str,
        facts: list[Fact],
    ) -> BusinessProfileSnapshot:
        _ = (business_id, facts)
        raise NotImplementedError(
            "TODO (خيري): implement atomic versioned upsert_facts against PostgreSQL."
        )
