"""Base abstractions and solver backend utilities for `core/optimization`."""

from __future__ import annotations

import importlib.util
import os
import time
from abc import ABC, abstractmethod
from collections.abc import Callable
from enum import StrEnum
from typing import ClassVar

from pydantic import BaseModel

from core.contracts.optimization import OptimizationModelName, OptimizationResult


class SolverBackend(StrEnum):
    """Supported deterministic OR solver backends."""

    SCIPY_HIGHS = "scipy_highs"
    ORTOOLS_GLOP = "ortools_glop"
    ORTOOLS_SCIP = "ortools_scip"
    ORTOOLS_CBC = "ortools_cbc"
    CVXPY = "cvxpy"


class ProblemFamily(StrEnum):
    """Whether a model is a pure LP or a mixed-integer program."""

    LP = "lp"
    MILP = "milp"


BACKEND_ENV_VAR = "RITA_OR_BACKEND"

_FAMILY_BACKENDS: dict[ProblemFamily, tuple[SolverBackend, ...]] = {
    ProblemFamily.LP: (
        SolverBackend.SCIPY_HIGHS,
        SolverBackend.ORTOOLS_GLOP,
        SolverBackend.CVXPY,
    ),
    ProblemFamily.MILP: (
        SolverBackend.SCIPY_HIGHS,
        SolverBackend.ORTOOLS_SCIP,
        SolverBackend.ORTOOLS_CBC,
        SolverBackend.CVXPY,
    ),
}

_ORTOOLS_DEFAULT: dict[ProblemFamily, SolverBackend] = {
    ProblemFamily.LP: SolverBackend.ORTOOLS_GLOP,
    ProblemFamily.MILP: SolverBackend.ORTOOLS_SCIP,
}

_BACKEND_ALIASES: dict[str, SolverBackend] = {
    "highs": SolverBackend.SCIPY_HIGHS,
    "scipy": SolverBackend.SCIPY_HIGHS,
    "scipy_highs": SolverBackend.SCIPY_HIGHS,
    "glop": SolverBackend.ORTOOLS_GLOP,
    "ortools_glop": SolverBackend.ORTOOLS_GLOP,
    "scip": SolverBackend.ORTOOLS_SCIP,
    "ortools_scip": SolverBackend.ORTOOLS_SCIP,
    "cbc": SolverBackend.ORTOOLS_CBC,
    "ortools_cbc": SolverBackend.ORTOOLS_CBC,
    "cvxpy": SolverBackend.CVXPY,
}


def is_backend_available(backend: SolverBackend) -> bool:
    """Check whether a solver backend package is installed in the active environment."""
    if backend == SolverBackend.SCIPY_HIGHS:
        return importlib.util.find_spec("scipy") is not None
    if backend == SolverBackend.CVXPY:
        return importlib.util.find_spec("cvxpy") is not None
    return importlib.util.find_spec("ortools") is not None


def _backend_from_env(family: ProblemFamily) -> SolverBackend | None:
    raw = os.environ.get(BACKEND_ENV_VAR, "").strip().lower()
    if not raw:
        return None
    if raw == "ortools":
        return _ORTOOLS_DEFAULT[family]
    backend = _BACKEND_ALIASES.get(raw)
    if backend is None:
        allowed = ", ".join(sorted(_BACKEND_ALIASES))
        raise RuntimeError(
            f"Unknown {BACKEND_ENV_VAR} value '{raw}'. Use one of: {allowed}, ortools."
        )
    return backend


def resolve_backend(
    preferred: SolverBackend | None = None,
    *,
    family: ProblemFamily = ProblemFamily.MILP,
) -> SolverBackend:
    """Resolve an available solver backend for a model family, with HiGHS fallback."""
    requested = preferred if preferred is not None else _backend_from_env(family)
    if requested is not None:
        if not is_backend_available(requested):
            raise RuntimeError(
                f"Requested OR solver backend '{requested}' is not installed in this environment."
            )
        if requested not in _FAMILY_BACKENDS[family]:
            usable = ", ".join(backend.value for backend in _FAMILY_BACKENDS[family])
            raise RuntimeError(
                f"Backend '{requested}' cannot solve a {family.value.upper()} model; "
                f"use one of: {usable}."
            )
        return requested
    for candidate in _FAMILY_BACKENDS[family]:
        if is_backend_available(candidate):
            return candidate
    raise RuntimeError(
        "No supported OR solver backend found. Install `scipy`, `ortools` or `cvxpy`."
    )


class BaseOptimizationSolver[TRequest: BaseModel](ABC):
    """Abstract base solver ensuring uniform timing, typing, and result shape."""

    model_name: OptimizationModelName
    request_type: ClassVar[type[BaseModel]]
    problem_family: ProblemFamily = ProblemFamily.MILP

    def __init__(self, backend: SolverBackend | None = None) -> None:
        self.backend = resolve_backend(backend, family=self.problem_family)

    def solve(self, request: TRequest) -> OptimizationResult:
        """Validate the request type, execute optimization, and attach wall-clock time."""
        validated = self.request_type.model_validate(request)
        t0 = time.perf_counter()
        result = self._solve_impl(validated)  # type: ignore[arg-type]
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
