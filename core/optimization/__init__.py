"""Rita Operations Research Engine (`core/optimization`)."""

from core.optimization.base import (
    BaseOptimizationSolver,
    ProblemFamily,
    SolverBackend,
    estimate_milp_marginal_value,
    is_backend_available,
    resolve_backend,
)
from core.optimization.models.budget_allocation import BudgetAllocationSolver
from core.optimization.models.templates import (
    InventoryCashflowSolver,
    PricingProductMixSolver,
    SalesCapacitySolver,
)
from core.optimization.registry import OptimizationRegistry

__all__ = [
    "BaseOptimizationSolver",
    "BudgetAllocationSolver",
    "InventoryCashflowSolver",
    "OptimizationRegistry",
    "ProblemFamily",
    "PricingProductMixSolver",
    "SalesCapacitySolver",
    "SolverBackend",
    "estimate_milp_marginal_value",
    "is_backend_available",
    "resolve_backend",
]
