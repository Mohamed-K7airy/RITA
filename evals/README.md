# evals
**Owner:** أمير (`core/trust` + `evals`) • Property tests co-owned with سمعان (`core/optimization`)

Bilingual golden evaluation suite (**20 EN/AR golden cases**), mathematical OR property tests, and the automated CI quality gate (`runner.py`).

## Run Eval Gate
```powershell
python evals/runner.py
pytest evals/property_tests
```

## CI Gate
Wired in [`infra/github/workflows/ai_core_ci.yml`](../infra/github/workflows/ai_core_ci.yml) — blocks merges/deploys whenever any golden case or property invariant regresses.

## What one case asserts

```yaml
id: ecom_capacity_bound_en
locale: en                     # en | ar
currency: USD                  # USD | EGP | SAR | AED
niche: ecommerce
user_message: >                # what the business owner says, verbatim
  Our monthly ad budget is 4,000 USD, monthly orders are 260, ...
expected:
  or_status: OPTIMAL           # OptimizationStatus the turn must reach
  require_binding_constraint: true
  require_playbook: true
  require_trust_pass: true     # zero unverified numbers in the report
trust_probe:                   # optional: verifier-level check, see below
  text: >
    Ad budget is 4K USD for 260 orders at a 16% return rate. ...
  pool:
    profile:monthly_ad_budget: 4000.0
    engine:net_margin_per_order: 27.15
  expect_verified: 5
  must_refuse:
    - raw: "9,850.00"
      code: no_source
```

The turn produces the reply text: the deterministic renderer builds it from the
engine and OR results, and every number in it must ground against the pool the
orchestrator assembles (profile facts, engine output, OR output, sourced research,
playbook steps).

## `trust_probe`

The renderer only emits numbers the engine and solver already produced, so a case
alone cannot exercise the verifier's reading rules. `trust_probe` does that: a short
reply written the way a model writes it (shorthand `4K`, currency symbols, Arabic-Indic
digits, percentages) plus its own documented-number pool.

- `expect_verified`: how many figures in `text` must verify.
- `must_refuse`: every figure the pool does not carry, with the reason code the
  verifier must report (`no_source`, `outside_tolerance`, `malformed_literal`,
  `empty_pool`).

## Coverage

20 cases: 10 English, 10 Arabic, across EGP / USD / SAR / AED — a capacity limit, a
working-capital limit, loss-making unit economics, high return rates, shorthand scale
notation (`50K`, `50 ألف`), Arabic-Indic digits (`٥٠٬٠٠٠`, `١٥٪`), fixed costs, a micro
store, weekly capacity converted to a month, and a target profit.

## Adding a case

Copy the closest existing file, change the owner's message and the expectations, then
run `python evals/runner.py`. Keep the message realistic: the diagnostic extractor
reads it with regexes, so naming the metric the way an owner would ("monthly ad
budget", "ميزانية الإعلانات", "نسبة المرتجعات") is what a case should hold.
