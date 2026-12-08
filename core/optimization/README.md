# core/optimization
**Owner:** سمعان

Deterministic Operations Research (OR) engine using **SciPy HiGHS**, **Google OR-Tools**, and **CVXPY**, with strict Pydantic v2 requests, exact/bounded **Shadow Prices**, **Optimal Uplift**, and **Elastic Infeasibility Relaxation**.

## Mathematical Specification
- [`docs/specs/or_models_spec.md`](../../docs/specs/or_models_spec.md)

## Current Status
- ✅ `base.py`: `BaseOptimizationSolver`, `SolverBackend`, `estimate_milp_marginal_value`.
- ✅ `infeasibility.py`: Bilingual EN/AR relaxation & shadow-price diagnostics.
- ✅ `models/budget_allocation.py`: **Model #1 (`BudgetAllocationSolver`)** — working reference model powering the E2E orchestrator.
- ✅ `registry.py`: Approved solver registry consumed by `core/orchestrator`.
- 🔜 `models/templates.py` (**سمعان**): Complete Models #2 (`PricingProductMixSolver`), #3 (`InventoryCashflowSolver`), and #4 (`SalesCapacitySolver`) with strict Pydantic requests from [`core/contracts/optimization.py`](../contracts/optimization.py).

## Run Tests
```powershell
pytest tests/test_optimization_budget.py evals/property_tests/test_budget_invariants.py
```

## Acceptance Criteria
1. All 4 models solve in **`< 2 seconds`** (`time_limit_ms <= 2000`), with zero constraint violations in property tests.
2. Every model returns `Optimal Uplift`, `ShadowPrice` list, and `INFEASIBLE_RELAXED` with elastic slack explanations on conflicting constraints.
3. Mathematical spec updated in `docs/specs/or_models_spec.md` for every model before PR merge.
