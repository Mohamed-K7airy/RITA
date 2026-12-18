"""core/engine — deterministic financial engine & multi-currency layer. Owner: عمر حسين.

Pure functions only: no LLM, no I/O, no database. `compute` maps a
FinancialComputeRequest to an EngineResult (a FinancialComputeResult subclass);
`compute_from_profile` builds the request from a Living Business Profile snapshot;
`DeterministicFinancialEngine` adapts `compute` to `FinancialEngineProtocol`.
"""

from __future__ import annotations

from core.contracts.facts import BusinessProfileSnapshot
from core.contracts.financial import FinancialComputeRequest
from core.engine.contracts import (
    EngineRequest,
    EngineResult,
    FinancialSensitivity,
    FinancialSensitivityCell,
)
from core.engine.currency import (
    CONVERSION_VERSION,
    UnknownResultFieldError,
    conversion_rounding_error,
    convert_request,
    convert_result,
)
from core.engine.engine import compute
from core.engine.fx import (
    CallbackFXRateProvider,
    FXError,
    FXProviderError,
    FXRate,
    FXRateProvider,
    JsonFileFXRateProvider,
    MissingRateError,
    StaticFXRateProvider,
)
from core.engine.profile_input import MissingEngineFactsError, build_request, missing_facts
from core.engine.provenance import ENGINE_VERSION


class DeterministicFinancialEngine:
    """Production `FinancialEngineProtocol` implementation backed by `core.engine.compute`."""

    def compute(self, request: FinancialComputeRequest) -> EngineResult:
        """Run deterministic unit-economics, scenarios, break-even & sensitivity compute."""
        return compute(request)


def compute_from_profile(profile: BusinessProfileSnapshot) -> EngineResult:
    """Run the engine on a Living Business Profile, or raise with the missing facts."""
    return compute(build_request(profile))


__all__ = [
    "CONVERSION_VERSION",
    "ENGINE_VERSION",
    "CallbackFXRateProvider",
    "DeterministicFinancialEngine",
    "EngineRequest",
    "EngineResult",
    "FXError",
    "FXProviderError",
    "FXRate",
    "FXRateProvider",
    "FinancialComputeRequest",
    "FinancialSensitivity",
    "FinancialSensitivityCell",
    "JsonFileFXRateProvider",
    "MissingEngineFactsError",
    "MissingRateError",
    "StaticFXRateProvider",
    "UnknownResultFieldError",
    "build_request",
    "compute",
    "compute_from_profile",
    "conversion_rounding_error",
    "convert_request",
    "convert_result",
    "missing_facts",
]
