"""Automated CI evaluation & regression runner for Rita (`evals/runner.py`).

Owner: أمير (`core/trust` + `evals`).

Runs all bilingual golden cases in `evals/golden_cases/` through the full 6-stage
`RitaOrchestrator`, enforcing OR optimality, playbook matching, ReportPayload
integrity, and the Zero-Unverified-Numbers trust gate. Each case may also carry a
`trust_probe`: a short reply written the way a model writes it (shorthand scale,
currency symbols, Arabic-Indic digits) with its own documented-number pool, plus the
figures that must be refused and the reason code each one must carry.

Exits non-zero on any regression, so CI blocks the merge.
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


def _check_trust_probe(case_id: str, probe: dict, verifier: DeterministicTrustVerifier) -> tuple[
    list[str], str
]:
    """Verify one `trust_probe` block and return (errors, one-line summary)."""
    errors: list[str] = []
    pool = {str(key): float(value) for key, value in probe["pool"].items()}
    verification = verifier.verify(
        response_text=probe["text"],
        verified_number_pool=pool,
    )
    report = verification.report
    refused = probe.get("must_refuse") or []

    expected_verified = probe.get("expect_verified")
    if expected_verified is not None and report.verified_numbers != expected_verified:
        errors.append(
            f"trust_probe: expected {expected_verified} verified numbers, "
            f"got {report.verified_numbers} "
            f"({[claim.token.raw for claim in verification.claims if claim.matched]})"
        )
    if report.unverified_numbers != len(refused):
        errors.append(
            f"trust_probe: expected {len(refused)} refused number(s), "
            f"got {report.unverified_numbers} - {report.rejection_reason}"
        )
    for item in refused:
        raw = str(item["raw"])
        expected_code = str(item["code"])
        code = verification.rejection_code(raw)
        if code is None:
            errors.append(
                f"trust_probe: '{raw}' was verified but must be refused ({expected_code})"
            )
        elif code.value != expected_code:
            errors.append(f"trust_probe: '{raw}' refused as {code.value}, expected {expected_code}")

    summary = (
        f"probe={report.verified_numbers} verified/{report.unverified_numbers} refused"
        + (f" [{', '.join(str(item['code']) for item in refused)}]" if refused else "")
    )
    return errors, summary


async def run_golden_suite(cases_dir: Path | None = None) -> tuple[int, int]:
    """Execute all YAML golden cases and return (passed_count, total_count)."""
    target_dir = cases_dir or (Path(__file__).parent / "golden_cases")
    case_files = sorted(target_dir.glob("*.yaml"))
    if not case_files:
        print(f"[Rita Evals] No golden cases found in {target_dir}")
        return 0, 0

    verifier = DeterministicTrustVerifier()
    orchestrator = RitaOrchestrator(
        OrchestratorDependencies(
            profile_repo=VersionedProfileRepository(),
            extractor=BilingualDiagnosticExtractor(),
            playbook_selector=RuleBasedPlaybookSelector(),
            trust_verifier=verifier,
        )
    )

    passed = 0
    verified_total = 0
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

        probe_summary = "probe=none"
        probe = case.get("trust_probe")
        if probe:
            probe_errors, probe_summary = _check_trust_probe(case_id, probe, verifier)
            errors.extend(probe_errors)

        if errors:
            print(f"[FAIL] {case_id} ({locale.value}): " + " | ".join(errors))
        else:
            passed += 1
            uplift = or_res.objective_uplift if or_res else 0.0
            solve_ms = or_res.solve_time_ms if or_res else 0.0
            verified = trust_rep.verified_numbers if trust_rep else 0
            verified_total += verified
            pb_ids = ",".join(p.id for p in playbooks) or "none"
            print(
                f"[PASS] {case_id} ({locale.value}) | OR={or_res.status.value if or_res else '-'} "
                f"| uplift={uplift:+,.2f} {currency.value} | solve={solve_ms:.2f}ms "
                f"| playbook={pb_ids} | verified_nums={verified} | {probe_summary}"
            )

    print(
        f"\n[Rita Evals] Summary: {passed}/{len(case_files)} golden cases passed "
        f"({verified_total} report numbers verified, 0 unverified required)."
    )
    return passed, len(case_files)


def main() -> None:
    passed, total = asyncio.run(run_golden_suite())
    if total == 0 or passed < total:
        sys.exit(1)


if __name__ == "__main__":
    main()
