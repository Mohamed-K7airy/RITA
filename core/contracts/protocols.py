"""Runtime-checkable Protocol interfaces decoupling all 5 AI Core team streams.

Final Team Ownership:
  1) يوسف   -> `core/orchestrator`
  2) سمعان  -> `core/optimization`
  3) خيري   -> `core/profile` + `core/gateway` + `core/diagnostic`
  4) جشوا   -> `core/data` + `core/playbooks` + `core/research` (Researcher)
  5) أمير   -> `core/trust` + `evals`
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any, Protocol, TypeVar, runtime_checkable

from pydantic import BaseModel

from core.contracts.agent import LLMStreamChunk, LLMToolResponse, ReasoningEffort
from core.contracts.common import Bottleneck, BusinessStage, Locale
from core.contracts.data import DataAnalysisResult
from core.contracts.facts import BusinessProfileSnapshot, Fact
from core.contracts.financial import FinancialComputeRequest, FinancialComputeResult
from core.contracts.optimization import OptimizationResult
from core.contracts.playbooks_and_trust import (
    PlaybookSelectionResult,
    TrustVerificationReport,
)
from core.contracts.research import ResearchBundle, ResearchRequest

TModel = TypeVar("TModel", bound=BaseModel)


@runtime_checkable
class ProfileRepositoryProtocol(Protocol):
    """Implemented by: خيري (`core/profile`)."""

    async def get_snapshot(self, business_id: str) -> BusinessProfileSnapshot | None:
        """Load the latest versioned BusinessProfileSnapshot."""
        ...

    async def upsert_facts(
        self,
        business_id: str,
        facts: list[Fact],
    ) -> BusinessProfileSnapshot:
        """Persist versioned facts with provenance and return the updated snapshot."""
        ...


@runtime_checkable
class CheckpointerFactoryProtocol(Protocol):
    """Implemented by: خيري (`core/profile/checkpointer.py`)."""

    def build_checkpointer(self, postgres_dsn: str | None = None) -> Any:
        """Return a LangGraph checkpointer (PostgresSaver in prod, MemorySaver locally)."""
        ...


@runtime_checkable
class LLMGatewayProtocol(Protocol):
    """Implemented by: خيري (`core/gateway`)."""

    def scrub_pii(self, text: str) -> str:
        """Mask phone numbers, emails, and personal names before any external LLM call."""
        ...

    async def complete_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        response_model: type[TModel],
        locale: Locale = Locale.EN,
    ) -> TModel:
        """Return a strictly validated Pydantic model from the LLM with fallback & cost tracking."""
        ...

    def stream_text(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        locale: Locale = Locale.EN,
    ) -> AsyncIterator[str]:
        """Yield response text chunks asynchronously for SSE streaming."""
        ...


@runtime_checkable
class AgentLLMProtocol(Protocol):
    """Tool-calling & adaptive-reasoning LLM contract for the autonomous Rita Agent."""

    def scrub_pii(self, text: str) -> str:
        """Mask phone numbers, emails, and personal names before any external LLM call."""
        ...

    async def chat_with_tools(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        reasoning_effort: ReasoningEffort = "medium",
        max_tokens: int | None = None,
        locale: Locale = Locale.EN,
    ) -> LLMToolResponse:
        """Run a multi-turn tool-calling completion with adaptive reasoning effort."""
        ...

    def stream_chat_with_tools(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        reasoning_effort: ReasoningEffort = "medium",
        max_tokens: int | None = None,
        locale: Locale = Locale.EN,
    ) -> AsyncIterator[LLMStreamChunk]:
        """Stream text tokens live while accumulating any tool calls into the final chunk."""
        ...


@runtime_checkable
class DiagnosticExtractorProtocol(Protocol):
    """Implemented by: خيري (`core/diagnostic`)."""

    async def extract_facts(
        self,
        *,
        user_message: str,
        profile: BusinessProfileSnapshot,
        locale: Locale,
    ) -> list[Fact]:
        """Extract canonical Fact objects from EN/AR real conversations."""
        ...

    def classify_business(
        self,
        profile: BusinessProfileSnapshot,
    ) -> tuple[BusinessStage, Bottleneck]:
        """Classify growth stage and primary bottleneck from known facts."""
        ...


@runtime_checkable
class OptimizationSolverProtocol(Protocol):
    """Implemented by: سمعان (`core/optimization`)."""

    def solve(self, request: BaseModel) -> OptimizationResult:
        """Solve a strict Pydantic OptimizationRequest in < 2s and return OptimizationResult."""
        ...


@runtime_checkable
class DataAnalyzerProtocol(Protocol):
    """Implemented by: جشوا (`core/data`)."""

    def analyze_sales_file(
        self,
        *,
        file_bytes: bytes,
        filename: str,
        business_id: str,
        niche: str = "ecommerce",
    ) -> DataAnalysisResult:
        """Ingest CSV/Excel via Polars, drop PII, compute AOV/returns/SKU margins & benchmarks."""
        ...


@runtime_checkable
class PlaybookSelectorProtocol(Protocol):
    """Implemented by: جشوا (`core/playbooks`)."""

    def select(
        self,
        *,
        profile: BusinessProfileSnapshot,
        limit: int = 2,
    ) -> PlaybookSelectionResult:
        """Hard-filter by niche/stage/bottleneck; return missing questions if facts are absent."""
        ...


@runtime_checkable
class ResearcherProtocol(Protocol):
    """Implemented by: جشوا (`core/research` — Background Researcher Agent)."""

    def get_cached_bundle(
        self,
        *,
        niche: str,
        market: str = "EG",
    ) -> ResearchBundle | None:
        """Non-blocking read of cached niche ResearchBundle for interactive turns."""
        ...

    async def run_background_research(
        self,
        request: ResearchRequest,
    ) -> ResearchBundle:
        """Run background web research (3-5 sources, token cap, dated URLs) and cache result."""
        ...


@runtime_checkable
class TrustVerifierProtocol(Protocol):
    """Implemented by: أمير (`core/trust`)."""

    def verify_text(
        self,
        *,
        response_text: str,
        verified_number_pool: dict[str, float],
        tolerance_ratio: float = 0.015,
        binding_constraints: list[str] | None = None,
    ) -> TrustVerificationReport:
        """Verify every number programmatically, attach provenance tags, and run Critic pass."""
        ...


@runtime_checkable
class FinancialEngineProtocol(Protocol):
    """Deterministic unit-economics compute engine (`core/engine`)."""

    def compute(self, request: FinancialComputeRequest) -> FinancialComputeResult:
        """Run deterministic unit-economics & 3-scenario financial computation."""
        ...
