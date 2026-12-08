# evals
**Owner:** أمير (`core/trust` + `evals`) • Property tests co-owned with سمعان (`core/optimization`)

Bilingual golden evaluation suite (target: **20 EN/AR golden cases**), mathematical OR property tests, and the automated CI quality gate (`runner.py`).

## Run Eval Gate
```powershell
python evals/runner.py
pytest evals/property_tests
```

## CI Gate
Wired in [`infra/github/workflows/ai_core_ci.yml`](../infra/github/workflows/ai_core_ci.yml) — blocks merges/deploys whenever any golden case or property invariant regresses.
