"""Base abstractions and solver backend utilities for `core/optimization`."""

from __future__ import annotations

import importlib.util
import time
from abc import ABC, abstractmethod
from collections.abc import Callable
from enum import StrEnum

from pydantic import BaseModel

from core.contracts.optimization import OptimizationModelName, OptimizationResult


class SolverBackend(StrEnum):
    """Supported deterministic OR solver backends."""

    SCIPY_HIGHS = "scipy_highs"
    ORTOOLS_GLOP = "ortools_glop"


def is_backend_available(backend: SolverBackend) -> bool:
    """Check whether a solver backend package is installed in the active environment."""
    if backend == SolverBackend.SCIPY_HIGHS:
        return importlib.util.find_spec("scipy") is not None
    if backend == SolverBackend.ORTOOLS_GLOP:
        return importlib.util.find_spec("ortools") is not None
    return False


def resolve_backend(preferred: SolverBackend | None = None) -> SolverBackend:
    """Resolve an available solver backend with graceful fallback to SciPy HiGHS."""
    if preferred is not None:
        if is_backend_available(preferred):
            return preferred
        raise RuntimeError(
            f"Requested OR solver backend '{preferred}' is not installed in this environment."
        )
    if is_backend_available(SolverBackend.SCIPY_HIGHS):
        return SolverBackend.SCIPY_HIGHS
    if is_backend_available(SolverBackend.ORTOOLS_GLOP):
        return SolverBackend.ORTOOLS_GLOP
    raise RuntimeError("No supported OR solver backend found. Install `scipy` or `ortools`.")


class BaseOptimizationSolver[TRequest: BaseModel](ABC):
    """Abstract base solver ensuring uniform timing, typing, and result shape."""

    model_name: OptimizationModelName

    def __init__(self, backend: SolverBackend | None = None) -> None:
        self.backend = resolve_backend(backend)

    def solve(self, request: TRequest) -> OptimizationResult:
        """Execute optimization and attach wall-clock solve time in milliseconds."""
        t0 = time.perf_counter()
        result = self._solve_impl(request)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        return result.model_copy(update={"solve_time_ms": elapsed_ms})

    @abstractmethod
    def _solve_impl(self, request: TRequest) -> OptimizationResult:
        """Subclasses implement exact mathematical modeling and solving here."""


def estimate_milp_marginal_value(
    *,
    base_objective: float,
    solve_perturbed: Callable[[float], float | None],
    delta: float,
) -> float:
    """Estimate marginal shadow value for MILP models via finite-difference perturbation.

    Pure LP models (BudgetAllocation, SalesCapacity) obtain exact dual values directly
    from HiGHS/GLOP. Integer/MILP models (PricingMix, InventoryCashflow with binary MOQ)
    lack direct LP duals and can use this helper for bounded constraint sensitivity.
    """
    if delta <= 0:
        raise ValueError("Perturbation delta must be strictly positive.")
    perturbed_obj = solve_perturbed(delta)
    if perturbed_obj is None:
        return 0.0
    return max(0.0, (perturbed_obj - base_objective) / delta)
