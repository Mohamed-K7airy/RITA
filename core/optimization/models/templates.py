"""Starter solver skeletons for OR Models #2, #3, and #4 (Owner: سمعان).

Follow the exact architectural pattern established by `BudgetAllocationSolver`:
1. Inherit from `BaseOptimizationSolver[<RequestModel>]`.
2. Enforce `< 100ms` solve time budget via `request.time_limit_ms`.
3. For MILP models (#2, #3), use `scipy.optimize.milp` (HiGHS) or OR-Tools CP-SAT/SCIP,
   and compute bounded constraint sensitivities using `estimate_milp_marginal_value`.
4. Add Hypothesis / randomized property tests in `evals/property_tests/`.
"""

from __future__ import annotations

from core.contracts.optimization import (
    InventoryCashflowRequest,
    OptimizationModelName,
    OptimizationResult,
    PricingProductMixRequest,
    SalesCapacityRequest,
)
from core.optimization.base import BaseOptimizationSolver


class PricingProductMixSolver(BaseOptimizationSolver[PricingProductMixRequest]):
    """Model #2 (MILP): Optimal pricing tiers, bundles, and product mix.

    TODO (سمعان):
        - Decision variables: binary offer/bundle selections & continuous unit volumes.
        - Objective: maximize total contribution margin net of price-elasticity & returns.
        - Constraints: minimum gross margin ratio, inventory availability, bundle integrity.
        - Sensitivity: call `estimate_milp_marginal_value` for binding inventory/margin limits.
    """

    model_name = OptimizationModelName.PRICING_PRODUCT_MIX

    def _solve_impl(self, request: PricingProductMixRequest) -> OptimizationResult:
        raise NotImplementedError(
            "Model #2 (PricingProductMixSolver) is assigned to سمعان. "
            "See `BudgetAllocationSolver` for the reference architecture."
        )


class InventoryCashflowSolver(BaseOptimizationSolver[InventoryCashflowRequest]):
    """Model #3 (MILP / Newsvendor): SKU reorder quantities under cash & MOQ limits.

    TODO (سمعان):
        - Decision variables: q_i >= 0 (reorder qty), y_i in {0, 1} (order placed indicator).
        - Big-M / MOQ linking: MOQ_i * y_i <= q_i <= max_qty_i * y_i.
        - Cash constraint: sum_i (unit_cost_i * q_i) <= working_capital_limit.
        - Optional storage/shelf-life constraints (critical for retail & pharmacies).
        - Objective: maximize expected gross profit minus stockout & overstock holding penalties.
    """

    model_name = OptimizationModelName.INVENTORY_CASHFLOW

    def _solve_impl(self, request: InventoryCashflowRequest) -> OptimizationResult:
        raise NotImplementedError(
            "Model #3 (InventoryCashflowSolver) is assigned to سمعان. "
            "See `BudgetAllocationSolver` for the reference architecture."
        )


class SalesCapacitySolver(BaseOptimizationSolver[SalesCapacityRequest]):
    """Model #4 (LP / Assignment): Sales & CS team weekly hours allocation.

    TODO (سمعان):
        - Decision variables: h_k >= 0 hours allocated to task segment k
          (high-AOV COD confirmations, abandoned carts, repeat-customer reactivation).
        - Objective: maximize verified realized revenue/margin under diminishing returns.
        - Constraints: sum_k h_k <= total_weekly_hours, per-task volume caps.
        - Exact LP dual value gives the dollar value of +1 extra team hour/week.
    """

    model_name = OptimizationModelName.SALES_CAPACITY

    def _solve_impl(self, request: SalesCapacityRequest) -> OptimizationResult:
        raise NotImplementedError(
            "Model #4 (SalesCapacitySolver) is assigned to سمعان. "
            "See `BudgetAllocationSolver` for the reference architecture."
        )
