"""FastAPI AI Core Service, OR Bridge v1, Trust Shorthand & Research Tool Tests."""

from __future__ import annotations

import json
import time
from typing import Any

import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from apps.api.or_bridge import OR_CONTRACT_VERSION, compute_or_signature
from core.contracts.common import Bottleneck, BusinessStage, Currency, Locale
from core.contracts.facts import BusinessProfileSnapshot, Fact, FactUnit, ProvenanceType
from core.contracts.playbooks_and_trust import EvidenceStatus
from core.contracts.research import ResearchRequest
from core.diagnostic import BilingualDiagnosticExtractor
from core.engine import DeterministicFinancialEngine
from core.optimization.registry import OptimizationRegistry
from core.orchestrator.agent.memory import AgentMemory
from core.orchestrator.agent.slots import NumberSlotRegistry
from core.orchestrator.agent.tools.base import ToolExecutionContext
from core.orchestrator.agent.tools.knowledge_tools import (
    GetMarketResearchArgs,
    GetMarketResearchTool,
)
from core.orchestrator.factory import build_offline_orchestrator
from core.playbooks import RuleBasedPlaybookSelector
from core.profile import VersionedProfileRepository
from core.research import BackgroundResearcherAgent
from core.trust import DeterministicTrustVerifier

TEST_TOKEN = "test-or-service-token"
TEST_HMAC = "test-or-hmac-secret-at-least-32-chars"


def _signed_headers(payload: dict[str, Any], *, timestamp: str | None = None) -> dict[str, str]:
    raw_body = json.dumps(payload).encode("utf-8")
    ts = timestamp or str(int(time.time()))
    sig = compute_or_signature(timestamp=ts, raw_body=raw_body, secret=TEST_HMAC)
    return {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {TEST_TOKEN}",
        "X-Timestamp": ts,
        "X-Signature": sig,
    }


def _make_client() -> TestClient:
    app = create_app(
        orchestrator=build_offline_orchestrator(),
        service_token=TEST_TOKEN,
        hmac_secret=TEST_HMAC,
    )
    return TestClient(app)


def test_health_and_capabilities_endpoints() -> None:
    client = _make_client()

    health = client.get("/health")
    assert health.status_code == 200
    hdata = health.json()
    assert hdata["status"] == "ok"
    assert set(hdata["models"]) == {
        "budget_allocation",
        "pricing_product_mix",
        "inventory_cashflow",
        "sales_capacity",
    }

    # Missing bearer token rejected
    unauth = client.get("/v1/capabilities")
    assert unauth.status_code == 401

    caps = client.get("/v1/capabilities", headers={"Authorization": f"Bearer {TEST_TOKEN}"})
    assert caps.status_code == 200
    cdata = caps.json()
    assert cdata["contractVersion"] == OR_CONTRACT_VERSION
    assert len(cdata["models"]) == 4


def test_or_bridge_rejects_bad_or_expired_hmac() -> None:
    client = _make_client()
    payload = {
        "contractVersion": OR_CONTRACT_VERSION,
        "requestId": "req-auth-01",
        "model": "sales_capacity",
        "inputs": {"maxCapacityHours": "40", "channels": []},
    }
    raw = json.dumps(payload).encode("utf-8")

    # Bad signature
    bad_headers = _signed_headers(payload)
    bad_headers["X-Signature"] = "0" * 64
    res_bad = client.post("/v1/optimize", content=raw, headers=bad_headers)
    assert res_bad.status_code == 401

    # Expired timestamp (> 60s skew)
    old_headers = _signed_headers(payload, timestamp=str(int(time.time()) - 300))
    res_old = client.post("/v1/optimize", content=raw, headers=old_headers)
    assert res_old.status_code == 401


def test_or_bridge_solves_all_four_models_with_v1_contract() -> None:
    client = _make_client()

    # 1. Budget Allocation
    budget_payload = {
        "contractVersion": OR_CONTRACT_VERSION,
        "requestId": "req-budget-001",
        "model": "budget_allocation",
        "inputs": {
            "totalBudget": "10000.00",
            "channels": [
                {
                    "channelKey": "meta_retargeting",
                    "currentSpend": "3000.00",
                    "minSpend": "1000.00",
                    "maxSpend": "6000.00",
                    "segments": [
                        {"upTo": "4000.00", "marginalReturn": "4.5"},
                        {"upTo": "6000.00", "marginalReturn": "3.0"},
                    ],
                },
                {
                    "channelKey": "meta_acquisition",
                    "currentSpend": "7000.00",
                    "minSpend": "2000.00",
                    "maxSpend": "8000.00",
                    "segments": [
                        {"upTo": "4000.00", "marginalReturn": "2.8"},
                        {"upTo": "8000.00", "marginalReturn": "1.4"},
                    ],
                },
            ],
        },
        "options": {"timeLimitMs": 1500, "returnShadowPrices": True, "relaxIfInfeasible": True},
    }
    r1 = client.post(
        "/v1/optimize",
        content=json.dumps(budget_payload).encode("utf-8"),
        headers=_signed_headers(budget_payload),
    )
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["status"] == "OPTIMAL"
    assert d1["requestId"] == "req-budget-001"
    assert len(d1["solution"]["allocations"]) == 2
    assert float(d1["solution"]["totalAllocated"]) <= 10000.01

    # 2. Inventory & Cashflow
    inv_payload = {
        "contractVersion": OR_CONTRACT_VERSION,
        "requestId": "req-inv-001",
        "model": "inventory_cashflow",
        "inputs": {
            "availableWorkingCapital": "25000.00",
            "skus": [
                {
                    "sku": "SKU-001",
                    "unitCost": "100.00",
                    "unitMargin": "80.00",
                    "onHand": 20,
                    "supplierMoq": 50,
                    "maxDemandUnits": 200,
                }
            ],
        },
    }
    r2 = client.post(
        "/v1/optimize",
        content=json.dumps(inv_payload).encode("utf-8"),
        headers=_signed_headers(inv_payload),
    )
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["status"] == "OPTIMAL"
    assert d2["solution"]["orders"][0]["orderQty"] >= 50
    assert float(d2["solution"]["totalOrderCost"]) <= 25000.01

    # 3. Pricing & Product Mix
    pricing_payload = {
        "contractVersion": OR_CONTRACT_VERSION,
        "requestId": "req-price-001",
        "model": "pricing_product_mix",
        "inputs": {
            "skus": [
                {
                    "sku": "DRESS-01",
                    "currentPrice": "500.00",
                    "unitCost": "200.00",
                    "expectedReturnRate": "0.15",
                    "minPrice": "400.00",
                    "maxPrice": "650.00",
                }
            ]
        },
    }
    r3 = client.post(
        "/v1/optimize",
        content=json.dumps(pricing_payload).encode("utf-8"),
        headers=_signed_headers(pricing_payload),
    )
    assert r3.status_code == 200
    d3 = r3.json()
    assert d3["status"] == "OPTIMAL"
    rec_price = float(d3["solution"]["items"][0]["recommendedPrice"])
    assert 400.0 <= rec_price <= 650.0

    # 4. Sales Capacity
    sales_payload = {
        "contractVersion": OR_CONTRACT_VERSION,
        "requestId": "req-sales-001",
        "model": "sales_capacity",
        "inputs": {
            "maxCapacityHours": "40.00",
            "channels": [
                {
                    "taskId": "whatsapp_cod",
                    "currentHours": "15",
                    "minHours": "5",
                    "maxHours": "30",
                    "marginPerHour": "180",
                },
                {
                    "taskId": "cold_outreach",
                    "currentHours": "25",
                    "minHours": "5",
                    "maxHours": "30",
                    "marginPerHour": "70",
                },
            ],
        },
    }
    r4 = client.post(
        "/v1/optimize",
        content=json.dumps(sales_payload).encode("utf-8"),
        headers=_signed_headers(sales_payload),
    )
    assert r4.status_code == 200
    d4 = r4.json()
    assert d4["status"] == "OPTIMAL"
    total_h = sum(float(a["hours"]) for a in d4["solution"]["assignments"])
    assert total_h <= 40.01


def test_typed_sse_stream_endpoint_emits_canonical_events() -> None:
    client = _make_client()
    resp = client.post(
        "/sessions/sess_sse_test/stream",
        json={
            "message": (
                "Our monthly ad budget is 3000 USD, monthly orders are 180, AOV is 60 USD, "
                "COGS is 22 USD, shipping is 5 USD, return rate is 18%, weekly capacity is 55."
            ),
            "locale": "en",
            "currency": "USD",
            "niche": "ecommerce",
        },
    )
    assert resp.status_code == 200
    assert "text/event-stream" in resp.headers["content-type"]

    events: list[str] = []
    for block in resp.text.strip().split("\n\n"):
        for line in block.splitlines():
            if line.startswith("event: "):
                events.append(line.removeprefix("event: ").strip())

    for required in (
        "stage.update",
        "profile.patch",
        "engine.result",
        "or.result",
        "plan.ready",
        "text.delta",
        "trust.verified",
        "report.ready",
        "stream.done",
    ):
        assert required in events, f"Missing SSE event {required} in {events}"


def test_trust_verifier_shorthand_and_critic_checks() -> None:
    verifier = DeterministicTrustVerifier()
    pool = {
        "profile:monthly_ad_budget": 20_000.0,
        "or:optimal_objective": 500_000.0,
        "engine:monthly_revenue": 1_500.0,
        "engine:net_margin_per_order": -12.5,
    }

    report = verifier.verify_text(
        response_text="الميزانية 20 ألف والإيراد 1.5K والهدف نص مليون جنيه.",
        verified_number_pool=pool,
    )
    assert report.passed is True
    assert report.verified_numbers == 3
    assert report.unverified_numbers == 0

    critic_fail = verifier.verify_text(
        response_text="You have a strong positive unit margin, so scale ad spend aggressively!",
        verified_number_pool=pool,
        binding_constraints=["working_capital_limit"],
    )
    assert critic_fail.passed is False
    assert critic_fail.critic_passed is False
    assert len(critic_fail.critic_issues) == 2


def test_playbook_selector_ranks_by_evidence_status() -> None:
    selector = RuleBasedPlaybookSelector()
    profile = BusinessProfileSnapshot(
        business_id="biz_rank_01",
        niche="ecommerce",
        stage=BusinessStage.GROWTH,
        bottleneck=Bottleneck.HIGH_RETURN_RATE,
        currency=Currency.EGP,
    ).upsert_facts(
        [
            Fact(
                business_id="biz_rank_01",
                key="monthly_orders",
                value=200.0,
                unit=FactUnit.COUNT,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="test",
            ),
            Fact(
                business_id="biz_rank_01",
                key="avg_order_value",
                value=800.0,
                unit=FactUnit.CURRENCY,
                currency=Currency.EGP,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="test",
            ),
            Fact(
                business_id="biz_rank_01",
                key="cod_return_rate",
                value=0.22,
                unit=FactUnit.RATIO,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="test",
            ),
        ]
    )
    selection = selector.select(profile=profile, limit=5)
    assert selection.selected
    assert selection.selected[0].evidence_status == EvidenceStatus.FIELD_TESTED


@pytest.mark.asyncio
async def test_market_research_tool_cache_miss_builds_valid_request() -> None:
    spawned: list[Any] = []

    class _RecordingResearcher(BackgroundResearcherAgent):
        async def run_background_research(self, request: ResearchRequest) -> Any:
            assert request.query_topics
            assert request.background_only is True
            return None

    tool = GetMarketResearchTool()
    profile = BusinessProfileSnapshot(business_id="biz_res_01", niche="ecommerce")
    ctx = ToolExecutionContext(
        session_id="sess_res_01",
        locale=Locale.EN,
        user_message="Check market benchmarks",
        sanitized_message="Check market benchmarks",
        profile=profile,
        memory=AgentMemory(),
        slots=NumberSlotRegistry(),
        profile_repo=VersionedProfileRepository(),
        extractor=BilingualDiagnosticExtractor(),
        financial_engine=DeterministicFinancialEngine(),
        or_registry=OptimizationRegistry(),
        playbook_selector=RuleBasedPlaybookSelector(),
        researcher=_RecordingResearcher(),
        background_task_spawner=lambda coro: spawned.append(coro),
    )

    out = await tool.execute(
        GetMarketResearchArgs(reason="Lookup cached niche benchmarks", market="EG"),
        ctx,
    )
    assert out.ok is True
    assert out.summary["cache_hit"] is False
    assert out.summary["background_research_scheduled"] is True
    assert len(spawned) == 1
    await spawned[0]
