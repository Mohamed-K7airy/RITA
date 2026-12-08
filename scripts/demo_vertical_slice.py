"""End-to-End 6-Stage Vertical Slice CLI Demo (`scripts/demo_vertical_slice.py`).

Demonstrates يوسف's `RitaOrchestrator` running all 6 fixed stages:
    intake -> diagnostic -> compute -> optimize -> plan -> report
wired with starter modules from خيري, سمعان, جشوا, and أمير:
  1. English E-Commerce (Binding Fulfilment Capacity + Shadow Price + Playbook + Cached Research)
  2. Egyptian Arabic COD Business (Real Playbook unlocked + 0 Unverified Numbers)
  3. Impossible Profit Target -> Automatic Elastic Infeasibility Relaxation
"""

from __future__ import annotations

import asyncio
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from core.contracts import (  # noqa: E402
    BusinessProfileSnapshot,
    Currency,
    FactUnit,
    Locale,
    ResearchBundle,
    ResearchFinding,
    TextDeltaEvent,
)
from core.diagnostic import BilingualDiagnosticExtractor  # noqa: E402
from core.orchestrator import OrchestratorDependencies, RitaOrchestrator  # noqa: E402
from core.playbooks import RuleBasedPlaybookSelector  # noqa: E402
from core.profile import PostgresCheckpointerFactory, VersionedProfileRepository  # noqa: E402
from core.research import BackgroundResearcherAgent, NicheResearchCache  # noqa: E402
from core.trust import DeterministicTrustVerifier  # noqa: E402


def _seed_cached_research() -> BackgroundResearcherAgent:
    cache = NicheResearchCache()
    now = datetime.now(UTC)
    cache.put(
        ResearchBundle(
            niche="ecommerce",
            market="EG",
            generated_at=now,
            expires_at=now + timedelta(days=7),
            sources_used=3,
            tokens_used=1800,
            token_budget=8000,
            findings=[
                ResearchFinding(
                    claim="MENA COD return rates average 20% without pre-dispatch confirmation.",
                    value=0.20,
                    unit=FactUnit.RATIO,
                    source_url="https://example.com/mena-cod-report-2026",
                    source_title="MENA E-Commerce Logistics Report 2026",
                    source_date=date(2026, 9, 15),
                ),
                ResearchFinding(
                    claim="WhatsApp confirmation within 15 minutes cuts RTO meaningfully.",
                    source_url="https://example.com/whatsapp-cod-study",
                    source_title="COD Conversion & Confirmation Study",
                    source_date=date(2026, 8, 10),
                ),
                ResearchFinding(
                    claim="Retargeting pools saturate rapidly above 35-45% of total ad budget.",
                    source_url="https://example.com/paid-social-benchmarks",
                    source_title="Paid Social Diminishing Returns Benchmarks",
                    source_date=date(2026, 10, 1),
                ),
            ],
        )
    )
    return BackgroundResearcherAgent(cache=cache)


async def run_scenario(
    orchestrator: RitaOrchestrator,
    *,
    title: str,
    session_id: str,
    locale: Locale,
    currency: Currency,
    user_message: str,
) -> None:
    print("=" * 80)
    print(f"SCENARIO: {title}")
    print("=" * 80)
    profile = BusinessProfileSnapshot(
        business_id=f"demo_{session_id}",
        niche="ecommerce",
        locale=locale,
        currency=currency,
    )

    text_chunks: list[str] = []
    async for event in orchestrator.stream_turn(
        session_id=session_id,
        user_message=user_message,
        profile=profile,
        locale=locale,
    ):
        if isinstance(event, TextDeltaEvent):
            text_chunks.append(event.data.delta)
        else:
            print(f"  [SSE] event={event.event} | data={event.data.model_dump(mode='json')}")

    print("\n--- STREAMED ASSISTANT RESPONSE ---")
    print("".join(text_chunks))
    print()


async def main() -> None:
    orchestrator = RitaOrchestrator(
        OrchestratorDependencies(
            profile_repo=VersionedProfileRepository(),
            extractor=BilingualDiagnosticExtractor(),
            playbook_selector=RuleBasedPlaybookSelector(),
            researcher=_seed_cached_research(),
            trust_verifier=DeterministicTrustVerifier(),
            checkpointer_factory=PostgresCheckpointerFactory(),
        )
    )

    await run_scenario(
        orchestrator,
        title="1. English E-Commerce 6-Stage Run (Capacity + Playbook + Cached Research)",
        session_id="demo_en_1",
        locale=Locale.EN,
        currency=Currency.USD,
        user_message=(
            "Our monthly ad budget is 3000 USD, monthly orders are 180, AOV is 60 USD, "
            "COGS is 22 USD, shipping is 5 USD, return rate is 18%, and weekly capacity is "
            "55 orders/week. How should we allocate spend to maximize profit?"
        ),
    )

    await run_scenario(
        orchestrator,
        title="2. Egyptian Arabic COD 6-Stage Run (Playbook Unlocked + Zero Unverified Numbers)",
        session_id="demo_ar_1",
        locale=Locale.AR,
        currency=Currency.EGP,
        user_message=(
            "ميزانية الإعلانات الشهرية 60000 جنيه، عدد الطلبات 260، متوسط الطلب 950 جنيه، "
            "تكلفة البضاعة 360 جنيه، الشحن 65 جنيه، نسبة المرتجعات 22%، "
            "وطاقة التجهيز 350 طلب شهريًا. وزّع الميزانية بأفضل شكل عشان أعظّم صافي الربح."
        ),
    )

    await run_scenario(
        orchestrator,
        title="3. Impossible Profit Target -> Elastic Infeasibility Relaxation",
        session_id="demo_infeas_1",
        locale=Locale.EN,
        currency=Currency.USD,
        user_message=(
            "Monthly ad budget is 2000 USD, monthly orders are 140, AOV is 55 USD, COGS is 20 USD, "
            "shipping is 5 USD, return rate is 15%, monthly capacity is 200 orders, "
            "and our target profit is 9000 USD."
        ),
    )


if __name__ == "__main__":
    asyncio.run(main())
