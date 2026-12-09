"""Unit & async SQLAlchemy tests for `core/profile` (Owner: محمد خيري)."""

from __future__ import annotations

import os
from uuid import uuid4

import pytest
from langgraph.checkpoint.memory import MemorySaver

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

from core.contracts import (
    Bottleneck,
    BusinessProfileSnapshot,
    BusinessStage,
    CanonicalFactKey,
    CheckpointerFactoryProtocol,
    Currency,
    Fact,
    FactUnit,
    Locale,
    ProfileRepositoryProtocol,
    ProvenanceType,
)
from core.diagnostic import BilingualDiagnosticExtractor
from core.orchestrator import OrchestratorDependencies, RitaOrchestrator
from core.profile import (
    PostgresCheckpointerFactory,
    PostgresProfileRepository,
    VersionedProfileRepository,
    make_thread_id,
    normalize_async_database_url,
    normalize_psycopg_dsn,
)


def _sample_fact(
    business_id: str,
    key: str,
    value: float | str,
    unit: FactUnit = FactUnit.CURRENCY,
    currency: Currency | None = Currency.EGP,
    source_ref: str = "chat turn 1",
) -> Fact:
    return Fact(
        business_id=business_id,
        key=key,
        value=value,
        unit=unit,
        currency=currency if unit == FactUnit.CURRENCY else None,
        provenance_type=ProvenanceType.USER_DATA,
        source_ref=source_ref,
    )


def test_url_normalizers_and_thread_id_isolation() -> None:
    assert normalize_async_database_url("postgres://u:p@host:5432/db").startswith(
        "postgresql+asyncpg://"
    )
    assert normalize_async_database_url("postgresql://u:p@host:5432/db").startswith(
        "postgresql+asyncpg://"
    )
    assert normalize_psycopg_dsn("postgresql+asyncpg://u:p@host:5432/db") == (
        "postgresql://u:p@host:5432/db"
    )
    assert make_thread_id("biz_123", "sess_9") == "biz_123:sess_9"
    with pytest.raises(ValueError):
        make_thread_id("", "sess_9")


@pytest.mark.asyncio
async def test_versioned_inmemory_repo_is_idempotent_on_unchanged_facts() -> None:
    repo = VersionedProfileRepository()
    assert isinstance(repo, ProfileRepositoryProtocol)

    f1 = _sample_fact("biz_mem", "avg_order_value", 800.0)
    snap1 = await repo.upsert_facts("biz_mem", [f1])
    assert snap1.facts["avg_order_value"].version == 1

    # Re-upserting identical fact must NOT create a duplicate v2
    snap_same = await repo.upsert_facts("biz_mem", [f1])
    assert snap_same.facts["avg_order_value"].version == 1
    assert len(repo.get_fact_history("biz_mem", "avg_order_value")) == 1

    # Changing value MUST increment cleanly to v2
    snap2 = await repo.upsert_facts("biz_mem", [f1.model_copy(update={"value": 950.0})])
    assert snap2.facts["avg_order_value"].version == 2
    assert len(repo.get_fact_history("biz_mem", "avg_order_value")) == 2


@pytest.mark.asyncio
async def test_postgres_profile_repo_async_crud_versioning_and_tenant_isolation() -> None:
    repo = PostgresProfileRepository("sqlite+aiosqlite:///:memory:")
    assert isinstance(repo, ProfileRepositoryProtocol)
    await repo.init_schema()

    try:
        assert await repo.get_snapshot("missing_biz") is None

        # Save metadata + initial facts for Tenant A
        meta_a = BusinessProfileSnapshot(
            business_id="biz_a",
            name="Cairo Apparel",
            niche="ecommerce",
            locale=Locale.AR,
            currency=Currency.EGP,
            stage=BusinessStage.GROWTH,
            bottleneck=Bottleneck.HIGH_RETURN_RATE,
        )
        await repo.save_business_metadata(meta_a)

        f_aov_v1 = _sample_fact("biz_a", CanonicalFactKey.AVG_ORDER_VALUE.value, 850.0)
        f_ret_v1 = _sample_fact(
            "biz_a", CanonicalFactKey.COD_RETURN_RATE.value, 0.22, unit=FactUnit.RATIO
        )
        snap1 = await repo.upsert_facts("biz_a", [f_aov_v1, f_ret_v1])
        assert snap1.name == "Cairo Apparel"
        assert snap1.currency == Currency.EGP
        assert snap1.facts["avg_order_value"].version == 1
        assert snap1.facts["cod_return_rate"].value == pytest.approx(0.22)

        # Idempotent re-upsert does not inflate version
        snap_idem = await repo.upsert_facts("biz_a", [f_aov_v1])
        assert snap_idem.facts["avg_order_value"].version == 1

        # Updating AOV increments version to 2 while keeping full audit trail
        f_aov_v2 = _sample_fact(
            "biz_a",
            CanonicalFactKey.AVG_ORDER_VALUE.value,
            980.0,
            source_ref="chat turn 2",
        )
        snap2 = await repo.upsert_facts("biz_a", [f_aov_v2])
        assert snap2.facts["avg_order_value"].version == 2
        assert snap2.facts["avg_order_value"].value == 980.0

        history = await repo.get_fact_history("biz_a", "avg_order_value")
        assert [h.version for h in history] == [1, 2]
        assert [h.value for h in history] == [850.0, 980.0]

        # Tenant B is completely isolated from Tenant A
        await repo.upsert_facts(
            "biz_b",
            [
                _sample_fact(
                    "biz_b",
                    CanonicalFactKey.AVG_ORDER_VALUE.value,
                    120.0,
                    currency=Currency.USD,
                )
            ],
        )
        loaded_a = await repo.get_snapshot("biz_a")
        loaded_b = await repo.get_snapshot("biz_b")
        assert loaded_a is not None and loaded_b is not None
        assert loaded_a.facts["avg_order_value"].value == 980.0
        assert loaded_b.facts["avg_order_value"].value == 120.0
        assert "cod_return_rate" not in loaded_b.facts
    finally:
        await repo.aclose()


@pytest.mark.asyncio
async def test_checkpointer_factory_local_fallback_and_async_context() -> None:
    factory = PostgresCheckpointerFactory()
    assert isinstance(factory, CheckpointerFactoryProtocol)
    assert isinstance(factory.build_checkpointer(None), MemorySaver)

    async with factory.open_async_checkpointer(None) as cp:
        assert isinstance(cp, MemorySaver)


@pytest.mark.asyncio
async def test_postgres_repo_end_to_end_with_orchestrator_across_turns() -> None:
    repo = PostgresProfileRepository("sqlite+aiosqlite:///:memory:")
    await repo.init_schema()
    factory = PostgresCheckpointerFactory()

    try:
        async with factory.open_async_checkpointer(None) as checkpointer:
            orch = RitaOrchestrator(
                OrchestratorDependencies(
                    profile_repo=repo,
                    extractor=BilingualDiagnosticExtractor(),
                    checkpointer=checkpointer,
                )
            )
            profile = BusinessProfileSnapshot(
                business_id="biz_e2e_db",
                locale=Locale.AR,
                currency=Currency.EGP,
            )
            await repo.save_business_metadata(profile)

            thread_id = make_thread_id("biz_e2e_db", "sess_1")
            # Turn 1: partial facts -> persists facts & asks diagnostic questions
            await orch.run_turn(
                session_id=thread_id,
                user_message="متوسط الطلب 900 جنيه وتكلفة البضاعة 350 جنيه.",
                profile=profile,
                locale=Locale.AR,
            )
            mid_snap = await repo.get_snapshot("biz_e2e_db")
            assert mid_snap is not None
            assert mid_snap.facts["avg_order_value"].value == 900.0
            assert mid_snap.facts["avg_order_value"].version == 1

            # Turn 2: supply remaining facts -> hydrates persisted facts without inflating v1
            state2 = await orch.run_turn(
                session_id=thread_id,
                user_message="ميزانية الإعلانات 50 ألف، الشحن 60، المرتجعات 20%، عدد الطلبات 250.",
                profile=BusinessProfileSnapshot(
                    business_id="biz_e2e_db",
                    locale=Locale.AR,
                    currency=Currency.EGP,
                ),
                locale=Locale.AR,
            )
            assert state2["or_result"] is not None
            final_snap = await repo.get_snapshot("biz_e2e_db")
            assert final_snap is not None
            assert final_snap.facts["avg_order_value"].version == 1
            assert final_snap.facts["monthly_ad_budget"].value == 50_000.0
    finally:
        await repo.aclose()


@pytest.mark.skipif(
    not os.getenv("RITA_TEST_DATABASE_URL"),
    reason="Set RITA_TEST_DATABASE_URL (Supabase/Postgres URI) to run live Postgres test.",
)
@pytest.mark.asyncio
async def test_live_supabase_postgres_roundtrip() -> None:
    dsn = os.environ["RITA_TEST_DATABASE_URL"]
    repo = PostgresProfileRepository(dsn)
    await repo.init_schema()
    biz_id = f"test_live_{uuid4().hex[:8]}"
    try:
        snap = await repo.upsert_facts(
            biz_id,
            [_sample_fact(biz_id, CanonicalFactKey.MONTHLY_AD_BUDGET.value, 25_000.0)],
        )
        assert snap.facts["monthly_ad_budget"].version == 1
        loaded = await repo.get_snapshot(biz_id)
        assert loaded is not None
        assert loaded.facts["monthly_ad_budget"].value == 25_000.0
    finally:
        await repo.aclose()
