# HANDOVER: RITA OR engine (core/optimization)

This document is for the people who consume the engine (orchestrator, gateway, trust layer) and
for whoever maintains it next. It covers what changed, how to pick a backend, what each result
field means, and where the engine stops.

## Run it

Requires Python 3.12 (the code uses `StrEnum` and `datetime.UTC`).

```bash
python -m pip install -e ".[dev]"      # pydantic, scipy, ortools, cvxpy, pytest, hypothesis, ruff
pytest                                  # tests/ and evals/ are both collected (pyproject testpaths)
ruff check .
```

The suite that covers this work is 139 tests in `tests/test_optimization_*.py` and
`evals/property_tests/*`; the whole repository suite is 156 tests.

## Selecting a solver backend

Five backends, chosen per solver instance or per process:

```python
from core.optimization.base import SolverBackend
from core.optimization.models.sales_capacity import SalesCapacitySolver

solver = SalesCapacitySolver(backend=SolverBackend.CVXPY)   # explicit
```

```bash
RITA_OR_BACKEND=cvxpy pytest        # whole run: CLARABEL for the LPs, SciPy/HiGHS for the MILPs
RITA_OR_BACKEND=ortools             # GLOP for the LPs, SCIP for the MILPs
```

| Backend | Package | Family | Notes |
|---|---|---|---|
| `scipy_highs` | SciPy HiGHS | LP + MILP | default; exact LP duals |
| `ortools_glop` | OR-Tools GLOP | LP | exact LP duals |
| `ortools_scip` | OR-Tools SCIP | MILP | no duals |
| `ortools_cbc` | OR-Tools CBC | MILP | no duals |
| `cvxpy` | CVXPY (CLARABEL / SciPy) | LP + MILP | exact LP duals from CLARABEL, no MILP duals |

`resolve_backend(preferred, family=...)` rejects a backend from the wrong family when the solver
is constructed, so a MILP model handed GLOP fails immediately instead of inside a solve. With no
backend named, the first installed backend of the model's family is used, in the order above.
Accepted `RITA_OR_BACKEND` values: `highs`, `scipy`, `glop`, `scip`, `cbc`, `cvxpy`, `ortools`, and
the full backend names.

Every backend's answer goes through the same `check_vector` validation: rows, bounds, integrality
and the objective are recomputed from the original matrices, and a vector that fails becomes
`ERROR` rather than a plan.

## What changed, per model

**Contracts (`core/contracts/optimization.py`).** All four request models and every nested input
model are strict: `ConfigDict(extra="forbid", strict=True)`. Cross-field validators reject
`unit_cost >= selling_price`, an `inventory_limits_by_sku` key that is not a declared SKU, and
duplicate channel / offer / SKU / task ids. `BaseOptimizationSolver.solve` validates the request
against the solver's `request_type`, so a mismatched request raises `ValidationError`.
> **Integration note for Stream 1 (`core/orchestrator`):** Because `core/contracts/optimization.py`
> now enforces `strict=True`, any caller building requests from JSON/untyped dicts (strings for
> numbers or enum values) should convert once via `parse_optimization_request(model_name, payload)`.

**Model #1, budget allocation.** Brought onto the same plumbing as the other three: the reported
plan is re-validated (`plan_verified`, `plan_max_violation`), the four sensitivity provenance
fields are published, and an infeasible request runs the shared weighted-slack program over
`total_budget_max`, `working_capital_limit`, `monthly_fulfilment_capacity_orders` and
`target_min_net_profit`. For structural infeasibility (minimum spends exceeding ceilings), the
model re-solves at the relaxed limits and returns `INFEASIBLE_RELAXED` with the repaired plan;
for an unreachable `target_min_net_profit`, it returns `INFEASIBLE_RELAXED` with the best
achievable plan under current limits plus the relaxation report showing what would be needed to
reach the target. The model maths (concave piecewise response, prefix locks) is untouched.

**Model #2, pricing and product mix.** The margin-floor conflict is now solved by an elastic LP
(`_elastic_floor_violation`): total net revenue is pinned to 1 so the ratio row is linear, demand
and inventory stay hard, offers that cannot sell at a positive contribution are pinned to 0, and
the objective is the floor's slack. That LP is authoritative. The closed form
(`floor - max sellable ratio`) is kept as a documented fast path for when the elastic LP returns
nothing. The repaired floor is re-solved and the plan is verified.

**Model #3, inventory and cashflow.** Uplift provenance only: `baseline_feasible`,
`optimal_uplift_verified`, `uplift_negative_allowed`, `uplift_rounding_allowance`, plus a guard
that fails the solve rather than report an optimum that does not dominate a feasible baseline.
No maths change.

**Model #4, sales capacity.** Same uplift provenance and guard as #3. No maths change.

**CVXPY as the third engine.** New `_solve_lp_cvxpy` (CLARABEL, tolerances tightened to 1e-10) and
`_solve_milp_cvxpy` (CVXPY's SCIPY interface) in `models/_shared.py`, wired into `run_lp`,
`solve_milp` and `solve_elastic`, so all four models run on CVXPY. Objectives match HiGHS, GLOP,
SCIP and CBC to the last reported digit on every fixture, with `plan_verified = 1`. Running the
whole suite on CVXPY exposed one real defect, now fixed: CLARABEL's elastic slack can land a few
1e-8 below the true minimum, which made every repaired solve infeasible, so relaxed limits now
carry a 1e-6 relative `slack_safety_margin`.

**The single coercion point.** `parse_optimization_request(model_name, payload)` in
`core/contracts/optimization.py`, re-exported from `core.contracts`, is the only place a JSON
payload is converted:

```python
from core.contracts import parse_optimization_request

request = parse_optimization_request("pricing_product_mix", payload)
```

It walks the payload once against the target model's own annotations and converts strings to
`float` / `int` / `bool` and to `StrEnum` members, recursing through `Optional`, `list`, `dict`
and nested models. It does not repair anything the model must reject: a `bool` for a numeric
field, a non-integral `float` for an `int` field, and an unparsable string are all passed through
so validation fails with a field-level error. Orchestrator and gateway code should call it; the
models never coerce. `tests/test_optimization_strict_contracts.py` covers both directions.

## Result fields

`OptimizationResult` keeps its shape. These `decision_variables` keys carry the provenance:

| Field | Meaning |
|---|---|
| `plan_verified` | `1` when the reported plan was re-checked against every row and bound it was built from, `0` otherwise |
| `plan_max_violation` | worst violation found by that check, `0.0` when the plan passes |
| `solver_status_code` | the backend's own status code, next to the mapped `status` |
| `solve_measured_ms` | measured wall clock for the whole solve, every stage included |
| `sensitivity_measured_rows` | rows whose shadow price was measured this solve (`len(shadow_prices)`) |
| `sensitivity_unmeasured_rows` | tight rows the deadline could not pay for; omitted from `shadow_prices`, never a placeholder zero |
| `sensitivity_available` | `1` when at least one row was measured, `0` when none was |
| `sensitivity_time_ms` | measured time spent on the perturbation re-solves (`0.0` when the model reads exact duals) |
| `shadow_price_rows` | number of `ShadowPrice` entries returned |
| `baseline_feasible` | `1` when the comparison baseline is itself executable |
| `optimal_uplift_verified` | `1` when the reported optimum was re-derived from the reported plan and dominates the baseline within `uplift_rounding_allowance` |
| `uplift_negative_allowed` | `1` exactly when `baseline_feasible = 0`, the only case where a negative `objective_uplift` is an honest comparison |
| `uplift_rounding_allowance` | tolerance those two flags were evaluated with |
| `relaxed_row_count` | number of rows relaxed on the repaired path |
| `objective_recomputed` | the objective re-evaluated from the reported plan |
| `mip_gap` | MIP gap when the backend reports one (#2, #3) |

Shadow prices carry their provenance as a prefix on `unit_description`, in both languages:
`Measured exact LP dual`, `Estimated by finite difference on the integer model`, or
`Inactive constraint, dual is zero by complementary slackness`.

## Known limits

1. **No duals for a mixed-integer model.** Models #2 and #3 report finite-difference estimates of
   the right-hand derivative on every backend, including CVXPY. An integer program's value
   function is a step function, so those numbers are bounded estimates, labelled as such.
2. **CVXPY has no independent MIP engine here.** `cvxpy.installed_solvers()` is `CLARABEL, SCS,
   SCIPY, HIGHS, GLOP, PDLP, OSQP`; only `SCIPY` and `HIGHS` accept integer variables and both are
   HiGHS underneath, so a CVXPY MILP run is a different modelling layer over the same
   branch-and-bound engine. The CBC (`cylp`) and SCIP (`pyscipopt`) interfaces are not installed.
   CVXPY exposes no dual for a MIP, so sensitivity on that path stays finite-difference.
3. **LP duals are not unique at a degenerate vertex.** Where more rows are tight than the primal has
   degrees of freedom, CLARABEL and HiGHS return different optimal duals for the same primal and
   the same objective. Measured on Model #4 at capacity 120: HiGHS returns 120 (the right
   derivative), CLARABEL returns 141.58, and both are inside the subdifferential interval [120, 180]
   set by the one-hour-up and one-hour-down solves. Treat a published dual as one valid price, not
   the only one, and use the +1/-1 solves when the exact marginal matters. Parity tests assert
   exact dual equality only on unique-dual instances; degenerate ones assert the tight row set, the
   sign, the provenance label and interval membership.
4. **Model #3 scale.** One binary per SKU plus dense matrices. Measured on this box with the
   default 2000 ms budget: 250 SKUs 53 ms, 500 SKUs 148 ms, 1000 SKUs 361 ms (all `OPTIMAL`, gap
   around 2e-5), 2000 SKUs 1.07 s. A 4000-SKU request was killed by the container's memory limit
   (exit 137) before it could report. Treat the dense-matrix footprint as the binding limit in the
   low thousands of SKUs, and expect `FEASIBLE` rather than `OPTIMAL` near the time limit: the
   engine reports the gap it actually reached.
5. **Single-period horizon.** All four models plan one period. There is no multi-period inventory
   carry-over, no cashflow across periods, and no forecast revision inside a solve.
6. **Strict validation raises on malformed input, by design.** A payload with a string where a
   number belongs, a boolean where a number belongs, an unknown field, or a broken cross-field
   rule raises `pydantic.ValidationError`. Convert once through `parse_optimization_request` and
   surface the error to the caller; do not catch and coerce it downstream.
7. **Relaxations are recommendations, not edits.** `INFEASIBLE_RELAXED` reports the limits the
   engine had to move and the plan at those limits. Nothing is written back to the business's
   configuration.
8. **`OptimizationStatus` has no `UNBOUNDED` member.** An unbounded backend result is reported as
   `ERROR` with a reason that says "unbounded", and `solver_status_code` carries the raw code (3).
   The public contracts all carry finite ceilings, so this is unreachable through the API today.
9. **`ShadowPrice` has no provenance field and `OptimizationResult` has no message field.** The
   provenance travels on `unit_description`; bilingual failure reasons travel in
   `relaxation_report.reason`, which the orchestrator currently renders only for
   `INFEASIBLE_RELAXED`.
10. **Model #2 has no bundle dimension.** `PricingCandidateOffer` carries no bundle composition, so
    "offer integrity" is the contract's one-tier-per-SKU rule. **Model #4 has no employee
    dimension.** It allocates task hours and makes no claim about who works them.

## Tests

| Suite | Tests | What it proves |
|---|---|---|
| `tests/test_optimization_budget.py` | 8 | model #1 maths, prefix locks, ceilings, relaxation |
| `tests/test_optimization_pricing.py` | 11 | tier uniqueness, inventory and floor feasibility, elastic floor against the closed form, bisection threshold, negative stock input |
| `tests/test_optimization_inventory.py` | 13 | MOQ fixed-charge rule, cash and storage ceilings, newsvendor rule, uplift assertions including the negative-uplift case |
| `tests/test_optimization_sales.py` | 11 | bound compliance, exact dual of one team hour, elastic relaxation, uplift assertions including the negative-uplift case |
| `tests/test_optimization_solver_core.py` | 16 | vector re-validation, status taxonomy, one deadline across stages, sensitivity provenance and omission, timing inside the budget |
| `tests/test_optimization_backend_parity.py` | 28 | same verified optimum on HiGHS, GLOP, SCIP, CBC and CVXPY; dual parity on unique-dual LPs; value-function parity on a degenerate one; CVXPY status map and integer-bound snapping; elastic solve honouring the selected backend |
| `tests/test_optimization_strict_contracts.py` | 38 | strict types and `extra="forbid"`, the adapter as the only coercion point, cross-field validators, wrong request type |
| `evals/property_tests` | 14 | 200 + 150 + 150 + 200 seeded instances plus Hypothesis properties (Model #1 monotonicity and elastic target, model #3 and #4 invariants) |

Whole suite: 156 passed. Lint: `ruff check .` passes with the repository's own config
(`E`, `F`, `I`, `UP`, `B`, `SIM`, line length 100). `ruff format --check` reports diffs, including
in three files this work never touched (`core/orchestrator/adapters.py`,
`core/orchestrator/graph.py`, `core/trust/verifier.py`), so formatting is not this repository's
gate and this work did not reformat the tree.
