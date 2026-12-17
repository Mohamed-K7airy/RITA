"""Autonomous Native Tool-Calling Rita Agent (`core/orchestrator/agent`)."""

from core.orchestrator.agent.guardrails import AgentGuardrails, GuardrailConfig, ValidatedToolCall
from core.orchestrator.agent.loop import AgentTurnResult, AutonomousAgentRunner
from core.orchestrator.agent.memory import AgentMemory, ConversationTurn, compute_facts_hash
from core.orchestrator.agent.prompts import STATIC_AGENT_SYSTEM_PROMPT, build_turn_messages
from core.orchestrator.agent.registry import AgentToolRegistry, discover_implemented_or_models
from core.orchestrator.agent.slots import NumberSlot, NumberSlotRegistry, SlotStreamRenderer

__all__ = [
    "STATIC_AGENT_SYSTEM_PROMPT",
    "AgentGuardrails",
    "AgentMemory",
    "AgentToolRegistry",
    "AgentTurnResult",
    "AutonomousAgentRunner",
    "ConversationTurn",
    "GuardrailConfig",
    "NumberSlot",
    "NumberSlotRegistry",
    "SlotStreamRenderer",
    "ValidatedToolCall",
    "build_turn_messages",
    "compute_facts_hash",
    "discover_implemented_or_models",
]
