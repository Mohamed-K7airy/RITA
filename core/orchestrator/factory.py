"""Production & Offline Wiring Factories (`core/orchestrator/factory.py`).

Wires together all 5 AI Core team streams cleanly without hardcoding secrets:
  - `build_multi_agent_orchestrator()`: 7-agent collaborative Supervisor + Specialists +
    Critic system with Stackelberg / Bertrand-Nash Game Theory (`use_multi_agent=True`).
  - `build_production_agent()`: Autonomous tool-calling Rita Agent powered by
    `groq/openai/gpt-oss-120b` (configurable via `RITA_AGENT_LLM`), all 15 bilingual
    playbooks, Polars sales analyzer, background researcher, Postgres profile/checkpointer,
    and deterministic OR, Game-Theory & trust engines.
  - `build_offline_orchestrator()`: Deterministic offline 6-stage pipeline for CI & local demos.
"""

from __future__ import annotations

import os
from typing import Any

from core.contracts.protocols import AgentLLMProtocol, ProfileRepositoryProtocol
from core.data import SalesDataAnalyzer
from core.diagnostic import BilingualDiagnosticExtractor
from core.engine import DeterministicFinancialEngine
from core.gateway import CostTracker, GatewayConfig, LiteLLMGateway
from core.optimization.registry import OptimizationRegistry
from core.orchestrator.agent.guardrails import GuardrailConfig
from core.orchestrator.graph import OrchestratorDependencies, RitaOrchestrator
from core.orchestrator.multi_agent import AgentRole, SpecialistSpec
from core.playbooks import RuleBasedPlaybookSelector
from core.profile import (
    PostgresCheckpointerFactory,
    PostgresProfileRepository,
    VersionedProfileRepository,
)
from core.research import BackgroundResearcherAgent, NicheResearchCache
from core.trust import DeterministicTrustVerifier


def _resolve_valid_dsn(database_url: str | None) -> str | None:
    """Resolve Postgres DSN while ignoring unedited `.env.example` placeholder strings."""
    raw = (
        os.getenv("RITA_DATABASE_URL", "").strip()
        if database_url is None
        else database_url.strip()
    )
    if not raw or "[YOUR-" in raw or "<YOUR-" in raw:
        return None
    return raw


def build_production_agent(
    *,
    gateway_config: GatewayConfig | None = None,
    agent_llm: AgentLLMProtocol | None = None,
    database_url: str | None = None,
    cost_tracker: CostTracker | None = None,
    research_cache: NicheResearchCache | None = None,
    guardrail_config: GuardrailConfig | None = None,
    checkpointer: Any = None,
) -> RitaOrchestrator:
    """Build the full production autonomous Rita Agent (`use_autonomous_agent=True`)."""
    cfg = gateway_config or GatewayConfig.for_agent_from_env()
    tracker = cost_tracker or CostTracker()
    gw = LiteLLMGateway(config=cfg, cost_tracker=tracker)
    llm: AgentLLMProtocol = agent_llm or gw

    dsn = _resolve_valid_dsn(database_url)
    profile_repo: ProfileRepositoryProtocol = (
        PostgresProfileRepository(dsn) if dsn else VersionedProfileRepository()
    )

    deps = OrchestratorDependencies(
        profile_repo=profile_repo,
        gateway=gw,
        agent_llm=llm,
        extractor=BilingualDiagnosticExtractor(gateway=gw),
        financial_engine=DeterministicFinancialEngine(),
        or_registry=OptimizationRegistry(),
        playbook_selector=RuleBasedPlaybookSelector(),
        researcher=BackgroundResearcherAgent(cache=research_cache or NicheResearchCache()),
        trust_verifier=DeterministicTrustVerifier(),
        data_analyzer=SalesDataAnalyzer(),
        guardrail_config=guardrail_config or GuardrailConfig(),
        checkpointer_factory=PostgresCheckpointerFactory(),
        postgres_dsn=dsn,
        checkpointer=checkpointer,
        use_llm_for_synthesis=True,
        use_autonomous_agent=True,
    )
    return RitaOrchestrator(deps=deps)


def build_multi_agent_orchestrator(
    *,
    gateway_config: GatewayConfig | None = None,
    agent_llm: AgentLLMProtocol | None = None,
    specialist_llms: dict[AgentRole, AgentLLMProtocol] | None = None,
    critic_llm: AgentLLMProtocol | None = None,
    specialist_specs: dict[AgentRole, SpecialistSpec] | None = None,
    enable_llm_critic: bool = True,
    database_url: str | None = None,
    cost_tracker: CostTracker | None = None,
    research_cache: NicheResearchCache | None = None,
    guardrail_config: GuardrailConfig | None = None,
    checkpointer: Any = None,
) -> RitaOrchestrator:
    """Build Rita's 7-agent collaborative Multi-Agent system (`use_multi_agent=True`)."""
    cfg = gateway_config or GatewayConfig.for_agent_from_env()
    tracker = cost_tracker or CostTracker()
    gw = LiteLLMGateway(config=cfg, cost_tracker=tracker)
    llm: AgentLLMProtocol = agent_llm or gw

    dsn = _resolve_valid_dsn(database_url)
    profile_repo: ProfileRepositoryProtocol = (
        PostgresProfileRepository(dsn) if dsn else VersionedProfileRepository()
    )

    deps = OrchestratorDependencies(
        profile_repo=profile_repo,
        gateway=gw,
        agent_llm=llm,
        extractor=BilingualDiagnosticExtractor(gateway=gw),
        financial_engine=DeterministicFinancialEngine(),
        or_registry=OptimizationRegistry(),
        playbook_selector=RuleBasedPlaybookSelector(),
        researcher=BackgroundResearcherAgent(cache=research_cache or NicheResearchCache()),
        trust_verifier=DeterministicTrustVerifier(),
        data_analyzer=SalesDataAnalyzer(),
        guardrail_config=guardrail_config or GuardrailConfig(),
        checkpointer_factory=PostgresCheckpointerFactory(),
        postgres_dsn=dsn,
        checkpointer=checkpointer,
        use_llm_for_synthesis=True,
        use_autonomous_agent=False,
        use_multi_agent=True,
        enable_llm_critic=enable_llm_critic,
        specialist_specs=specialist_specs,
        specialist_llms=specialist_llms,
        critic_llm=critic_llm,
    )
    return RitaOrchestrator(deps=deps)


def build_offline_orchestrator(
    *,
    research_cache: NicheResearchCache | None = None,
) -> RitaOrchestrator:
    """Build the deterministic offline 6-stage orchestrator for zero-API-key CI & demos."""
    deps = OrchestratorDependencies(
        profile_repo=VersionedProfileRepository(),
        extractor=BilingualDiagnosticExtractor(),
        financial_engine=DeterministicFinancialEngine(),
        or_registry=OptimizationRegistry(),
        playbook_selector=RuleBasedPlaybookSelector(),
        researcher=BackgroundResearcherAgent(cache=research_cache or NicheResearchCache()),
        trust_verifier=DeterministicTrustVerifier(),
        data_analyzer=SalesDataAnalyzer(),
        checkpointer_factory=PostgresCheckpointerFactory(),
        use_llm_for_synthesis=False,
        use_autonomous_agent=False,
    )
    return RitaOrchestrator(deps=deps)
