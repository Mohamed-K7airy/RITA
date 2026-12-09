"""Living Business Profile Repository (`core/profile/repository.py` — Owner: خيري).

Implements `ProfileRepositoryProtocol` with strict Fact provenance, monotonic
append-only versioning, PostgreSQL/Supabase RLS tenant isolation, and zero
dependency on `core/orchestrator` (strict one-way DAG).
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from core.contracts.common import (
    Bottleneck,
    BusinessStage,
    Currency,
    FactUnit,
    Locale,
    ProvenanceType,
)
from core.contracts.facts import BusinessProfileSnapshot, Fact
from core.profile.models import BusinessFactORM, BusinessORM, ProfileBase


def _facts_semantically_equal(existing: Fact, incoming: Fact) -> bool:
    """Return True if an incoming fact carries the exact same value/unit/provenance."""
    if isinstance(existing.value, (int, float)) and isinstance(incoming.value, (int, float)):
        same_val = abs(float(existing.value) - float(incoming.value)) <= 1e-9
    else:
        same_val = existing.value == incoming.value
    return (
        same_val
        and existing.unit == incoming.unit
        and existing.provenance_type == incoming.provenance_type
        and existing.source_ref == incoming.source_ref
    )


def normalize_async_database_url(database_url: str) -> str:
    """Ensure Postgres/Supabase URLs use the asyncpg driver for SQLAlchemy 2.0 Async."""
    if database_url.startswith("postgres://"):
        return "postgresql+asyncpg://" + database_url[len("postgres://") :]
    if database_url.startswith("postgresql://"):
        return "postgresql+asyncpg://" + database_url[len("postgresql://") :]
    return database_url


def _orm_to_fact(row: BusinessFactORM) -> Fact:
    val: float | int | str = (
        float(row.value_num) if row.value_num is not None else (row.value_text or "")
    )
    return Fact(
        fact_id=row.fact_id,
        business_id=row.business_id,
        key=row.key,
        value=val,
        unit=FactUnit(row.unit),
        currency=Currency(row.currency) if row.currency else None,
        provenance_type=ProvenanceType(row.provenance_type),
        source_ref=row.source_ref,
        confidence=float(row.confidence),
        as_of=row.as_of,
        version=int(row.version),
    )


class VersionedProfileRepository:
    """In-memory versioned `ProfileRepositoryProtocol` implementation (dev/test baseline).

    Maintains full append-only Fact history per `(business_id, key)` so every stored
    number has an auditable `source_ref`, `provenance_type`, and monotonic `version`.
    Unchanged facts are treated idempotently to prevent spurious version inflation.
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
        changed: list[Fact] = []
        for fact in facts:
            prev = existing.facts.get(fact.key)
            if prev is not None and _facts_semantically_equal(prev, fact):
                continue
            changed.append(fact)

        if not changed:
            self._snapshots[business_id] = existing
            return existing

        updated = existing.upsert_facts(changed)
        self._snapshots[business_id] = updated

        hist = self._history.setdefault(business_id, [])
        for fact in changed:
            hist.append(updated.facts[fact.key])
        return updated

    def get_fact_history(self, business_id: str, key: str | None = None) -> list[Fact]:
        """Return full version audit trail for a business (optionally filtered by key)."""
        items = self._history.get(business_id, [])
        if key is None:
            return list(items)
        return [f for f in items if f.key == key]


class PostgresProfileRepository:
    """Production PostgreSQL / Supabase Async repository implementing `ProfileRepositoryProtocol`.

    Supports:
      - Supabase PgBouncer transaction pooling (`statement_cache_size=0` on asyncpg).
      - PostgreSQL Row-Level Security (RLS) via `SET LOCAL app.current_business_id`.
      - Append-only monotonic `(business_id, key, version)` audit trail with idempotent upserts.
    """

    def __init__(
        self,
        database_url: str,
        *,
        engine: AsyncEngine | None = None,
        echo: bool = False,
    ) -> None:
        self.database_url = normalize_async_database_url(database_url)
        self._is_postgres = self.database_url.startswith("postgresql")
        if engine is not None:
            self._engine = engine
        else:
            connect_args: dict[str, Any] = {}
            if self.database_url.startswith("postgresql+asyncpg"):
                # Required for Supabase PgBouncer / transaction pooler compatibility
                connect_args["statement_cache_size"] = 0
            self._engine = create_async_engine(
                self.database_url,
                echo=echo,
                pool_pre_ping=True,
                connect_args=connect_args,
            )
        self._session_factory: async_sessionmaker[AsyncSession] = async_sessionmaker(
            self._engine,
            expire_on_commit=False,
        )

    async def init_schema(self) -> None:
        """Create ORM tables if they do not exist (for local dev / automated tests)."""
        async with self._engine.begin() as conn:
            await conn.run_sync(ProfileBase.metadata.create_all)

    async def aclose(self) -> None:
        """Dispose the underlying async database connection pool cleanly."""
        await self._engine.dispose()

    async def _apply_rls_context(self, session: AsyncSession, business_id: str) -> None:
        """Set PostgreSQL transaction-local tenant variable for RLS policies."""
        if self._is_postgres:
            await session.execute(
                text("SELECT set_config('app.current_business_id', :bid, true)"),
                {"bid": business_id},
            )

    async def save_business_metadata(self, snapshot: BusinessProfileSnapshot) -> None:
        """Upsert core business metadata (`name`, `niche`, `locale`, `currency`, `stage`)."""
        async with self._session_factory() as session, session.begin():
            await self._apply_rls_context(session, snapshot.business_id)
            biz = await session.get(BusinessORM, snapshot.business_id)
            if biz is None:
                biz = BusinessORM(
                    business_id=snapshot.business_id,
                    name=snapshot.name,
                    niche=snapshot.niche,
                    locale=snapshot.locale.value,
                    currency=snapshot.currency.value,
                    stage=snapshot.stage.value,
                    bottleneck=snapshot.bottleneck.value,
                )
                session.add(biz)
            else:
                biz.name = snapshot.name
                biz.niche = snapshot.niche
                biz.locale = snapshot.locale.value
                biz.currency = snapshot.currency.value
                biz.stage = snapshot.stage.value
                biz.bottleneck = snapshot.bottleneck.value
                biz.updated_at = datetime.now(UTC)

    async def _load_latest_facts(
        self,
        session: AsyncSession,
        business_id: str,
    ) -> dict[str, Fact]:
        """Load the latest version row for every canonical key of `business_id`."""
        subq = (
            select(
                BusinessFactORM.key,
                func.max(BusinessFactORM.version).label("max_ver"),
            )
            .where(BusinessFactORM.business_id == business_id)
            .group_by(BusinessFactORM.key)
            .subquery()
        )
        stmt = select(BusinessFactORM).join(
            subq,
            (BusinessFactORM.key == subq.c.key)
            & (BusinessFactORM.version == subq.c.max_ver)
            & (BusinessFactORM.business_id == business_id),
        )
        rows = (await session.execute(stmt)).scalars().all()
        return {row.key: _orm_to_fact(row) for row in rows}

    async def get_snapshot(self, business_id: str) -> BusinessProfileSnapshot | None:
        async with self._session_factory() as session, session.begin():
            await self._apply_rls_context(session, business_id)
            biz = await session.get(BusinessORM, business_id)
            if biz is None:
                return None
            latest_facts = await self._load_latest_facts(session, business_id)
            return BusinessProfileSnapshot(
                business_id=biz.business_id,
                name=biz.name,
                niche=biz.niche,
                locale=Locale(biz.locale),
                currency=Currency(biz.currency),
                stage=BusinessStage(biz.stage),
                bottleneck=Bottleneck(biz.bottleneck),
                facts=latest_facts,
            )

    async def upsert_facts(
        self,
        business_id: str,
        facts: list[Fact],
    ) -> BusinessProfileSnapshot:
        async with self._session_factory() as session, session.begin():
            await self._apply_rls_context(session, business_id)

            biz = await session.get(BusinessORM, business_id)
            if biz is None:
                default_currency = next(
                    (f.currency.value for f in facts if f.currency is not None),
                    Currency.USD.value,
                )
                biz = BusinessORM(
                    business_id=business_id,
                    currency=default_currency,
                )
                session.add(biz)
                await session.flush()

            latest_facts = await self._load_latest_facts(session, business_id)

            for incoming in facts:
                prev = latest_facts.get(incoming.key)
                if prev is not None and _facts_semantically_equal(prev, incoming):
                    continue

                next_version = (prev.version + 1) if prev is not None else max(1, incoming.version)
                resolved_currency = (
                    incoming.currency
                    if incoming.currency is not None
                    else (Currency(biz.currency) if incoming.unit == FactUnit.CURRENCY else None)
                )
                is_numeric = isinstance(incoming.value, (int, float))
                row = BusinessFactORM(
                    fact_id=incoming.fact_id,
                    business_id=business_id,
                    key=incoming.key,
                    value_num=float(incoming.value) if is_numeric else None,
                    value_text=None if is_numeric else str(incoming.value),
                    unit=incoming.unit.value,
                    currency=resolved_currency.value if resolved_currency else None,
                    provenance_type=incoming.provenance_type.value,
                    source_ref=incoming.source_ref,
                    confidence=float(incoming.confidence),
                    as_of=incoming.as_of,
                    version=next_version,
                )
                session.add(row)
                latest_facts[incoming.key] = incoming.model_copy(
                    update={
                        "business_id": business_id,
                        "version": next_version,
                        "currency": resolved_currency,
                    }
                )

            return BusinessProfileSnapshot(
                business_id=biz.business_id,
                name=biz.name,
                niche=biz.niche,
                locale=Locale(biz.locale),
                currency=Currency(biz.currency),
                stage=BusinessStage(biz.stage),
                bottleneck=Bottleneck(biz.bottleneck),
                facts=latest_facts,
            )

    async def get_fact_history(
        self,
        business_id: str,
        key: str | None = None,
    ) -> list[Fact]:
        """Return chronological append-only Fact audit trail from PostgreSQL."""
        async with self._session_factory() as session, session.begin():
            await self._apply_rls_context(session, business_id)
            stmt = select(BusinessFactORM).where(BusinessFactORM.business_id == business_id)
            if key is not None:
                stmt = stmt.where(BusinessFactORM.key == key)
            stmt = stmt.order_by(BusinessFactORM.version.asc(), BusinessFactORM.id.asc())
            rows = (await session.execute(stmt)).scalars().all()
            return [_orm_to_fact(r) for r in rows]
