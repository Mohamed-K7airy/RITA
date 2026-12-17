"""Unit tests for `AgentGuardrails`, dynamic `AgentToolRegistry`, and OR discovery."""

from __future__ import annotations

from core.contracts import OptimizationModelName, OptimizationResult, ToolCallSpec
from core.optimization.base import BaseOptimizationSolver
from core.optimization.registry import OptimizationRegistry
from core.orchestrator.agent.guardrails import AgentGuardrails, GuardrailConfig
from core.orchestrator.agent.registry import AgentToolRegistry, discover_implemented_or_models
from core.orchestrator.agent.tools.base import AgentToolOutput


class _StubUnimplementedSolver(BaseOptimizationSolver):
    model_name = OptimizationModelName.SALES_CAPACITY

    def _solve_impl(self, request: object) -> OptimizationResult:
        raise NotImplementedError("Not yet implemented")


def test_dynamic_or_model_discovery_reflects_implemented_solvers_only() -> None:
    or_reg = OptimizationRegistry()
    implemented = discover_implemented_or_models(or_reg)
    # All 4 OR solvers are implemented in `core/optimization/models/`
    assert OptimizationModelName.BUDGET_ALLOCATION.value in implemented
    assert len(implemented) == 4

    # Replacing one solver with a NotImplementedError stub hides it from the LLM schema
    or_reg.register(OptimizationModelName.SALES_CAPACITY, _StubUnimplementedSolver())
    filtered = discover_implemented_or_models(or_reg)
    assert OptimizationModelName.SALES_CAPACITY.value not in filtered

    tool_reg = AgentToolRegistry.build_default(or_registry=or_reg)
    schemas = tool_reg.openai_tools_schema()
    opt_schema = next(s for s in schemas if s["function"]["name"] == "run_optimization")
    model_enum = opt_schema["function"]["parameters"]["properties"]["model"]["enum"]
    assert OptimizationModelName.SALES_CAPACITY.value not in model_enum
    assert OptimizationModelName.BUDGET_ALLOCATION.value in model_enum
    # Every exposed tool enforces a mandatory `reason` field
    for schema in schemas:
        req = schema["function"]["parameters"].get("required", [])
        assert "reason" in req, f"Tool {schema['function']['name']} missing mandatory reason"


def test_guardrails_blocks_unknown_tool_malformed_json_and_missing_reason() -> None:
    tool_reg = AgentToolRegistry.build_default(or_registry=OptimizationRegistry())
    guards = AgentGuardrails(registry=tool_reg)

    # 1. Unknown tool name
    res_unknown = guards.validate_call(
        ToolCallSpec(id="c1", name="hallucinated_tool", arguments={"reason": "test"})
    )
    assert not res_unknown.is_executable
    assert res_unknown.blocked_output is not None
    assert "Unknown tool" in (res_unknown.blocked_output.error_message or "")

    # 2. Malformed JSON arguments flagged by gateway
    res_json = guards.validate_call(
        ToolCallSpec(
            id="c2",
            name="check_readiness",
            arguments={"_parse_error": True, "_raw_arguments": "{bad json"},
        )
    )
    assert not res_json.is_executable
    assert res_json.blocked_output is not None
    assert "Malformed JSON" in (res_json.blocked_output.error_message or "")

    # 3. Missing mandatory `reason` field
    res_no_reason = guards.validate_call(
        ToolCallSpec(id="c3", name="check_readiness", arguments={"goal": "budget_allocation"})
    )
    assert not res_no_reason.is_executable
    assert res_no_reason.blocked_output is not None
    assert "reason" in (res_no_reason.blocked_output.error_message or "")


def test_guardrails_caches_duplicate_calls_and_invalidates_after_mutation() -> None:
    tool_reg = AgentToolRegistry.build_default(or_registry=OptimizationRegistry())
    guards = AgentGuardrails(registry=tool_reg, config=GuardrailConfig(max_steps=4))

    call1 = ToolCallSpec(
        id="c1",
        name="check_readiness",
        arguments={"goal": "budget_allocation", "reason": "Check before running OR"},
    )
    v1 = guards.validate_call(call1)
    assert v1.is_executable
    guards.record_execution(
        call1,
        AgentToolOutput(ok=True, status="ok", summary={"ready": True}),
    )

    # Same logical call (even with a different free-text `reason`) hits duplicate cache
    call2 = ToolCallSpec(
        id="c2",
        name="check_readiness",
        arguments={"goal": "budget_allocation", "reason": "Checking again"},
    )
    v2 = guards.validate_call(call2)
    assert not v2.is_executable
    assert v2.cached_output is not None
    assert "_guardrail_notice" in v2.cached_output.summary

    # After profile mutation, cache is cleared so fresh execution runs
    guards.invalidate_turn_cache()
    v3 = guards.validate_call(call2)
    assert v3.is_executable

    # Budget enforcement & reasoning escalation
    assert guards.is_budget_exhausted(3) == (False, None)
    exhausted, msg = guards.is_budget_exhausted(4)
    assert exhausted is True and msg is not None

    assert guards.current_effort == "medium"
    guards.record_execution(
        call1,
        AgentToolOutput(ok=True, status="ok", escalate_reasoning=True),
    )
    assert guards.current_effort == "high"
    assert guards.peak_effort == "high"
