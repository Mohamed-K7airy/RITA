"""Typed Agent LLM wire contracts (`core/contracts/agent.py`).

Shared across `core/gateway` (LiteLLM tool-calling implementation) and
`core/orchestrator/agent` (the autonomous tool-calling Rita Agent).
Zero reverse imports: depends only on stdlib + Pydantic.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

ReasoningEffort = Literal["low", "medium", "high"]


class ToolCallSpec(BaseModel):
    """Single tool/function invocation requested by the LLM."""

    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    arguments: dict[str, Any] = Field(default_factory=dict)


class AgentMessage(BaseModel):
    """Provider-agnostic OpenAI/LiteLLM-compatible chat message."""

    role: Literal["system", "user", "assistant", "tool"]
    content: str = ""
    tool_calls: list[ToolCallSpec] = Field(default_factory=list)
    tool_call_id: str | None = None
    name: str | None = None

    def to_openai_dict(self) -> dict[str, Any]:
        """Serialize into the canonical LiteLLM/OpenAI chat message dict."""
        import json

        msg: dict[str, Any] = {"role": self.role, "content": self.content}
        if self.tool_calls:
            msg["tool_calls"] = [
                {
                    "id": tc.id,
                    "type": "function",
                    "function": {
                        "name": tc.name,
                        "arguments": json.dumps(tc.arguments, ensure_ascii=False),
                    },
                }
                for tc in self.tool_calls
            ]
        if self.tool_call_id is not None:
            msg["tool_call_id"] = self.tool_call_id
        if self.name is not None:
            msg["name"] = self.name
        return msg


class LLMToolResponse(BaseModel):
    """Normalized non-streaming or final accumulated response from `chat_with_tools`."""

    content: str = ""
    tool_calls: list[ToolCallSpec] = Field(default_factory=list)
    reasoning_content: str | None = None
    finish_reason: str | None = None
    model: str = ""
    prompt_tokens: int = Field(default=0, ge=0)
    completion_tokens: int = Field(default=0, ge=0)
    cached_tokens: int = Field(default=0, ge=0)
    reasoning_tokens: int = Field(default=0, ge=0)
    latency_ms: float = Field(default=0.0, ge=0.0)

    @property
    def has_tool_calls(self) -> bool:
        return len(self.tool_calls) > 0


class LLMStreamChunk(BaseModel):
    """Single streaming chunk emitted by `stream_chat_with_tools`."""

    delta: str = ""
    done: bool = False
    response: LLMToolResponse | None = None
