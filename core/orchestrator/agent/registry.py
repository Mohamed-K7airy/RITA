"""Dynamic Agent Tool Registry (`core/orchestrator/agent/registry.py`).

Builds the OpenAI/LiteLLM `tools` schema dynamically from genuinely implemented
modules so unimplemented solvers (e.g. OR Models #2/#3/#4 while still skeletons)
are NEVER advertised to the LLM, and appear automatically once implemented.
"""

from __future__ import annotations

import inspect
from typing import Any

from core.contracts.optimization import OptimizationModelName
from core.optimization.registry import OptimizationRegistry
from core.orchestrator.agent.tools import (
    AnalyzeSalesFileTool,
    AskUserTool,
    BaseAgentTool,
    CheckReadinessTool,
    CompareScenariosTool,
    ComputeUnitEconomicsTool,
    CoordinateTeamStackelbergTool,
    FindPlaybooksTool,
    GetMarketResearchTool,
    GetProfileDetailsTool,
    InspectLastResultTool,
    RunOptimizationTool,
    SaveBusinessFactsTool,
    SimulateCompetitorResponseTool,
    ThinkDeeperTool,
)


def discover_implemented_or_models(or_registry: OptimizationRegistry) -> list[str]:
    """Return only OR model names whose solver `_solve_impl` is genuinely implemented."""
    implemented: list[str] = []
    for model_name in OptimizationModelName:
        try:
            solver = or_registry.get(model_name)
        except KeyError:
            continue
        impl = getattr(solver, "_solve_impl", None)
        if impl is None:
            continue
        try:
            src = inspect.getsource(impl)
            if "NotImplementedError" in src and "raise NotImplementedError" in src:
                continue
        except (OSError, TypeError):
            pass
        implemented.append(model_name.value)
    return implemented or [OptimizationModelName.BUDGET_ALLOCATION.value]


class AgentToolRegistry:
    """Central registry of native tools available to Rita's autonomous Agent."""

    def __init__(self, tools: list[BaseAgentTool]) -> None:
        self._tools: dict[str, BaseAgentTool] = {t.name: t for t in tools}

    @classmethod
    def build_default(
        cls,
        *,
        or_registry: OptimizationRegistry,
        include_file_tool: bool = True,
    ) -> AgentToolRegistry:
        implemented_models = discover_implemented_or_models(or_registry)
        tools: list[BaseAgentTool] = [
            SaveBusinessFactsTool(),
            GetProfileDetailsTool(),
            CheckReadinessTool(),
            ComputeUnitEconomicsTool(),
            RunOptimizationTool(available_models=implemented_models),
            CompareScenariosTool(),
            SimulateCompetitorResponseTool(),
            CoordinateTeamStackelbergTool(),
            FindPlaybooksTool(),
            GetMarketResearchTool(),
            InspectLastResultTool(),
            ThinkDeeperTool(),
            AskUserTool(),
        ]
        if include_file_tool:
            tools.insert(8, AnalyzeSalesFileTool())
        return cls(tools)

    def get(self, name: str) -> BaseAgentTool | None:
        return self._tools.get(name)

    def names(self) -> list[str]:
        return list(self._tools.keys())

    def subset(self, allowed_names: list[str] | tuple[str, ...] | set[str]) -> AgentToolRegistry:
        """Create a scoped registry containing only the named tools (preserving order)."""
        allowed = set(allowed_names)
        return AgentToolRegistry([t for name, t in self._tools.items() if name in allowed])

    def openai_tools_schema(self, *, has_uploaded_file: bool = True) -> list[dict[str, Any]]:
        """Return deterministic-order tool definitions (stable prefix for Prompt Caching)."""
        schemas: list[dict[str, Any]] = []
        for name, tool in self._tools.items():
            if name == "analyze_sales_file" and not has_uploaded_file:
                # Keep schema stable across turns for prompt-cache prefix hits
                pass
            schemas.append(tool.openai_tool_definition())
        return schemas
