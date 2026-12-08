"""Deterministic Tool Execution, Retry & Failure-Handling Engine (`core/orchestrator/execution.py`).

Owner: يوسف مصطفى (`core/orchestrator`).
Wraps every peer module invocation inside a standardized `ToolResult[T]` envelope with:
  - Fixed per-stage `RetryPolicy` (attempts, backoff, timeout, graceful degradation).
  - Clear separation between `RetryableToolError` (transient IO/rate-limit/timeout)
    and `FatalToolError` (validation/domain failure — never retried blindly).
  - Exact latency tracking and structured audit logging.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable

from core.contracts.common import ProvenanceType
from core.contracts.tools import PipelineStage, RetryPolicy, ToolResult, ToolStatus


class RetryableToolError(Exception):
    """Transient error (timeout, rate limit, temporary DB/network issue) eligible for retry."""

    def __init__(self, message: str, *, code: str = "TRANSIENT_ERROR") -> None:
        super().__init__(message)
        self.code = code


class FatalToolError(Exception):
    """Non-retryable validation or invariant error; stops retrying immediately."""

    def __init__(self, message: str, *, code: str = "FATAL_TOOL_ERROR") -> None:
        super().__init__(message)
        self.code = code


DEFAULT_RETRY_POLICIES: dict[PipelineStage, RetryPolicy] = {
    PipelineStage.INTAKE: RetryPolicy(
        max_attempts=2, initial_delay_ms=25, timeout_ms=2000, degrade_on_failure=False
    ),
    PipelineStage.DIAGNOSTIC: RetryPolicy(
        max_attempts=3, initial_delay_ms=50, timeout_ms=5000, degrade_on_failure=True
    ),
    PipelineStage.COMPUTE: RetryPolicy(
        max_attempts=2, initial_delay_ms=10, timeout_ms=1000, degrade_on_failure=False
    ),
    PipelineStage.OPTIMIZE: RetryPolicy(
        max_attempts=2, initial_delay_ms=10, timeout_ms=2000, degrade_on_failure=False
    ),
    PipelineStage.PLAN: RetryPolicy(
        max_attempts=2, initial_delay_ms=25, timeout_ms=2000, degrade_on_failure=True
    ),
    PipelineStage.REPORT: RetryPolicy(
        max_attempts=2, initial_delay_ms=50, timeout_ms=10000, degrade_on_failure=True
    ),
}


async def execute_async_tool_with_retry[T](
    *,
    tool_name: str,
    stage: PipelineStage,
    fn: Callable[[], Awaitable[T]],
    policy: RetryPolicy | None = None,
    provenance_type: ProvenanceType | None = None,
) -> ToolResult[T]:
    """Execute an async tool with bounded retries, timeout, and standardized `ToolResult`."""
    active_policy = policy or DEFAULT_RETRY_POLICIES[stage]
    t0 = time.perf_counter()
    delay_s = active_policy.initial_delay_ms / 1000.0
    last_code = "UNKNOWN_ERROR"
    last_msg = ""

    for attempt in range(1, active_policy.max_attempts + 1):
        try:
            data = await asyncio.wait_for(fn(), timeout=active_policy.timeout_ms / 1000.0)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            return ToolResult[T](
                tool_name=tool_name,
                stage=stage,
                status=ToolStatus.OK,
                data=data,
                attempts=attempt,
                latency_ms=round(elapsed_ms, 3),
                provenance_type=provenance_type,
            )
        except FatalToolError as exc:
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            return ToolResult[T](
                tool_name=tool_name,
                stage=stage,
                status=ToolStatus.FATAL_ERROR,
                error_code=exc.code,
                error_message=str(exc),
                attempts=attempt,
                latency_ms=round(elapsed_ms, 3),
                degraded=active_policy.degrade_on_failure,
            )
        except (TimeoutError, RetryableToolError, OSError) as exc:
            last_code = (
                exc.code
                if isinstance(exc, RetryableToolError)
                else ("TIMEOUT" if isinstance(exc, TimeoutError) else "IO_ERROR")
            )
            last_msg = str(exc) or exc.__class__.__name__
            if attempt < active_policy.max_attempts:
                if delay_s > 0:
                    await asyncio.sleep(delay_s)
                delay_s *= active_policy.backoff_multiplier
        except Exception as exc:  # noqa: BLE001 — catch unexpected tool bugs safely
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            return ToolResult[T](
                tool_name=tool_name,
                stage=stage,
                status=ToolStatus.FATAL_ERROR,
                error_code=exc.__class__.__name__,
                error_message=str(exc),
                attempts=attempt,
                latency_ms=round(elapsed_ms, 3),
                degraded=active_policy.degrade_on_failure,
            )

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return ToolResult[T](
        tool_name=tool_name,
        stage=stage,
        status=ToolStatus.RETRYABLE_ERROR,
        error_code=last_code,
        error_message=last_msg,
        attempts=active_policy.max_attempts,
        latency_ms=round(elapsed_ms, 3),
        degraded=active_policy.degrade_on_failure,
    )


async def execute_sync_tool_with_retry[T](
    *,
    tool_name: str,
    stage: PipelineStage,
    fn: Callable[[], T],
    policy: RetryPolicy | None = None,
    provenance_type: ProvenanceType | None = None,
) -> ToolResult[T]:
    """Execute a synchronous deterministic tool (engine, OR, playbooks, trust) safely."""

    async def _wrapped() -> T:
        return fn()

    return await execute_async_tool_with_retry(
        tool_name=tool_name,
        stage=stage,
        fn=_wrapped,
        policy=policy,
        provenance_type=provenance_type,
    )
