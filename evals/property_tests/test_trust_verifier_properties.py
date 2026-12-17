"""Property tests for the trust layer (`evals/property_tests`).

Owner: أمير (`core/trust` + `evals`).

These assert the two halves of the promise the verifier makes, over generated
inputs rather than hand-picked examples:

* anything the deterministic layers produced, written the way a person writes it,
  verifies;
* anything they did not produce is refused, with a reason.
"""

from __future__ import annotations

from hypothesis import given, settings
from hypothesis import strategies as st

from core.trust.verifier import DeterministicTrustVerifier, RejectCode

MONEY = st.floats(
    min_value=-1_000_000.0,
    max_value=1_000_000.0,
    allow_nan=False,
    allow_infinity=False,
    width=32,
)


@settings(max_examples=60, deadline=None)
@given(value=MONEY)
def test_a_documented_value_written_at_two_decimals_verifies(value: float) -> None:
    report = DeterministicTrustVerifier().verify_text(
        response_text=f"The documented figure is {value:,.2f}.",
        verified_number_pool={"engine:value": value},
    )
    assert report.passed is True, report.rejection_reason
    assert report.verified_numbers == 1
    assert report.provenance_tags[next(iter(report.provenance_tags))] is not None


@settings(max_examples=60, deadline=None)
@given(value=st.floats(min_value=1.0, max_value=999_999.0, allow_nan=False, width=32))
def test_a_perturbed_figure_is_refused(value: float) -> None:
    # A figure written at two decimals may be off by at most half a cent.
    perturbed = round(value, 2) + 1.0
    report = DeterministicTrustVerifier().verify_text(
        response_text=f"The documented figure is {perturbed:,.2f}.",
        verified_number_pool={"engine:value": value},
    )
    assert report.passed is False
    assert report.unverified_numbers == 1
    assert RejectCode.NO_SOURCE.value in (report.rejection_reason or "") or (
        RejectCode.OUTSIDE_TOLERANCE.value in (report.rejection_reason or "")
    )


@settings(max_examples=40, deadline=None)
@given(thousands=st.integers(min_value=1, max_value=999))
def test_scale_notation_is_read_at_its_written_precision(thousands: int) -> None:
    value = thousands * 1_000.0
    report = DeterministicTrustVerifier().verify_text(
        response_text=f"Revenue reached {thousands}K this month.",
        verified_number_pool={"or:optimal_objective": value},
    )
    assert report.passed is True, report.rejection_reason
    assert report.provenance_tags[f"{thousands}K"].value == "optimized"


@settings(max_examples=40, deadline=None)
@given(ratio=st.integers(min_value=1, max_value=99))
def test_percent_and_stored_ratio_agree(ratio: int) -> None:
    report = DeterministicTrustVerifier().verify_text(
        response_text=f"The return rate is {ratio}%.",
        verified_number_pool={"profile:cod_return_rate": ratio / 100.0},
    )
    assert report.passed is True, report.rejection_reason
    assert report.provenance_tags[f"{ratio}%"].value == "user_data"


@settings(max_examples=30, deadline=None)
@given(values=st.lists(MONEY, min_size=1, max_size=6))
def test_every_figure_in_a_reply_is_accounted_for(values: list[float]) -> None:
    pool = {f"engine:v{index}": value for index, value in enumerate(values)}
    text = " ".join(f"{value:,.2f}" for value in values)
    report = DeterministicTrustVerifier().verify_text(
        response_text=text,
        verified_number_pool=pool,
    )
    assert report.verified_numbers == len(values)
    assert report.unverified_numbers == 0
    assert report.passed is True, report.rejection_reason
