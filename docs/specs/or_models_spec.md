# Operations Research Mathematical Specifications (`core/optimization`)

**Owner:** سمعان (`core/optimization`)  
**Consumers:** يوسف مصطفى (`core/orchestrator`) • أمير (`core/trust` & `evals`)  
**Locked Contracts:** [`core/contracts/optimization.py`](../../core/contracts/optimization.py)  
**Global SLA:** Solve time **< 2,000ms** (`time_limit_ms <= 2000`), zero constraint violations, exact/bounded Shadow Prices, and Elastic Infeasibility Relaxation (`INFEASIBLE_RELAXED`).

---

## Model #1: Marketing Budget & Channel Allocation (`BudgetAllocationModel` — Implemented)
* **Solver:** LP (`SciPy HiGHS` default, `OR-Tools GLOP` optional)
* **Decision Variables:** $x_{c,s} \in [l_{c,s}, u_{c,s}]$ for channel $c$ and diminishing-returns bracket $s$, with $r_{c,0} \ge r_{c,1} \ge \dots \ge 0$ and greedy prefix-lock $l_{c,s}$ covering `min_spend_c` to prevent segment inversion under binding capacity.
* **Objective:**
  $$\max_{x} \sum_{c,s} \left( m_c \cdot r_{c,s} - 1 \right) x_{c,s} - F_{\text{fixed}}$$
* **Constraints:**
  1. Total budget: $\sum_{c,s} x_{c,s} \le B_{\max}$
  2. Working capital (optional): $\sum_{c,s} (1 + w_c r_{c,s}) x_{c,s} \le W_{\text{cash}}$
  3. Fulfilment capacity (optional): $\sum_{c,s} r_{c,s} x_{c,s} \le K_{\text{orders}}$
  4. Channel ceiling: $\sum_s x_{c,s} \le \text{max\_spend}_c$
* **Outputs:** Optimal channel allocation, `Optimal Uplift`, exact LP dual values (`ShadowPrice`), and Elastic Slack Variable relaxation when `target_min_net_profit` or mandatory minimums are infeasible.

---

## Model #2: Pricing, Bundles & Product Mix (`PricingProductMixModel` — TODO: سمعان)
* **Request Schema:** `PricingProductMixRequest` (`PricingCandidateOffer`)
* **Solver:** MILP (`SciPy HiGHS milp` / `OR-Tools CP-SAT`)
* **Decision Variables:** Binary offer selection $z_o \in \{0, 1\}$ per candidate offer $o$ (at most one active tier per SKU) and integer/continuous unit volume $v_o \ge 0$.
* **Objective:** Maximize net contribution margin after expected price-dependent return rates.
* **Constraints:** Minimum blended gross margin ratio (`min_gross_margin_ratio`), available inventory per SKU (`inventory_limits_by_sku`), and bundle integrity.
* **Sensitivity:** Use `estimate_milp_marginal_value` for binding inventory / margin floor sensitivity + elastic slack relaxation if margin floor is unreachable.

---

## Model #3: Inventory Reorder & Cashflow under MOQ (`InventoryCashflowModel` — TODO: سمعان)
* **Request Schema:** `InventoryCashflowRequest` (`InventorySKUSpec`)
* **Solver:** MILP (`SciPy HiGHS milp` / `OR-Tools SCIP or CP-SAT`)
* **Decision Variables:** Reorder quantity $q_i \in \mathbb{Z}_{\ge 0}$ and binary reorder trigger $y_i \in \{0, 1\}$.
* **Objective:** Maximize expected gross contribution minus stockout and holding penalties.
* **Constraints:**
  1. Supplier MOQ linking: $\text{MOQ}_i \cdot y_i \le q_i \le \text{max\_order\_qty}_i \cdot y_i$
  2. Working capital ceiling: $\sum_i c_i q_i \le W_{\text{cash}}$
  3. Optional storage capacity: $\sum_i s_i (I_{i,0} + q_i) \le S_{\max}$
* **Sensitivity & Relaxation:** Cash shadow value via bounded perturbation + elastic relaxation on `working_capital_limit` when critical SKUs exceed available cash.

---

## Model #4: Sales & CS Capacity Allocation (`SalesCapacityModel` — TODO: سمعان)
* **Request Schema:** `SalesCapacityRequest` (`SalesTaskSegment`)
* **Solver:** LP (`SciPy HiGHS` / `OR-Tools GLOP` / `CVXPY`)
* **Decision Variables:** Weekly team hours $h_k \in [h_k^{\min}, h_k^{\max}]$ per task bucket $k$.
* **Objective:** $\max \sum_k v_k \cdot h_k$ (or piecewise concave diminishing returns per task).
* **Constraints:** $\sum_k h_k \le H_{\text{weekly}}$.
* **Sensitivity:** Exact LP dual value giving profit gain per `+1 extra team hour/week`.
