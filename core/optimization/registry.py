"""Approved OR Solver Registry — prevents arbitrary code generation by the LLM."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel

from core.contracts.optimization import OptimizationModelName, OptimizationResult
from core.optimization.base import BaseOptimizationSolver, SolverBackend
from core.optimization.models.budget_allocation import BudgetAllocationSolver
from core.optimization.models.templates import (
    InventoryCashflowSolver,
    PricingProductMixSolver,
    SalesCapacitySolver,
)


class OptimizationRegistry:
    """Central registry mapping approved OptimizationModelName -> deterministic solver."""

    def __init__(self, backend: SolverBackend | None = None) -> None:
        self._solvers: dict[OptimizationModelName, BaseOptimizationSolver[Any]] = {
            OptimizationModelName.BUDGET_ALLOCATION: BudgetAllocationSolver(backend=backend),
            OptimizationModelName.PRICING_PRODUCT_MIX: PricingProductMixSolver(backend=backend),
            OptimizationModelName.INVENTORY_CASHFLOW: InventoryCashflowSolver(backend=backend),
            OptimizationModelName.SALES_CAPACITY: SalesCapacitySolver(backend=backend),
        }

    def register(
        self,
        model_name: OptimizationModelName,
        solver: BaseOptimizationSolver[Any],
    ) -> None:
        """Register or replace a solver implementation."""
        self._solvers[model_name] = solver

    def get(self, model_name: OptimizationModelName) -> BaseOptimizationSolver[Any]:
        """Fetch an approved solver by model name."""
        if model_name not in self._solvers:
            raise KeyError(f"Optimization model '{model_name}' is not registered.")
        return self._solvers[model_name]

    def list_models(self) -> list[OptimizationModelName]:
        """Return all registered optimization model identifiers."""
        return list(self._solvers.keys())

    def solve(
        self,
        model_name: OptimizationModelName,
        request: BaseModel,
    ) -> OptimizationResult:
        """Run a registered optimization model safely."""
        return self.get(model_name).solve(request)
