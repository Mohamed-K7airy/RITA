"""Formatting rules for report numbers."""

from decimal import Decimal

from core.contracts.common import Currency
from core.reports.numbers import (
    format_count,
    format_money,
    format_multiple,
    format_percent,
    isolate,
    number_tokens,
    strip_bidi,
)


def test_percentage_prints_with_one_decimal() -> None:
    assert format_percent(Decimal("0.36")) == "36.0%"


def test_percentage_rounds_half_up() -> None:
    assert format_percent(Decimal("0.3655")) == "36.6%"


def test_percentage_of_zero_and_one() -> None:
    assert format_percent(Decimal("0")) == "0.0%"
    assert format_percent(Decimal("1")) == "100.0%"


def test_roas_prints_as_a_multiple() -> None:
    assert format_multiple(Decimal("20")) == "20.0x"


def test_multiple_keeps_one_decimal() -> None:
    assert format_multiple(Decimal("2.9412")) == "2.9x"


def test_money_has_two_places_and_the_currency_code() -> None:
    assert format_money(Decimal("4000"), Currency.EGP) == "4,000.00 EGP"


def test_money_groups_thousands() -> None:
    assert format_money(Decimal("18823.529"), Currency.EGP) == "18,823.53 EGP"


def test_money_keeps_a_negative_sign() -> None:
    assert format_money(Decimal("-37.5"), Currency.EGP) == "-37.50 EGP"


def test_count_drops_trailing_zeros() -> None:
    assert format_count(Decimal("100")) == "100"
    assert format_count(Decimal("47.06")) == "47.06"
    assert format_count(Decimal("0.625")) == "0.63"


def test_numbers_use_western_digits_in_both_languages() -> None:
    assert format_percent(Decimal("0.36")) == "36.0%"
    assert "٣" not in format_money(Decimal("4000"), Currency.EGP)


def test_number_tokens_finds_every_number() -> None:
    assert number_tokens("profit 4,000.00 EGP at 36.0% and 20.0x") == [
        "4,000.00",
        "36.0",
        "20.0",
    ]


def test_arabic_indic_digits_are_normalised_before_scanning() -> None:
    assert number_tokens("الربح ٤٥٠٠ جنيه") == ["4500"]


def test_isolate_and_strip_round_trip() -> None:
    text = isolate("4,000.00 EGP")
    assert text != "4,000.00 EGP"
    assert strip_bidi(text) == "4,000.00 EGP"
