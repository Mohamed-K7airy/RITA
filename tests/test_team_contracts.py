"""Contract-compliance & architectural boundary tests for all 5 AI Core team streams."""

from __future__ import annotations

import ast
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest

from core.contracts import (
    Bottleneck,
    BusinessProfileSnapshot,
    BusinessStage,
    CheckpointerFactoryProtocol,
    Currency,
    DataAnalyzerProtocol,
    DiagnosticExtractorProtocol,
    Fact,
    FactUnit,
    FinancialEngineProtocol,
    LLMGatewayProtocol,
    Locale,
    OptimizationSolverProtocol,
    PlaybookSelectorProtocol,
    ProfileRepositoryProtocol,
    ProvenanceType,
    ResearchBundle,
    ResearcherProtocol,
    ResearchFinding,
    TrustVerifierProtocol,
)
from core.data import SalesDataAnalyzer
from core.diagnostic import BilingualDiagnosticExtractor, get_next_diagnostic_questions
from core.engine import DeterministicFinancialEngine
from core.gateway import CostTracker, LiteLLMGateway, LLMCallMetric, scrub_pii
from core.optimization import BudgetAllocationSolver
from core.playbooks import RuleBasedPlaybookSelector, load_playbooks_from_dir
from core.profile import PostgresCheckpointerFactory, VersionedProfileRepository
from core.research import BackgroundResearcherAgent, NicheResearchCache
from core.trust import DeterministicTrustVerifier

REPO_ROOT = Path(__file__).resolve().parents[1]


def test_all_5_team_streams_conform_to_locked_protocols() -> None:
    # خيري: profile + gateway + diagnostic
    assert isinstance(VersionedProfileRepository(), ProfileRepositoryProtocol)
    assert isinstance(PostgresCheckpointerFactory(), CheckpointerFactoryProtocol)
    assert isinstance(LiteLLMGateway(), LLMGatewayProtocol)
    assert isinstance(BilingualDiagnosticExtractor(), DiagnosticExtractorProtocol)
    # سمعان: optimization
    assert isinstance(BudgetAllocationSolver(), OptimizationSolverProtocol)
    # جشوا: data + playbooks + researcher
    assert isinstance(SalesDataAnalyzer(), DataAnalyzerProtocol)
    assert isinstance(RuleBasedPlaybookSelector(), PlaybookSelectorProtocol)
    assert isinstance(BackgroundResearcherAgent(), ResearcherProtocol)
    # أمير: trust
    assert isinstance(DeterministicTrustVerifier(), TrustVerifierProtocol)
    # عمر حسين: engine
    assert isinstance(DeterministicFinancialEngine(), FinancialEngineProtocol)


@pytest.mark.asyncio
async def test_khairy_profile_versioning_cost_tracker_pii_and_questions() -> None:
    repo = VersionedProfileRepository()
    f1 = Fact(
        business_id="biz_k",
        key="avg_order_value",
        value=800.0,
        unit=FactUnit.CURRENCY,
        currency=Currency.EGP,
        provenance_type=ProvenanceType.USER_DATA,
        source_ref="chat turn 1",
    )
    snap1 = await repo.upsert_facts("biz_k", [f1])
    assert snap1.facts["avg_order_value"].version == 1
    snap2 = await repo.upsert_facts("biz_k", [f1.model_copy(update={"value": 920.0})])
    assert snap2.facts["avg_order_value"].version == 2
    assert len(repo.get_fact_history("biz_k", "avg_order_value")) == 2

    tracker = CostTracker()
    tracker.record(
        LLMCallMetric(
            model="gemini/gemini-2.5-flash",
            prompt_tokens=400,
            completion_tokens=150,
            estimated_cost_usd=0.0004,
            latency_ms=420.0,
        )
    )
    assert tracker.total_tokens == 550
    assert tracker.total_cost_usd == pytest.approx(0.0004)

    cleaned = scrub_pii("كلمني على 01012345678 أو ahmed@store.eg — الميزانية 50000 والطلب 850")
    assert "01012345678" not in cleaned
    assert "ahmed@store.eg" not in cleaned
    assert "50000" in cleaned

    qs = get_next_diagnostic_questions(["monthly_ad_budget", "avg_order_value"], Locale.AR)
    assert len(qs) == 2
    assert "ميزانية" in qs[0][1]


def test_joshua_data_analyzer_sku_margins_playbooks_and_research_cache() -> None:
    csv_bytes = (
        b"customer_name,phone,sku,qty,order_total,cogs,status\n"
        b"Mohamed Ali,01099887766,SKU_A,1,800,300,delivered\n"
        b"Sara Hassan,01122334455,SKU_A,1,800,300,delivered\n"
        b"Omar Tarek,01233445566,SKU_B,2,1000,250,returned\n"
        b"Mona Adel,01544556677,SKU_B,2,1000,250,delivered\n"
    )
    analyzer = SalesDataAnalyzer(default_currency=Currency.EGP)
    res = analyzer.analyze_sales_file(
        file_bytes=csv_bytes,
        filename="orders.csv",
        business_id="biz_csv",
        niche="ecommerce",
    )
    assert "customer_name" in res.pii_columns_dropped
    assert "phone" in res.pii_columns_dropped
    fact_map = {f.key: f.value for f in res.facts}
    assert fact_map["monthly_orders"] == 4
    assert fact_map["avg_order_value"] == 900.0
    assert fact_map["cod_return_rate"] == 0.25
    assert len(res.sku_margins) == 2
    assert res.sku_margins[0].sku == "SKU_A"
    assert res.sku_margins[0].contribution_margin_per_unit == 500.0
    assert len(res.matched_benchmarks) >= 1

    # Hard-filtered Playbook selector: missing `monthly_orders` -> blocked + follow-up questions
    selector = RuleBasedPlaybookSelector()
    incomplete_profile = BusinessProfileSnapshot(
        business_id="biz_pb",
        niche="ecommerce",
        stage=BusinessStage.GROWTH,
        bottleneck=Bottleneck.HIGH_RETURN_RATE,
    ).upsert_facts(
        [
            Fact(
                business_id="biz_pb",
                key="avg_order_value",
                value=900,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="test",
            ),
            Fact(
                business_id="biz_pb",
                key="cod_return_rate",
                value=0.22,
                unit=FactUnit.RATIO,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="test",
            ),
        ]
    )
    blocked_sel = selector.select(profile=incomplete_profile)
    assert "cod-whatsapp-confirmation" not in [pb.id for pb in blocked_sel.selected]
    assert "cod-whatsapp-confirmation" in blocked_sel.blocked_playbook_ids
    assert blocked_sel.missing_required_facts == ["monthly_orders"]
    assert len(blocked_sel.follow_up_questions) == 1

    # Niche Research Cache (non-blocking O(1) read)
    cache = NicheResearchCache()
    now = datetime.now(UTC)
    bundle = ResearchBundle(
        niche="ecommerce",
        market="EG",
        generated_at=now,
        expires_at=now + timedelta(days=2),
        sources_used=3,
        tokens_used=900,
        token_budget=5000,
        findings=[
            ResearchFinding(
                claim=f"Insight {i}",
                source_url=f"https://example.com/s{i}",
                source_title=f"Source {i}",
                source_date=date(2026, 10, 1),
            )
            for i in range(3)
        ],
    )
    cache.put(bundle)
    researcher = BackgroundResearcherAgent(cache=cache)
    cached = researcher.get_cached_bundle(niche="ecommerce", market="EG")
    assert cached is not None
    assert cached.bundle_id == bundle.bundle_id


def test_amir_trust_verifier_provenance_tags_and_critic_pass() -> None:
    verifier = DeterministicTrustVerifier()
    pool = {"or:optimal_objective": 4200.0, "profile:cod_return_rate": 0.22}

    ok_report = verifier.verify_text(
        response_text="صافي الربح الأمثل ٤٢٠٠ جنيه ونسبة المرتجعات 22%.",
        verified_number_pool=pool,
    )
    assert ok_report.passed is True
    assert ok_report.verified_numbers == 2
    assert ok_report.provenance_tags["4200"] == ProvenanceType.OPTIMIZED
    assert ok_report.provenance_tags["22%"] == ProvenanceType.USER_DATA

    bad_report = verifier.verify_text(
        response_text="صافي الربح الأمثل 9850 جنيه.",
        verified_number_pool=pool,
    )
    assert bad_report.passed is False
    assert bad_report.unverified_numbers == 1

    # Critic conflict check: recommends doubling ad budget while fulfilment capacity is binding
    critic_fail = verifier.verify_text(
        response_text="You should double your ad budget to reach 4200.",
        verified_number_pool=pool,
        binding_constraints=["monthly_fulfilment_capacity_orders"],
    )
    assert critic_fail.critic_passed is False
    assert critic_fail.passed is False


def test_all_yaml_playbooks_pass_strict_schema_validation() -> None:
    playbooks = load_playbooks_from_dir()
    assert len(playbooks) >= 1
    for pb in playbooks:
        assert Locale.EN in pb.locales
        assert Locale.AR in pb.locales
        assert len(pb.locales[Locale.EN].steps) == 3
        assert len(pb.locales[Locale.AR].steps) == 3


def test_strict_one_way_architecture_dag_no_reverse_imports() -> None:
    """Enforces that leaf/domain modules NEVER import from `core.orchestrator` or `apps`."""
    leaf_dirs = [
        REPO_ROOT / "core" / "contracts",
        REPO_ROOT / "core" / "engine",
        REPO_ROOT / "core" / "reports",
        REPO_ROOT / "core" / "profile",
        REPO_ROOT / "core" / "optimization",
        REPO_ROOT / "core" / "game_theory",
        REPO_ROOT / "core" / "gateway",
        REPO_ROOT / "core" / "diagnostic",
        REPO_ROOT / "core" / "trust",
        REPO_ROOT / "core" / "data",
        REPO_ROOT / "core" / "playbooks",
        REPO_ROOT / "core" / "research",
    ]
    forbidden_prefixes = ("core.orchestrator", "apps.")

    for directory in leaf_dirs:
        for py_file in directory.rglob("*.py"):
            tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    for alias in node.names:
                        assert not alias.name.startswith(forbidden_prefixes), (
                            f"Architecture violation in {py_file}: imports {alias.name}"
                        )
                elif isinstance(node, ast.ImportFrom) and node.module:
                    assert not node.module.startswith(forbidden_prefixes), (
                        f"Architecture violation in {py_file}: imports from {node.module}"
                    )
