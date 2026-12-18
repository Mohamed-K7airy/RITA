# core/engine
**Owner:** عمر حسين · **Version:** 1.0.0 · **Status:** built, tested, not merged

Pure deterministic financial calculation modules, 3 scenarios, and sensitivity matrices.
No LLM, no I/O, no database: one request in, one result out.

```python
from core.engine import compute, compute_from_profile

result = compute(request)                 # FinancialComputeRequest -> FinancialComputeResult
result = compute_from_profile(snapshot)   # Living Business Profile -> result (or missing facts)
```

Run the tests: `pytest tests/test_engine_*.py -q` (69 tests; whole repo: 117 passed, 1 skipped).

## Files

| File | What it holds |
|---|---|
| `engine.py` | `compute`: runs every calculation, assembles the result, flags and `sources` |
| `unit_economics.py` | delivered margin, COD return loss, net margin per order, LTV, CAC payback |
| `monthly.py` | served volume, revenue, monthly contribution and profit, runway |
| `breakeven.py` | break-even CPA, ROAS, orders, revenue, orders to hit a target |
| `scenarios.py` | pessimistic / base / optimistic monthly net profit |
| `sensitivity.py` | 5x5 grid of monthly net profit over AOV and orders |
| `profile_input.py` | builds a request from the Living Business Profile, names missing facts |
| `money.py` | the single rounding rule |
| `provenance.py` | `ENGINE_VERSION` and `source_ref(module, function)` |

## Inputs

Every request field comes from a canonical fact key in `core/contracts/facts.py`.

| Request field | Canonical fact | Required |
|---|---|---|
| `avg_order_value` | `avg_order_value` | yes |
| `cogs_per_order` | `cogs_per_order` | yes |
| `monthly_orders` | `monthly_orders` | yes |
| `monthly_ad_budget` | `monthly_ad_budget` | yes |
| `shipping_cost_per_order` | `shipping_cost_per_order` | no, 0 |
| `cod_fee_per_order` | `cod_fee_per_order` | no, 0 |
| `cod_return_rate` | `cod_return_rate` | no, 0 |
| `return_shipping_loss` | `return_shipping_loss` | no, falls back to shipping cost |
| `fixed_monthly_costs` | `fixed_monthly_costs` | no, 0 |
| `repeat_purchase_rate` | `repeat_purchase_rate` | no, 0 |
| `gross_margin_ratio` | `gross_margin_ratio` | no |
| `blended_cac` | `blended_cac` | no |
| `monthly_fulfilment_capacity` | `monthly_fulfilment_capacity` | no |
| `available_working_capital` | `available_working_capital` | no |
| `target_monthly_net_profit` | `target_monthly_net_profit` | no |

`p` below is the COD return rate, `n` the monthly orders.

## Formulas

1. **Delivered margin per order** = AOV - COGS - shipping - COD fee.
   Contribution of one order the customer keeps, before ad spend and fixed costs.
2. **COD return loss per order** = p x (shipping + return_shipping_loss).
   Expected shipping lost on every order placed, because some come back.
3. **Net margin per order** = (1 - p) x delivered margin - COD return loss.
   Expected contribution of one order placed, after returns.
4. **Served volume** = min(n, capacity) when a capacity is supplied, else n.
   **Delivered orders** = served x (1 - p).
5. **Monthly revenue** = AOV x delivered orders (revenue is recognised only on kept orders).
6. **Monthly contribution** = net margin per order x served volume.
   **Monthly net profit** = contribution - ad budget - fixed costs.
7. **Break-even CPA** = net margin per order (0 when it is negative).
   **Break-even ROAS** = AOV / break-even CPA (0 when there is no positive CPA).
8. **Break-even orders** = fixed costs / net margin per order.
   **Break-even revenue** = break-even orders x AOV x (1 - p).
9. **Orders to target** = (target + ad budget + fixed costs) / net margin per order.
10. **LTV** = delivered margin x 1 / (1 - repeat rate), repeat rate capped at 0.95.
    **LTV:CAC** = LTV / blended CAC. **CAC payback** = blended CAC / delivered margin, in orders.
11. **Runway** = working capital / monthly loss. Empty when the month is profitable.
12. **Capacity utilisation** = served volume / capacity.
13. **Scenarios** = monthly net profit at orders x0.85 / x1 / x1.15 with the COD return rate
    +5pp / unchanged / -5pp, clamped to [0, 1], every other input fixed.
14. **Sensitivity** = monthly net profit for the 25 combinations of AOV x {0.8, 0.9, 1.0, 1.1, 1.2}
    and orders x {0.8, 0.9, 1.0, 1.1, 1.2}.

Every number the result exposes is listed in `verified_number_pool()` with an `engine:` key, and
`sources[key]` gives the module, function and version that produced it, for `core/trust`.

## Decisions taken here (Amr to confirm)

- **D-1 Rounding.** The contract keeps money as `float`; the engine converts every input with
  `Decimal(str(x))`, calculates in `Decimal`, and rounds once at the boundary: money and counts to
  2 places, ratios and multiples to 4, always half up. Alternative: change the contract to
  `Decimal` fields, which touches the API, the SSE payload and `core/trust`.
- **D-2 Return loss.** `return_shipping_loss` is treated as the return leg only, so the outbound
  shipping is added on top. This is what the orchestrator fallback does today. If the fact means
  the whole two-way loss, it is one line in `unit_economics.return_loss_per_order`.
- **D-3 Break-even CPA excludes fixed costs**, so it answers "how much can I pay per order and stay
  profitable at unit level". A CPA that covers fixed costs too is a different, volume-dependent
  number; say if the report should show that one instead.
- **D-4 Break-even volume assumes no paid ad spend** (organic). With a paid budget the volume needed
  is higher, and `orders_to_target` answers that case directly.
- **D-5 LTV** assumes one order per customer when no repeat rate is supplied, and caps the repeat
  rate at 0.95 because 1.0 makes LTV infinite.
- **D-6 CAC payback is in orders, not months**, because the contract carries no customer count.
- **D-7 Runway** is empty when the month is profitable, and the result is flagged `cashflow_positive`.
- **D-8 Scenario rule** is the one the orchestrator fallback already uses (orders +-15%, returns
  -+5pp), so numbers do not jump when the engine takes over. The earlier proposal was orders +-20%
  with everything else fixed; say which one you want.
- **D-9 Sensitivity axes** are AOV and monthly orders. Ad budget and return rate are the other
  candidates.
- **D-10 Capacity** caps served volume and sets `capacity_constrained`, so a business that cannot
  fulfil its orders is not shown profit it cannot earn.
- **D-11 `gross_margin_ratio` is a cross-check, not a source of COGS.** When it disagrees with
  (AOV - COGS) / AOV by more than 2 percentage points the result is flagged `gross_margin_mismatch`.
- **D-12 The engine never invents an input.** `compute_from_profile` raises
  `MissingEngineFactsError` with the missing canonical keys; it does not derive monthly orders from
  budget / CAC the way `tool_bridge.build_financial_request` does.

## Contract change in this package (needs review)

`core/contracts/financial.py` gains optional request fields (`repeat_purchase_rate`,
`gross_margin_ratio`, `blended_cac`, `monthly_fulfilment_capacity`, `available_working_capital`,
`target_monthly_net_profit`) and result fields (`monthly_revenue`, `delivered_orders`,
`contribution_margin_per_order`, `monthly_contribution_margin`, `breakeven_orders`,
`breakeven_revenue`, `orders_to_target`, `ltv`, `ltv_to_cac`, `cac_payback_orders`,
`runway_months`, `capacity_utilisation`, `sensitivity`, `flags`, `sources`, `engine_version`),
plus `FinancialSensitivity` and `FinancialSensitivityCell`. Every new field has a default, so all
existing callers, the SSE `engine.result` payload and the current tests keep working unchanged.

## Deliberately not in this package

- **`core/profile.upsert_facts` bumps the version even when the value did not change.** Khairy's
  file, Khairy's fix; the engine only reads facts.
- **Country prints "EG" instead of مصر in the Arabic report.** Reports/i18n, not the engine.
- **Multi-currency conversion.** The contract carries one currency and no FX rate. Converting
  between currencies needs a rate source and a date, which is Amr's call before any code.
- **`core/reports` and `core/research` connectors.** Separate deliveries.
- **Wiring.** `core/orchestrator/adapters.py` still calls `compute_baseline_financials` from
  `tool_bridge.py`. Switching it to `core.engine.compute` is a one-line change for Amr and Youssef;
  `tests/test_engine_matches_orchestrator_fallback.py` proves the two agree on every shared number
  today and can be deleted after the switch.

## Tests

| File | Covers |
|---|---|
| `test_engine_unit_economics.py` | margin, return loss at p = 0 and p = 1, LTV and its cap, CAC payback |
| `test_engine_breakeven.py` | break-even CPA / ROAS / orders / revenue, targets, unreachable cases |
| `test_engine_scenarios.py` | the three scenarios, clamping, capacity |
| `test_engine_sensitivity.py` | 25 cells, centre equals base, monotonicity, capacity |
| `test_engine_compute.py` | worked example, zero orders, zero ad budget, negative margin, p = 0 and p = 1, capacity, runway, flags, rounding, determinism, provenance coverage |
| `test_engine_profile_input.py` | profile adapter, missing facts, defaults |
| `test_engine_matches_orchestrator_fallback.py` | agreement with `tool_bridge.compute_baseline_financials` |
