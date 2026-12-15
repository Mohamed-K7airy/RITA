# core/optimization
**Owner:** سمعان

Deterministic Operations Research (OR) engine using **SciPy HiGHS**, **Google OR-Tools** and **CVXPY**, with strict Pydantic v2 requests, exact/bounded **Shadow Prices**, **Optimal Uplift**, and **Elastic Infeasibility Relaxation**.

## Mathematical Specification
- [`docs/specs/or_models_spec.md`](../../docs/specs/or_models_spec.md)

## Current Status
- ✅ `base.py`: `BaseOptimizationSolver`, `SolverBackend`, `ProblemFamily`, `resolve_backend`, `estimate_milp_marginal_value`.
- ✅ `infeasibility.py`: Bilingual EN/AR relaxation & shadow-price diagnostics.
- ✅ `models/budget_allocation.py`: **Model #1 (`BudgetAllocationSolver`)** — LP over `BudgetAllocationRequest`, verified plan, exact duals, shared elastic path.
- ✅ `registry.py`: Approved solver registry consumed by `core/orchestrator`.
- ✅ `models/_shared.py`: declarative `MilpSpec`, validated MILP/LP wrappers (`check_vector`, `SolveStatus`), one-deadline `SolveBudget`, provenance-labelled sensitivity, shared weighted-slack relaxation (`solve_elastic`), uplift helpers, decimal flooring.
- ✅ `models/pricing_product_mix.py`: **Model #2 (`PricingProductMixSolver`)** — MILP over `PricingProductMixRequest` (tier selection, inventory, blended margin floor, elastic floor program).
- ✅ `models/inventory_cashflow.py`: **Model #3 (`InventoryCashflowSolver`)** — MILP / newsvendor over `InventoryCashflowRequest` (MOQ binaries, working capital, storage).
- ✅ `models/sales_capacity.py`: **Model #4 (`SalesCapacitySolver`)** — LP over `SalesCapacityRequest` (weekly hours assignment, exact duals).
- ✅ `models/templates.py`: re-export shim keeping the original import paths stable.

## Strict Input Contracts
Every request model (`BudgetAllocationRequest`, `PricingProductMixRequest`, `InventoryCashflowRequest`, `SalesCapacityRequest`) and every nested input model (`ChannelSpec`, `ResponseSegment`, `PricingCandidateOffer`, `InventorySKUSpec`, `SalesTaskSegment`) is strict: `ConfigDict(extra="forbid", strict=True)`. A model rejects what it does not name, and it rejects type drift instead of repairing it (`"10.5"` is not a `float`, `True` is not a `1.0`). Cross-field rules live on the owning model: `unit_cost < selling_price`, `inventory_limits_by_sku` may only name a known SKU, ids are unique. `BaseOptimizationSolver.solve` validates against the concrete solver's `request_type`, so a mismatched request raises `pydantic.ValidationError`.

JSON conversion happens in one place, and only there:

```python
from core.contracts import parse_optimization_request

request = parse_optimization_request("sales_capacity", payload)  # the only coercion point
```

`parse_optimization_request(model_name, payload)` converts strings to `float`/`int`/`bool` and to `StrEnum` members once, against the target model's own annotations, and leaves anything the model must reject untouched. Orchestrator and gateway code should call it; the models themselves never coerce.

## Solver Backends

| `SolverBackend` | Package | Family | Runs |
|---|---|---|---|
| `scipy_highs` | SciPy HiGHS | LP + MILP | default for all four models |
| `ortools_glop` | OR-Tools GLOP | LP | Models #1, #4 |
| `ortools_scip` | OR-Tools SCIP | MILP | Models #2, #3 |
| `ortools_cbc` | OR-Tools CBC | MILP | Models #2, #3 |
| `cvxpy` | CVXPY (CLARABEL for LPs, SciPy/HiGHS for MILPs) | LP + MILP | all four models |

`resolve_backend(preferred, family=...)` checks the backend against the model family, so a MILP
model refuses an LP-only backend when it is constructed instead of failing inside a solve. The
whole engine can be moved onto another backend for a run with `RITA_OR_BACKEND`:

```powershell
$env:RITA_OR_BACKEND = "ortools"   # GLOP for the LPs, SCIP for the MILPs
$env:RITA_OR_BACKEND = "cvxpy"     # CLARABEL for the LPs, SciPy/HiGHS for the MILPs
pytest
```

Accepted values: `highs`, `glop`, `scip`, `cbc`, `cvxpy`, the full backend names, and `ortools`.
Every backend's vectors go through the same `check_vector` validation, so a backend change can
never bypass the plan check. CVXPY exposes no duals for a MIP, so Models #2 and #3 keep
finite-difference sensitivity there; Models #1 and #4 get exact LP duals from CLARABEL.

## Fields Every Model Publishes
| Field | Meaning |
|---|---|
| `plan_verified` / `plan_max_violation` | the reported plan was re-checked against every row and bound it was built from; the worst violation found |
| `solver_status_code` | the backend's own status code, next to the mapped `status` |
| `solve_measured_ms` | measured wall clock for the whole solve, all stages included |
| `sensitivity_measured_rows` / `sensitivity_unmeasured_rows` | rows whose shadow price was measured, and tight rows the deadline could not pay for (omitted, never a fake zero) |
| `sensitivity_available` / `sensitivity_time_ms` | whether any row was measured, and the measured time spent on the perturbation solves |
| `baseline_feasible` | whether the comparison baseline is itself executable |
| `optimal_uplift_verified` / `uplift_negative_allowed` / `uplift_rounding_allowance` | whether the reported optimum was re-derived and dominates the baseline, and whether a negative uplift is an honest comparison rather than a defect |
| `relaxed_row_count` / `objective_recomputed` / `mip_gap` | relaxations applied, the objective re-evaluated from the reported plan, and the MIP gap when the backend reports one |

## Run Tests
```powershell
pytest tests/test_optimization_budget.py tests/test_optimization_pricing.py `
       tests/test_optimization_inventory.py tests/test_optimization_sales.py `
       tests/test_optimization_solver_core.py tests/test_optimization_backend_parity.py `
       tests/test_optimization_strict_contracts.py evals/property_tests
```

MILP models (#2, #3) need `scipy >= 1.9` (`scipy.optimize.milp`), `ortools` for SCIP/CBC, or
`cvxpy`; the LP models run on SciPy HiGHS by default, on OR-Tools GLOP, or on CVXPY/CLARABEL.

## Acceptance Criteria
1. All 4 models solve in **`< 2 seconds`** (`time_limit_ms <= 2000`), with zero constraint violations in property tests.
2. Every model returns `Optimal Uplift`, a provenance-labelled `ShadowPrice` list, a re-validated plan (`plan_verified`), and `INFEASIBLE_RELAXED` with the repaired plan plus bilingual explanations on conflicting constraints.
3. Mathematical spec updated in `docs/specs/or_models_spec.md` for every model before PR merge.
