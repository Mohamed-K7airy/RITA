# Operations Research Mathematical Specifications (`core/optimization`)

**Owner:** سمعان (`core/optimization`)  
**Consumers:** يوسف مصطفى (`core/orchestrator`) • أمير (`core/trust` & `evals`)  
**Locked Contracts:** [`core/contracts/optimization.py`](../../core/contracts/optimization.py)  
**Global SLA:** Solve time **< 2,000ms** (`time_limit_ms <= 2000`), zero constraint violations, exact/bounded Shadow Prices, and Elastic Infeasibility Relaxation (`INFEASIBLE_RELAXED`).

## Implementation map

| Model | Module | Class | Solver |
|---|---|---|---|
| #1 Marketing Budget & Channel Allocation | `models/budget_allocation.py` | `BudgetAllocationSolver` | LP (SciPy HiGHS default, OR-Tools GLOP, CVXPY) |
| #2 Pricing, Bundles & Product Mix | `models/pricing_product_mix.py` | `PricingProductMixSolver` | MILP (SciPy HiGHS `milp` default, OR-Tools SCIP / CBC, CVXPY) |
| #3 SKU Reorder & Cashflow | `models/inventory_cashflow.py` | `InventoryCashflowSolver` | MILP (SciPy HiGHS `milp` default, OR-Tools SCIP / CBC, CVXPY) |
| #4 Sales & CS Capacity Allocation | `models/sales_capacity.py` | `SalesCapacitySolver` | LP (SciPy HiGHS default, OR-Tools GLOP, CVXPY) |

`models/templates.py` is now a re-export shim so `registry.py` and `core/optimization/__init__.py` keep their import paths.
Shared MILP/LP plumbing (declarative `MilpSpec`, status mapping, time-budget split, decimal flooring) lives in `models/_shared.py`.

### Shared output conventions (all four models)

`OptimizationResult` is one shape for every model, so the field meaning per model is fixed here:

| Field | Model #1 | Model #2 | Model #3 | Model #4 |
|---|---|---|---|---|
| `allocations[].channel_id` | channel id | `offer_id` | `sku_id` | `task_id` |
| `current_spend` / `optimal_spend` | ad spend | gross revenue | cash committed to the purchase order | realized margin |
| `expected_orders_current/optimal` | orders | units sold | expected units sold | weekly hours |
| `expected_profit_contribution_*` | net profit | contribution margin net of returns | expected gross profit net of penalties | realized margin |
| `decision_variables` | `spend:<channel>` | `active:` / `units:` / `unit_contribution:` / `unit_margin_ratio:` per offer | `order_qty:` / `units_sold:` / `stockout_units:` / `leftover_units:` / `cash_used:` per SKU | `hours:` / `margin_per_hour:` / `realized_margin:` per task |

`baseline_objective`, `optimal_objective` and `objective_uplift` are always recomputed by re-evaluating the reported plan deterministically (never copied from raw solver arithmetic), so the trust layer can re-derive every number.
Sensitivity provenance is four fields, one per question a consumer can ask:

| Field | Meaning |
|---|---|
| `sensitivity_measured_rows` | number of rows whose shadow price was measured on this solve, i.e. `len(shadow_prices)` |
| `sensitivity_unmeasured_rows` | number of tight rows the deadline could not pay for; they are omitted from `shadow_prices`, never emitted as a placeholder zero |
| `sensitivity_available` | `1` when at least one row was measured, `0` when none was |
| `sensitivity_time_ms` | measured milliseconds spent on the perturbation re-solves (`0.0` when the model reads exact duals from a single LP solve) |

Uplift is published with the same discipline. `optimal_uplift_verified` is `1` only when the reported optimum was re-derived from the reported plan and dominates the baseline by more than `uplift_rounding_allowance`; `uplift_negative_allowed` is `1` exactly when `baseline_feasible = 0`, the only case in which a negative `objective_uplift` is an honest comparison rather than a defect. `uplift_rounding_allowance` is the tolerance those two flags were evaluated with.

### Strict input contracts and the single coercion point

All four request schemas, plus `ChannelSpec`, `ResponseSegment`, `PricingCandidateOffer`, `InventorySKUSpec` and `SalesTaskSegment`, carry `ConfigDict(extra="forbid", strict=True)`. A model therefore rejects anything its contract does not name, and it rejects type drift instead of repairing it: `"10.5"` is not a `float`, `1` is not a `bool`, `True` is not a `1.0`, and a currency string is not a `Currency` member.

Cross-field rules are enforced by validators on the model that owns them:

| Rule | Model |
|---|---|
| `unit_cost < selling_price` on every offer | `PricingCandidateOffer` |
| `inventory_limits_by_sku` may only name a SKU that appears in `candidate_offers` | `PricingProductMixRequest` |
| channel ids, offer ids, SKU ids and task ids are unique | `BudgetAllocationRequest`, `PricingProductMixRequest`, `InventoryCashflowRequest`, `SalesCapacityRequest` |

`BaseOptimizationSolver.solve` validates the incoming object against the concrete solver's `request_type` before anything is solved, so handing Model #4 a `PricingProductMixRequest` raises `pydantic.ValidationError`, never an `AttributeError` from inside a solve.

Conversion from JSON happens in exactly one place: `core.contracts.optimization.parse_optimization_request(model_name, payload)`, re-exported from `core.contracts`. It walks the payload once against the target model's own annotations (`_coerce_payload` / `_coerce_scalar`), converting a string to `float`, `int` or `bool`, a string to the matching `StrEnum` member, and recursing through `Optional`, `list`, `dict` and nested models. It deliberately does **not** repair values the model must reject: a `bool` is left untouched for a numeric field, a non-integral `float` is left untouched for an `int` field, and an unparsable string is passed through so validation fails with a field-level error. `tests/test_optimization_strict_contracts.py` asserts both halves: the adapter turns `"10.5"` into `10.5`, and the model rejects `"10.5"` when it is handed over without the adapter.

### Solver plumbing notes (shared by all four models)

These notes live here because the module docstrings are deliberately kept to one line of code documentation.

1. **Status mapping.** `scipy.optimize.milp` returns 0 optimal, 1 iteration/time limit reached, 2 infeasible, 3 unbounded, 4 other; `scipy.optimize.linprog` uses the same code numbering. Each code is mapped to an internal `SolveStatus` (`OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, `UNBOUNDED`, `ERROR`) and only then to the public enum. `FEASIBLE` means a limit was hit and a verified incumbent was returned; it is never reported as `OPTIMAL`. A limit hit with no usable incumbent is `ERROR`, not `INFEASIBLE`, because running out of time proves nothing about feasibility.
2. **Every returned vector is re-validated.** `_shared.check_vector` recomputes, from the original matrices: every `a_ub @ x <= b_ub` row, every bound, the integrality of every integer column, and `c @ x`, which it also compares against the objective the backend reported. A vector that fails any check is never reported as a plan: the solve is downgraded to `ERROR` with the failing checks named in the message. This is why a status-0 answer is not trusted on the backend's word.
3. **One deadline covers the strict solve and every sensitivity re-solve.** `_shared.SolveBudget` starts a wall clock at the top of `_solve_impl`; each stage asks for `remaining - reserve` capped at 800 ms (strict solve) or 250 ms (one perturbation), with a 10 ms floor because HiGHS startup dominates below that. `decision_variables["solve_measured_ms"]` reports the measured total and `["sensitivity_time_ms"]` the part spent on re-solves. Requests below ~20 ms can still overrun by the fixed backend overhead; the measured figure is reported rather than hidden.
4. **Sensitivity is reported with its provenance, never as a fake zero.** LP models (#4) read exact duals from HiGHS. Integer models (#2, #3) estimate the right-hand derivative by re-solving with one row relaxed, which is a bounded estimate because an integer program's value function is a step function. Each `ShadowPrice.unit_description` is prefixed with how the number was obtained: `Measured exact LP dual`, `Estimated by finite difference on the integer model`, or `Inactive constraint, dual is zero by complementary slackness` (a row with positive slack provably has a zero dual, so that zero is a measured fact, not a placeholder). A tight row whose perturbation could not be afforded or failed is **omitted** from `shadow_prices` and counted in `decision_variables["sensitivity_unmeasured_rows"]`, so no consumer can read an unmeasured row as a real zero.
5. **Reporting arithmetic.** Volumes are floored to 4 decimals, hours to 4 decimals, and order quantities are integers before the objective is recomputed, so a reported plan can never exceed the demand, inventory, storage, cash or capacity row it was capped by. The cost is a sub-0.01 gap between the backend's internal optimum and the reported objective. Every model then re-checks its own reported plan against the limits it actually used and publishes `decision_variables["plan_verified"]` (1/0) and `["plan_max_violation"]`; a plan that fails the check is not returned as a plan.
6. **LP duals are right derivatives.** For Model #4 the reported dual of `total_weekly_hours` is the derivative of a concave piecewise-linear value function at the current capacity, so a full extra hour can gain slightly less when the marginal task hits its own ceiling inside that hour, and one hour less can cost more than the dual. Tests assert exact equality on an instance with no intervening breakpoint, the right-derivative identity on a second instance, and the concavity bound across randomised instances.
7. **Model #2 assumptions.** "Offer integrity" is at most one active price tier per SKU, because `PricingCandidateOffer` carries no bundle composition, so a cross-SKU bundle cannot be described by the locked contract. The margin ratio is measured on net (after-return) revenue, the conservative reading of "gross margin", and demand/volumes are treated as continuous expectations. Candidate demand is an input estimate per price tier, not a fitted demand curve: the model chooses among the prices it is given and cannot extrapolate to an unlisted price.
8. **Model #3 assumptions.** Holding cost is charged on all leftover stock including stock already on hand, which is physically right but means the reported objective is expected profit for the period, not incremental profit versus doing nothing. The big-M in the MOQ link is the real `max_order_qty`, not an arbitrary constant, which keeps the LP relaxation tight. `z_i` needs no binary because its objective coefficient `m_i + h_i + p_i` is strictly positive.
9. **Model #4 assumption.** The contract carries one linear margin rate per task, so the objective is linear in hours; piecewise diminishing returns per task would need new contract fields and is deliberately not invented. The model allocates *task* hours: it has no employee dimension, so it is not a per-employee roster and makes no claim about who works which hour.

### CVXPY engine (third backend, all four models)

`SolverBackend.CVXPY` is a first-class backend: it is in both family lists, in `_BACKEND_ALIASES` (so `RITA_OR_BACKEND=cvxpy` selects it for a whole run), and `is_backend_available` checks for the `cvxpy` package.

| Family | CVXPY solver | Duals | Notes |
|---|---|---|---|
| LP (#1, #4) | `CLARABEL` | exact, read from `row_constraint.dual_value` and negated to the `dual = -marginal` convention | matches HiGHS row by row on instances with a unique dual |
| MILP (#2, #3) | `SCIPY` (SciPy's HiGHS through CVXPY) | none: CVXPY exposes no dual for a MIP | `mip_gap` is read from `solver_stats.extra_stats` and published like every other backend |

What CVXPY cannot do in this environment, stated exactly rather than papered over:

1. **No independent open-source MIP engine.** `cvxpy.installed_solvers()` here is `CLARABEL, SCS, SCIPY, HIGHS, GLOP, PDLP, OSQP`. Only `SCIPY` and `HIGHS` accept integer variables, and both are HiGHS underneath, so a CVXPY MILP run is a different modelling layer over the same branch-and-bound engine, not a different engine. The CBC (`cylp`) and SCIP (`pyscipopt`) interfaces are not installed. The engine uses `SCIPY` because it returns a machine-readable `mip_gap`; the `HIGHS` interface returns an opaque `HighsInfo` object.
2. **No duals on the MILP path**, so Models #2 and #3 keep finite-difference sensitivity on CVXPY exactly as on SCIP and CBC.
3. **Duals are not unique at a degenerate vertex.** On an LP where more rows are tight than the primal has degrees of freedom, CLARABEL and HiGHS return different optimal duals for the same primal and the same objective (measured on Model #4 at capacity 120: HiGHS returns the right derivative 120, CLARABEL returns 141.58, and both lie inside the subdifferential interval [120, 180] set by the one-hour-up and one-hour-down solves). The engine publishes whichever optimal dual the backend returns, the parity tests assert exact dual equality only on unique-dual instances, and the degenerate cases are asserted on what is determined: the tight row set, the sign, the provenance label and membership of the subdifferential interval.
4. **`time_limit` is a hint in seconds.** The measured solve time is published in `solve_measured_ms`, so the SLA claim rests on the measurement rather than on the option being honoured.
5. **Interior-point slacks need a margin.** CLARABEL returns an elastic slack that can sit a few 1e-8 below the true minimum (measured 9.99999997 for a required 10), and CLARABEL's LP tolerances are tightened to 1e-10 to keep that error small. The repaired limits additionally carry a 1e-6 relative `slack_safety_margin`, so a short slack can never make the repair solve infeasible. Without the margin, the relaxed path on CVXPY reported `ERROR` for every infeasible request.

Parity measured on the fixtures in `tests/test_optimization_backend_parity.py` (20 timed repetitions per case after one warm-up, wall clock per `solve()`, p50):

| Model | HiGHS | GLOP | SCIP | CBC | CVXPY | Objective (all backends) |
|---|---|---|---|---|---|---|
| #1 budget, unique dual | 1.51 ms | 0.19 ms | LP only | LP only | 3.98 ms | 360.00 |
| #2 pricing, 2 SKUs / 3 offers | 19.49 ms | MILP only | 9.27 ms | 4.12 ms | 30.84 ms | 83853.10 |
| #3 inventory, 2 SKUs | 20.67 ms | MILP only | 8.24 ms | 3.40 ms | 31.28 ms | 2700.00 |
| #4 sales, 2 tasks, unique dual | 1.53 ms | 0.23 ms | LP only | LP only | 3.58 ms | 18000.00 |

Every plan above is `plan_verified = 1` and every objective agrees to the last reported digit across backends.

### Elastic infeasibility relaxation (Models #1, #3 and #4)

`_shared.solve_elastic` is one weighted-slack program shared by the two models that can be genuinely infeasible:

* every relaxable row gets its own non-negative slack column and enters as `a^T x - s <= b` (a floor `x >= L` is written `-x <= -L`, so its slack is the amount the floor is released by);
* the objective is `min sum_i w_i s_i` with `w_i` normalised by the row's own size, so the cheapest business fix wins rather than the numerically smallest one;
* hard rows stay hard: Model #3 keeps the order ceiling, the sales-availability link and the bounds; Model #4 keeps every task ceiling;
* the slacks are converted back into the owner's units (extra capital, extra storage units, lower MOQ, extra team hours, released minimum hours), and the original model is **re-solved** at those relaxed limits, so the returned plan is the profit-maximising plan under the recommendation rather than the slack-minimising plan;
* the repaired plan is re-validated against the repaired limits before it is returned (`plan_verified`), and the result carries `INFEASIBLE_RELAXED` with the bilingual explanation;
* every relaxed limit carries `_shared.slack_safety_margin` (1e-6 relative), so an interior-point slack that lands a hair below the true minimum cannot push the repair solve into infeasibility;
* Model #4 multiplies the minimum-hour weights by `1.001`, a documented tie-break: when releasing a committed minimum and buying an extra hour cost the same, the recommendation buys the hour, because lowering a committed minimum is a policy decision while hiring is not.

Model #2's row set is never structurally infeasible: with `v >= 0`, the demand link, the one-tier row and the inventory row are all satisfiable at `v = 0`. Its only conflict is economic (the blended margin floor sits above every sellable offer's own ratio), so its elastic program is written for that one row instead of going through `solve_elastic`: `_elastic_floor_violation` minimises the floor's slack over a net-revenue-normalised LP in which total net revenue is pinned to 1 (which linearises the ratio row), demand and inventory stay hard, offers that cannot sell at a positive contribution are pinned to 0, and the slack is the amount by which the achieved blended ratio falls short of the floor. That LP is authoritative. The closed form below is a documented fast path, used only when the elastic LP fails or returns no plan.

---

## Model #1: Marketing Budget & Channel Allocation (`BudgetAllocationModel` — Implemented)
* **Solver:** LP (`SciPy HiGHS` default, `OR-Tools GLOP` or `CVXPY`/CLARABEL)
* **Decision Variables:** $x_{c,s} \in [l_{c,s}, u_{c,s}]$ for channel $c$ and diminishing-returns bracket $s$, with $r_{c,0} \ge r_{c,1} \ge \dots \ge 0$ and greedy prefix-lock $l_{c,s}$ covering `min_spend_c` to prevent segment inversion under binding capacity.
* **Objective:**
  $$\max_{x} \sum_{c,s} \left( m_c \cdot r_{c,s} - 1 \right) x_{c,s} - F_{\text{fixed}}$$
* **Constraints:**
  1. Total budget: $\sum_{c,s} x_{c,s} \le B_{\max}$
  2. Working capital (optional): $\sum_{c,s} (1 + w_c r_{c,s}) x_{c,s} \le W_{\text{cash}}$
  3. Fulfilment capacity (optional): $\sum_{c,s} r_{c,s} x_{c,s} \le K_{\text{orders}}$
  4. Channel ceiling: $\sum_s x_{c,s} \le \text{max\_spend}_c$
* **Outputs:** Optimal channel allocation, `Optimal Uplift`, exact LP dual values (`ShadowPrice`), and Elastic Slack Variable relaxation when `target_min_net_profit` or mandatory minimums are infeasible.
* **Hardening (brought to parity with Models #2-#4, December 2026):**
  * The reported plan is re-checked against the budget, working-capital and fulfilment rows and against every channel ceiling and prefix lock it was built from. `decision_variables["plan_verified"]` is `1` only when every row holds; `plan_max_violation` carries the worst violation found and is `0.0` when the plan passes.
  * Sensitivity provenance is published per solve (`sensitivity_measured_rows`, `sensitivity_unmeasured_rows`, `sensitivity_available`, `sensitivity_time_ms`). Model #1 reads exact LP duals from the single solve, so `sensitivity_time_ms` is `0.0`, `sensitivity_unmeasured_rows` is `0.0`, and every `ShadowPrice` is labelled `Measured exact LP dual` or `Inactive constraint, dual is zero by complementary slackness`.
  * Infeasibility goes through the shared weighted-slack program (`_shared.solve_elastic`): slacks on `total_budget_max`, `working_capital_limit`, `monthly_fulfilment_capacity_orders` and `target_min_net_profit`, with the per-channel ceilings and prefix locks kept hard. The relaxed limits are re-solved, the repaired plan is re-validated, and the result is returned as `INFEASIBLE_RELAXED` with bilingual entries naming the extra budget, working capital, orders or the profit target to lower.
  * `evals/property_tests/test_budget_invariants.py` carries the 200 seeded instances plus two Hypothesis properties: monotonicity in `total_budget_max` with `plan_verified = 1` on both solves, and the elastic path (an unreachable `target_min_net_profit`) returning `INFEASIBLE_RELAXED` with `plan_verified = 1` and `target_min_net_profit` among the relaxations.

---

## Model #2: Pricing, Bundles & Product Mix (`PricingProductMixModel` — Implemented)
* **Request Schema:** `PricingProductMixRequest` (`PricingCandidateOffer`)
* **Solver:** MILP (`scipy.optimize.milp` HiGHS default, `OR-Tools SCIP` / `CBC`, or `CVXPY`/SCIPY)
* **Sets:** offers $o \in O$ (a price tier of one SKU, or a bundle priced as one line), SKUs $k$, offers of SKU $k$ noted $O_k$.
* **Parameters:** price $p_o$, landed cost $c_o$, expected return rate $r_o \in [0,1]$, expected demand $d_o$, inventory limit $I_k$, margin floor $\rho$ (`min_gross_margin_ratio`).
* **Derived:** net revenue per shipped unit $n_o = p_o(1-r_o)$, contribution per unit $m_o = n_o - c_o$, own ratio $q_o = m_o / n_o$.
* **Decision Variables:**
  * $z_o \in \{0,1\}$ — offer $o$ is active this month.
  * $v_o \ge 0$ — units of offer $o$ sold (shipped).
* **Objective:**
  $$\max_{z,v} \sum_{o \in O} m_o \, v_o$$
* **Constraints:**
  1. Demand / activation link: $v_o \le d_o \, z_o \quad \forall o$
  2. Offer integrity (one tier per SKU): $\sum_{o \in O_k} z_o \le 1 \quad \forall k$
  3. Inventory availability: $\sum_{o \in O_k} v_o \le I_k \quad \forall k$ with a declared limit
  4. Minimum blended gross margin: $\sum_o \left(\rho\, n_o - m_o\right) v_o \le 0$, i.e. $\sum_o m_o v_o \ge \rho \sum_o n_o v_o$
* **Baseline:** each SKU's current offer (`is_current_offer`) at full demand, clipped by its inventory limit; SKUs without a current offer contribute nothing.
* **Outputs:** active tier per SKU, units per offer, contribution margin per offer, blended margin ratio (optimal vs baseline), `Optimal Uplift`.
* **Sensitivity:** each tight row is re-solved with one limit moved — `inventory_limit:<sku>` at $+1$ unit, `min_gross_margin_ratio` at $-1$ percentage point (a floor is relaxed downward, so the re-solve lowers $\rho$ and the slope is rescaled to "per 1pp"). These are bounded estimates, labelled `Estimated by finite difference on the integer model`; rows that are not tight are labelled `Inactive` with a proven zero dual; tight rows the deadline could not pay for are omitted and counted in `sensitivity_unmeasured_rows`.
* **Infeasibility strategy:**
  * *Economic*: if the floor is above every sellable offer's own ratio $\max_o q_o$, the strict plan sells nothing. The model runs `_elastic_floor_violation` to get the minimum floor violation any non-empty plan can achieve, re-solves at `floor - violation` (minus a 1e-6 safety margin), and returns the repaired plan with `plan_verified = 1` instead of an empty plan, with the bilingual `build_floor_relaxation` entry (EN/AR) naming the new floor. The documented fast path, used only when the elastic LP returns nothing, is the closed form $\rho - \max_o q_o$: a blended ratio is a volume-weighted average of the offers it uses, so it can never exceed $\max_o q_o$, and a plan using only that offer attains it. `tests/test_optimization_pricing.py` asserts the two agree on 40 randomised instances and that a bisection over the strict solver lands on the reported threshold (0.4223 required reduction, suggested floor 0.527691 on the reference instance).
  * *Input*: a negative `inventory_limits_by_sku` value is reported as a relaxation on that SKU's stock (the minimum correction is the absolute value, bringing the limit to zero), and the plan is re-solved at the corrected limit.
* **Assumptions:** volumes are continuous (units are divisible in expectation); "bundle integrity" is the contract's single-tier-per-SKU rule, because `PricingCandidateOffer` carries no bundle composition; the margin ratio is measured on net (after-return) revenue.
* **Bundle support (explicit):** there are no bundle decision variables and no bundle constraints. A row that bundles SKU A with SKU B cannot be expressed through the locked contract, so the model does not optimise bundles and reports only per-offer tiers and volumes. Calling this "Pricing, Bundles & Product Mix" is a roadmap label, not a claim about the current model.

---

## Model #3: Inventory Reorder & Cashflow under MOQ (`InventoryCashflowModel` — Implemented)
* **Request Schema:** `InventoryCashflowRequest` (`InventorySKUSpec`)
* **Solver:** MILP (`scipy.optimize.milp` HiGHS default, `OR-Tools SCIP` / `CBC`, or `CVXPY`/SCIPY)
* **Parameters per SKU $i$:** purchase cost $c_i$, contribution margin $m_i$, supplier MOQ $\underline{q}_i$, order ceiling $U_i$, current stock $I_{i,0}$, expected demand $d_i$, stockout penalty $p_i$, holding cost $h_i$, storage per item $s_i$, baseline order $q_i^{0}$. Resources: working capital $W$, storage $S$ (optional).
* **Decision Variables:**
  * $q_i \in \mathbb{Z}_{\ge 0}$ — units ordered.
  * $y_i \in \{0,1\}$ — SKU $i$ is ordered at all.
  * $z_i \ge 0$ — expected units sold (auxiliary).
* **Objective:**
  $$\max_{q,y,z} \sum_i \left[ m_i z_i - h_i\left(I_{i,0} + q_i - z_i\right) - p_i\left(d_i - z_i\right) \right]
  \;\equiv\; \min \sum_i \left[ h_i q_i - \left(m_i + h_i + p_i\right) z_i \right] + \text{const}$$
* **Constraints:**
  1. Working capital: $\sum_i c_i q_i \le W$
  2. Storage (optional): $\sum_i s_i \left(I_{i,0} + q_i\right) \le S$
  3. MOQ / fixed-charge linking: $\underline{q}_i \, y_i \le q_i \le U_i \, y_i \quad \forall i$
  4. Sales availability: $z_i \le I_{i,0} + q_i$, with the bound $z_i \le d_i$
* **Newsvendor linearisation:** the objective coefficient of $z_i$ is $m_i + h_i + p_i > 0$, so the maximiser always pushes $z_i$ to its upper limit and $z_i = \min\left(d_i, I_{i,0} + q_i\right)$ holds at the optimum — the "sell the minimum of supply and demand" rule without any extra binary.
* **Baseline:** `baseline_order_qty` per SKU clipped to $U_i$, evaluated with the same expected-profit formula. `decision_variables["baseline_feasible"]` records whether today's plan is executable (affordable, inside storage, made of legal orders), because an unaffordable baseline is not a fair comparison.
* **Outputs:** integer order quantity per SKU, expected units sold / stocked out / left over, cash committed per SKU and in total, cash utilisation, `Optimal Uplift`.
* **Optimal Uplift assertions:** `tests/test_optimization_inventory.py` asserts `optimal_objective >= baseline_objective` with `optimal_uplift_verified = 1` and `uplift_negative_allowed = 0` when the baseline is affordable, and pins the negative-uplift case explicitly: an unaffordable baseline gives `baseline_feasible = 0`, `uplift_negative_allowed = 1`, `optimal_uplift_verified = 0` and `objective_uplift < 0`, rather than leaving that combination to be inferred.
* **Sensitivity:** finite-difference re-solves on `working_capital_limit` and `storage_capacity_units`, perturbed by 1% of the row limit (at least one unit) and applied to the row's own right-hand side (the storage row is written net of stock already on hand, so its right-hand side is $S - \sum_i s_i I_{i,0}$ and may be negative). The value function of an integer program is a step function, so these are labelled bounded estimates; note that one extra storage unit may unlock nothing when `storage_units_per_item` is greater than one, and the reported dual then honestly reads zero.
* **Infeasibility strategy:**
  1. $\underline{q}_i > U_i$ (the supplier minimum cannot fit under the order ceiling): the minimum repair is to lower the MOQ to $U_i$, reported with the difference, and the model re-solves at that MOQ. This is a *profitability* conflict rather than an infeasibility — ordering nothing always satisfies the strict rows — so it is a documented pre-repair, not a claim of general elasticity.
  2. Genuine infeasibility (working capital, or stock on hand above the shelf) is solved by the shared weighted-slack program described above: slacks on the cash row, the storage row and every MOQ row, with the order ceiling and the sales-availability link kept hard. The storage row is no longer clamped to zero when stock already overflows; the elastic slack states the true shortfall $\sum_i s_i I_{i,0} - S$, and the repaired model is re-solved and re-validated.

  In both cases the owner gets the best plan achievable at the repaired limits with `plan_verified = 1`, rather than an error or a silently clamped constraint.

---

## Model #4: Sales & CS Capacity Allocation (`SalesCapacityModel` — Implemented)
* **Request Schema:** `SalesCapacityRequest` (`SalesTaskSegment`)
* **Solver:** LP (`SciPy HiGHS` default, `OR-Tools GLOP` or `CVXPY`/CLARABEL)
* **Parameters per task $k$:** realized margin per hour $v_k$, minimum hours $\ell_k$, maximum hours $u_k$, current hours $cur_k$; weekly capacity $H$.
* **Decision Variables:** $h_k \in [\ell_k, u_k]$ — weekly hours staffed on task $k$.
* **Objective:**
  $$\max_{h} \sum_k v_k h_k$$
* **Constraints:**
  1. Team capacity: $\sum_k h_k \le H$ → row `total_weekly_hours`
  2. Task ceiling: $h_k \le u_k$ → row `task_max:<task>` (a row, not a bound, so it carries a dual)
  3. Task floor: $h_k \ge \ell_k$ → row `task_min:<task>`
* **Baseline:** the current roster, evaluated as $\sum_k v_k cur_k$. `decision_variables["baseline_feasible"]` records whether today's roster respects capacity and the per-task box.
* **Outputs:** hours per task, realized margin per task, total hours used, unused hours, `Optimal Uplift`.
* **Optimal Uplift assertions:** `tests/test_optimization_sales.py` asserts dominance with `optimal_uplift_verified = 1` and `uplift_negative_allowed = 0` on an executable baseline, and pins the relaxed case: minimums above capacity give `baseline_feasible = 0`, `uplift_negative_allowed = 1`, `optimal_uplift_verified = 0`, `objective_uplift < 0` and `optimal_objective == baseline_objective + objective_uplift`.
* **Sensitivity:** **exact** LP duals, labelled `Measured exact LP dual`: `total_weekly_hours` = margin gained per extra team hour per week, `task_max:<id>` = margin gained per extra hour allowed on that task, `task_min:<id>` = margin lost per extra mandatory hour. Non-binding rows report slack and a proven zero dual. The sign convention is `dual = -marginal`, i.e. the change in the optimum per $+1$ unit of the row's right-hand side, which is non-negative for every row in this model.
* **Infeasibility strategy:** the only infeasible case is $\sum_k \ell_k > H$. The solver then runs the shared weighted-slack program with a slack on the capacity row and on every positive task minimum (weights normalised by each row's own size, so the cheapest business fix wins, with the documented tie-break toward buying hours), reports the minimum hours to add or minimums to release in EN/AR, and re-solves at those relaxed limits so the returned roster is executable under the recommendation (`INFEASIBLE_RELAXED`).
* **Scope (explicit):** this is task-level capacity allocation, not per-employee scheduling. The contract has no employee, shift, skill or availability dimension, so the model says how many hours each task should get and makes no statement about who covers them.
* **Assumption:** the contract carries one linear margin rate per task, so the objective is linear in hours; piecewise diminishing returns per task would need extra contract fields and is deliberately not invented here.

---

## Audit hardening (Models #2-#4, December 2026)

A strict correctness audit of the three models found the defects below. Each one has a regression test named after it; nothing here is a refactor of working behaviour, and no public contract changed.

| # | Defect found | Fix |
|---|---|---|
| A1 | `solve_milp` reported `OPTIMAL` for any backend status 0 without inspecting the vector. Nothing checked integrality, bounds, row satisfaction or that the objective was finite. | `check_vector` re-validates every vector before a plan is reported; a failing vector becomes `ERROR` with the failing checks in the message. |
| A2 | A backend exception, an unbounded model and a genuine infeasibility all surfaced as `INFEASIBLE` with a "check your inputs" message, because the models branched on `has_plan` instead of the status. | `SolveStatus` separates `OPTIMAL`/`FEASIBLE`/`INFEASIBLE`/`UNBOUNDED`/`ERROR`; each model branches on it and returns a distinct bilingual reason. |
| A3 | The time budget was advisory: the strict solve, the elastic solve and the repair solve each received the full `time_limit_ms`, so a relaxed path could spend three times the SLA. Actual execution time was never measured. | One `SolveBudget` deadline covers every stage; `solve_measured_ms` and `sensitivity_time_ms` report the measured figures. |
| A4 | An unmeasured shadow price was reported as a real `0.0` whenever the perturbation budget ran out or the re-solve failed (`estimate_milp_marginal_value` returns `0.0` on failure). | Tight rows that could not be probed are omitted and counted in `sensitivity_unmeasured_rows`; every emitted row carries a provenance label. |
| A5 | Model #2 had no elastic relaxation at all, only two hand-coded special cases, and its "relaxed" results returned a plan of zeros that was never re-solved or verified. | The floor conflict is solved in closed form, re-solved at the reduced floor, and the repaired plan is verified before it is returned. |
| A6 | Model #2's blocked-floor result reported `optimal_objective = 0` against a positive baseline, i.e. a negative "uplift" presented as the optimum. | The repaired plan is the reported optimum; `baseline_feasible` records when the comparison is not like-for-like. |
| A7 | Model #3 clamped the storage row (`max(storage, on hand)`) and the MOQ (`min(moq, ceiling)`) before solving, silently rewriting declared constraints instead of relaxing them, and never re-solved or verified the repaired plan. | Genuine infeasibility goes through the shared weighted-slack program with a re-solve and re-validation; the MOQ conflict is an explicit, documented pre-repair with its own relaxation entry. |
| A8 | Model #3 rounded the MILP's order quantities with `round()` and clamped them to the ceiling without re-checking cash or storage, so the reported integers could exceed a row. | The reported integers are re-validated; a failing rounding falls back to flooring and is re-checked. |
| A9 | Model #4 ran three full-budget LPs on the relaxed path and never verified the repaired roster. | One deadline across all stages, plus `plan_verified`/`plan_max_violation` on the repaired roster. |
| A10 | The LP wrapper available to these models (`_LPResult`) collapses infeasible, time-limited and failed solves into `success=False`, so `INFEASIBLE` and `ERROR` were indistinguishable. | `_shared.run_lp` wraps `linprog` itself and keeps the raw status code. Model #1's module was left untouched by that pass; it was moved onto the same wrappers in the Model #1 hardening pass recorded in its section above. |
| A11 | No model published the raw backend status, the measured solve time, or whether the returned plan had been checked at all. | `solver_status_code`, `solve_measured_ms`, `sensitivity_*`, `plan_verified`, `plan_max_violation`, `relaxed_row_count`, `objective_recomputed`, `mip_gap` are published in `decision_variables`. |

**Contract gaps this audit could not close** (changing them would break the locked Pydantic contracts, so they are documented instead):

1. `OptimizationStatus` has no `UNBOUNDED` member. An unbounded backend result is therefore reported as `ERROR` with a reason that says "unbounded", and `decision_variables["solver_status_code"]` carries the raw backend code (3). The three models' contracts all carry finite ceilings, so this path is unreachable through the public API today; it is covered by a direct test of the solver wrapper.
2. `ShadowPrice` has no field for the provenance of a dual value, so the provenance is prefixed onto `unit_description` in both languages, and unmeasurable rows are omitted rather than emitted with a placeholder number.
3. `OptimizationResult` has no message field, so bilingual failure reasons travel in `relaxation_report.reason` for `INFEASIBLE` and `ERROR` results too. The orchestrator only reads `relaxation_report` when the status is `INFEASIBLE_RELAXED`, so an `ERROR` reason is visible to a human but not yet rendered by the report stage.

**Measured performance** (Python 3.12, SciPy 1.18.1 HiGHS, 40 repetitions each, wall clock per `solve()` call):

| Instance | p50 | p95 | max | Notes |
|---|---|---|---|---|
| Model #2, 6 SKUs / 18 offers | 19.9 ms | 20.4 ms | 23.0 ms | 4 measured + 1 unmeasured shadow rows |
| Model #2, same, `time_limit_ms = 10` | 4.3 ms | 4.3 ms | 4.4 ms | 5 tight rows unmeasured and counted |
| Model #3, 8 SKUs | 15.0 ms | 15.2 ms | 19.1 ms | 3 of 8 SKUs carry MOQ binaries |
| Model #3, same, `time_limit_ms = 10` | 14.5 ms | 14.7 ms | 17.0 ms | returns `FEASIBLE`, not `OPTIMAL`: the limit is hit with a verified incumbent |
| Model #4, 10 tasks | 1.4 ms | 1.5 ms | 2.7 ms | 31 exact dual rows |
| Model #4, same, `time_limit_ms = 10` | 1.4 ms | 1.5 ms | 1.5 ms | exact duals need no perturbation |

Every figure is two orders of magnitude inside the 2,000 ms SLA. A 90-offer Model #2 instance takes ~23 ms.

## OR-Tools backend verification (all four models, December 2026)

`ortools 9.15.6755` was installed and the whole suite was run on OR-Tools' own solvers: **GLOP**
for the two pure LPs, **SCIP** and **CBC** for the two MILPs. The audit below is what that run
exposed. Nothing here changes a model's maths or a public Pydantic contract.

| # | Defect found | Fix |
|---|---|---|
| B1 | `solve_milp` had no OR-Tools path at all: it imported `scipy.optimize.milp` unconditionally, so Models #2 and #3 could only ever run on HiGHS even though `ortools` is a declared dependency. | `solve_milp(spec, time_limit_ms, backend)` dispatches to HiGHS, OR-Tools SCIP or OR-Tools CBC; both OR-Tools paths end in the same `_finish_milp`/`check_vector` validation. |
| B2 | `solve_elastic` accepted a `backend` argument and dropped it on the MILP branch, so the elastic and repair programs always ran on HiGHS. | The backend is threaded into the relaxation solve; `test_elastic_milp_relaxation_honours_the_selected_backend` spies on the call. |
| B3 | Models #2 and #3 never passed their resolved backend into `solve_milp`, so `solver_backend` in the result could name a solver that never ran. | Every `solve_milp`/`solve_elastic` call in Models #2-#4 now passes `self.backend`. |
| B4 | `_solve_lp_glop` collapsed every non-optimal GLOP status into `INFEASIBLE`/`ERROR` by hand and reported `raw_status = 0` whatever happened. | Statuses go through the shared `_from_backend` map and the real `raw_status` is published. |
| B5 | GLOP reports an **unbounded** LP as `INFEASIBLE` (status 2) - verified on a one-variable ray and on a two-variable ray. A wrapper that trusts the code sends an unbounded hours or budget model into the elastic repair path, which then returns a "repaired" plan for a problem that has no finite optimum. | When GLOP says `INFEASIBLE`, a phase-1 program minimises total row violation; if a feasible point exists the result is `UNBOUNDED`, not `INFEASIBLE`. A genuinely infeasible LP still returns `INFEASIBLE`. |
| B6 | OR-Tools integer variables reject fractional bounds (`IntVar(0.5, 4.5)` raises) where HiGHS accepts them and solves over the integer hull. | Integer bounds are snapped with `ceil`/`floor` before the variable is built. |
| B7 | GLOP returns `-0.0` duals for inactive rows where HiGHS returns `0.0`, so the same plan printed `-0.0` on one backend and `0.0` on the other. | `canonical_dual` rounds a dual and normalises a negative zero; Models #2-#4 use it for every published `dual_value`. |
| B8 | There was no way to select a backend for a run, and a MILP model handed an LP-only backend failed deep inside a solve instead of at construction. | `ProblemFamily`, `resolve_backend(..., family=...)` validation at construction, and `RITA_OR_BACKEND` for a whole run. |
| B9 | `tests/test_optimization_pricing.py` asserted the literal string `"scipy_highs"`, which made the suite unrunnable on any other backend. | The assertion compares against the solver's own resolved backend. No expectation was weakened. |

**Which solver each model used, and what the tests said** (Python 3.12, `pytest -q`, whole suite):

| Configuration | Solver per model | Result |
|---|---|---|
| default | #1 HiGHS, #2 HiGHS, #3 HiGHS, #4 HiGHS | 99 passed in 7.55 s |
| `RITA_OR_BACKEND=ortools` | #1 GLOP, #2 SCIP, #3 SCIP, #4 GLOP | 99 passed in 5.77 s |
| GLOP + CBC matrix | #1 GLOP, #2 CBC, #3 CBC, #4 GLOP | 99 passed in 3.12 s |

**Do the numbers change between backends?** No. Every model returns the same optimal objective to
the last digit on every backend, and the shadow-price vector is identical row by row (exact LP
duals on GLOP vs HiGHS, finite-difference estimates on SCIP/CBC vs HiGHS). Measured with 30
repetitions per case, wall clock per `solve()`:

| Model | HiGHS p50 | OR-Tools p50 | Objective (all backends) |
|---|---|---|---|
| #1 budget, 3 channels | 0.87 ms | GLOP 0.13 ms | 4800.00 |
| #2 pricing, 3 SKUs / 5 offers | 10.98 ms | SCIP 8.00 ms, CBC 2.65 ms | 108772.60 |
| #3 inventory, 3 SKUs | 11.69 ms | SCIP 5.77 ms, CBC 2.23 ms | -500.00 |
| #4 sales, 3 tasks | 0.94 ms | GLOP 0.14 ms | 25000.00 |

**Limits this pass could not remove:**

1. CBC and SCIP give no dual values for a MIP, so the two MILP models keep finite-difference
   shadow prices; only the LP duals are exact, on either backend.
2. GLOP's mislabelling of unbounded LPs is handled by a phase-1 probe, not by GLOP itself; the
   published `solver_status_code` therefore stays the raw GLOP code (2) while the reported status
   is `UNBOUNDED`.
3. CBC is wired for MILPs only. A pure LP on CBC is not offered because the wrapper's LP path is
   GLOP or HiGHS.
4. OR-Tools version differences (SCIP build, CBC tolerance) are not pinned beyond
   `ortools>=9.11`; the parity tests are the guard, and they run on every backend.

## Verification

| Suite | What it proves |
|---|---|
| `tests/test_optimization_pricing.py` | tier uniqueness, demand/inventory feasibility, floor shadow price vs finite difference, floor-blocked relaxation, negative stock input, registry dispatch |
| `tests/test_optimization_inventory.py` | MOQ fixed-charge rule, cash and storage ceilings, newsvendor sales rule, exact-vs-empirical shadow prices, MOQ/storage conflict reports |
| `tests/test_optimization_sales.py` | bound compliance, exact dual of one team hour, unused capacity, minimum hours, elastic relaxation when minimums exceed capacity |
| `evals/property_tests/test_pricing_invariants.py` | 150 seeded instances + Hypothesis: feasibility, objective consistency, dominance over a feasible baseline, monotonicity in inventory and floor, SLA |
| `evals/property_tests/test_inventory_invariants.py` | 150 seeded instances + Hypothesis: integrality, MOQ rule, cash/storage ceilings, newsvendor consistency, dominance, monotonicity in working capital, always `OPTIMAL` for feasible input |
| `evals/property_tests/test_sales_capacity_invariants.py` | 200 seeded instances + Hypothesis: bound compliance, objective consistency, dominance, monotonicity in capacity, dual consistency, always `OPTIMAL` for feasible input |
| `tests/test_optimization_backend_parity.py` | 28 tests: the same verified optimum on HiGHS, SCIP, CBC and CVXPY, status mapping for infeasible/unbounded on every backend, GLOP's unbounded-vs-infeasible distinction, CVXPY's status map and integer-bound snapping, the elastic solve honouring the selected backend, `RITA_OR_BACKEND` resolution and family validation (including `cvxpy`), model-level objective parity across backends, exact dual parity on unique-dual LPs and value-function parity on a degenerate one |
| `tests/test_optimization_strict_contracts.py` | 38 tests: `extra="forbid"` and strict types on every request model, `"10.5"` rejected by the model and converted by the adapter, `True` not accepted as a number, wrong request type raising `ValidationError`, `unit_cost > selling_price`, unknown SKU in `inventory_limits_by_sku`, duplicate ids |
| `tests/test_optimization_solver_core.py` | vector re-validation (constraint, bound, integrality, objective mismatch), status taxonomy incl. unbounded/error, one deadline across stages, sensitivity provenance and omission, `ERROR` never reported as `INFEASIBLE`, whole-solve timing inside the requested budget |
| `evals/property_tests` (verified-plan additions) | 80 + 80 + 80 seeded instances asserting `plan_verified`, recomputed objectives and structural rows on the reported plan, 40 over-subscribed capacity instances that must come back repaired and verified, and Model #1's two Hypothesis properties (monotonicity in budget, elastic target relaxation) |
