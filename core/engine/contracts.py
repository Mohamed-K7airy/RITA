"""Engine request and result types (`core/engine`).

`core/contracts/financial.py` carries the shared request/result fields and
sensitivity models. `EngineRequest` and `EngineResult` remain subclasses so any
caller or test importing them from `core.engine` keeps exact type compatibility
with `FinancialComputeRequest` and `FinancialComputeResult`.
"""

from __future__ import annotations

from core.contracts.financial import (
    FinancialComputeRequest,
    FinancialComputeResult,
    FinancialSensitivity,
    FinancialSensitivityCell,
)


class EngineRequest(FinancialComputeRequest):
    """Engine-side alias subclass of `FinancialComputeRequest`."""


class EngineResult(FinancialComputeResult):
    """Engine-side alias subclass of `FinancialComputeResult`."""


__all__ = [
    "EngineRequest",
    "EngineResult",
    "FinancialComputeRequest",
    "FinancialComputeResult",
    "FinancialSensitivity",
    "FinancialSensitivityCell",
]
