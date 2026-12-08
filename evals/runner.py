"""Automated CI evaluation & regression runner for Rita (`evals/runner.py`).

Owner: أمير (`core/trust` + `evals`).
Runs all bilingual golden cases in `evals/golden_cases/` through the full 6-stage
`RitaOrchestrator`, enforcing OR optimality, playbook matching, ReportPayload integrity,
and Zero-Unverified-Numbers trust gates. Exits non-zero on any regression to block CI.
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from core.contracts import BusinessProfileSnapshot, Currency, Locale  # noqa: E402
from core.diagnostic import BilingualDiagnosticExtractor  # noqa: E402
from core.orchestrator import OrchestratorDependencies, RitaOrchestrator  # noqa: E402
from core.playbooks import RuleBasedPlaybookSelector  # noqa: E402
from core.profile import VersionedProfileRepository  # noqa: E402
from core.trust import DeterministicTrustVerifier  # noqa: E402


async def run_golden_suite(cases_dir: Path | None = None) -> tuple[int, int]:
    """Execute all YAML golden cases and return (passed_count, total_count)."""
    target_dir = cases_dir or (Path(__file__).parent / "golden_cases")
    case_files = sorted(target_dir.glob("*.yaml"))
    if not case_files:
        print(f"[Rita Evals] No golden cases found in {target_dir}")
        return 0, 0

    orchestrator = RitaOrchestrator(
        OrchestratorDependencies(
            profile_repo=VersionedProfileRepository(),
            extractor=BilingualDiagnosticExtractor(),
            playbook_selector=RuleBasedPlaybookSelector(),
            trust_verifier=DeterministicTrustVerifier(),
        )
    )

    passed = 0
    for path in case_files:
        case = yaml.safe_load(path.read_text(encoding="utf-8"))
        case_id = case["id"]
        locale = Locale(case["locale"])
        currency = Currency(case["currency"])
        expected = case.get("expected", {})

        profile = BusinessProfileSnapshot(
            business_id=f"eval_{case_id}",
            niche=case.get("niche", "ecommerce"),
            locale=locale,
            currency=currency,
        )
        state = await orchestrator.run_turn(
            session_id=f"eval_sess_{case_id}",
            user_message=case["user_message"],
            profile=profile,
            locale=locale,
        )

        errors: list[str] = []
        or_res = state.get("or_result")
        trust_rep = state.get("trust_report")
        playbooks = state.get("selected_playbooks", [])
        report_payload = state.get("report_payload")

        if or_res is None:
            errors.append("or_result is None (missing extracted facts?)")
        else:
            exp_status = expected.get("or_status")
            if exp_status and or_res.status.value != exp_status:
                errors.append(f"expected OR status {exp_status}, got {or_res.status.value}")
            min_uplift = expected.get("min_uplift")
            if min_uplift is not None and or_res.objective_uplift < float(min_uplift) - 1e-6:
                errors.append(f"expected uplift >= {min_uplift}, got {or_res.objective_uplift}")
            if expected.get("require_binding_constraint") and not or_res.binding_constraints:
                errors.append("expected at least one binding constraint with shadow price")

        if expected.get("require_playbook") and not playbooks:
            errors.append("expected at least one matched playbook")

        if report_payload is None:
            errors.append("report_payload is None")

        if expected.get("require_trust_pass") and (trust_rep is None or not trust_rep.passed):
            reason = trust_rep.rejection_reason if trust_rep else "trust_report missing"
            errors.append(f"trust gate failed: {reason}")

        if errors:
            print(f"[FAIL] {case_id} ({locale.value}): " + " | ".join(errors))
        else:
            passed += 1
            uplift = or_res.objective_uplift if or_res else 0.0
            solve_ms = or_res.solve_time_ms if or_res else 0.0
            verified = trust_rep.verified_numbers if trust_rep else 0
            pb_ids = ",".join(p.id for p in playbooks) or "none"
            print(
                f"[PASS] {case_id} ({locale.value}) | OR={or_res.status.value if or_res else '-'} "
                f"| uplift=+{uplift:,.2f} {currency.value} | solve={solve_ms:.2f}ms "
                f"| playbook={pb_ids} | verified_nums={verified}"
            )

    print(f"\n[Rita Evals] Summary: {passed}/{len(case_files)} golden cases passed.")
    return passed, len(case_files)


def main() -> None:
    passed, total = asyncio.run(run_golden_suite())
    if total == 0 or passed < total:
        sys.exit(1)


if __name__ == "__main__":
    main()
