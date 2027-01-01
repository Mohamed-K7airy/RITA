"""Rita 7-Agent Collaborative Multi-Agent System (`core/orchestrator/multi_agent`).

Exports the Supervisor (`MultiAgentRunner`), Specialist runner (`SpecialistAgentRunner`),
Critic Agent (`CriticAgent`), role roster (`AgentRole`, `DEFAULT_SPECIALIST_SPECS`),
and typed handoff contracts.
"""

from core.orchestrator.multi_agent.critic import CriticAgent
from core.orchestrator.multi_agent.handoff import (
    AgentDelegationRequest,
    AgentDelegationResult,
    CriticVerdict,
    DelegateToAgentArgs,
    DelegateToAgentTool,
    MultiAgentTraceEntry,
)
from core.orchestrator.multi_agent.specialist import SpecialistAgentRunner
from core.orchestrator.multi_agent.specs import (
    CRITIC_SYSTEM_PROMPT,
    DEFAULT_SPECIALIST_SPECS,
    DELEGATABLE_ROLES,
    MUTATING_SPECIALIST_ROLES,
    SUPERVISOR_SYSTEM_PROMPT,
    AgentRole,
    SpecialistSpec,
)
from core.orchestrator.multi_agent.supervisor import MultiAgentRunner

__all__ = [
    "CRITIC_SYSTEM_PROMPT",
    "DEFAULT_SPECIALIST_SPECS",
    "DELEGATABLE_ROLES",
    "MUTATING_SPECIALIST_ROLES",
    "SUPERVISOR_SYSTEM_PROMPT",
    "AgentDelegationRequest",
    "AgentDelegationResult",
    "AgentRole",
    "CriticAgent",
    "CriticVerdict",
    "DelegateToAgentArgs",
    "DelegateToAgentTool",
    "MultiAgentRunner",
    "MultiAgentTraceEntry",
    "SpecialistAgentRunner",
    "SpecialistSpec",
]
