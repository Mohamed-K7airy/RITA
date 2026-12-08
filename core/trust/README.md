# core/trust
**Owner:** أمير (`core/trust` + `evals`)

Deterministic numeric verifier, provenance tagger (`user_data | sourced | computed | optimized | estimated`), and **Critic pass** ensuring **Zero Unverified Numbers** across all 20 bilingual golden cases and production turns.

## Contract to Implement
- `TrustVerifierProtocol` in [`core/contracts/protocols.py`](../contracts/protocols.py)
- `TrustVerificationReport` & `NumericClaim` in [`core/contracts/playbooks_and_trust.py`](../contracts/playbooks_and_trust.py)

## Starter Files
- `verifier.py`: `DeterministicTrustVerifier` (numeric grounding + provenance tagging + starter Critic pass).
- `evals/runner.py` + `evals/golden_cases/`: Automated CI evaluation gate.
- `infra/github/workflows/ai_core_ci.yml`: CI gate stopping deploy/merge on any regression.

## Run Locally
```powershell
pytest tests/test_team_contracts.py
python evals/runner.py
```

## Acceptance Criteria
1. **Zero unverified numbers** across **20 bilingual golden cases** (`EN` + `AR`).
2. Explicit rejection reason for every number without a verified provenance source.
3. Critic pass flags logical conflicts against binding OR constraints.
