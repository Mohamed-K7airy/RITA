"""One formatting rule for every number that reaches a report.

The same formatted string must appear in the PDF and the Word file, in Arabic
and in English, so numbers always print with Western digits and a Latin
currency code, and the bidi layer isolates them instead of translating them.

Percentages are stored as ratios in [0, 1] (the contract rule for every ratio
fact) and print as `36.0%`. Multiples print as `20.0x`.
"""

from __future__ import annotations

import re
from decimal import ROUND_HALF_UP, Decimal
from enum import StrEnum

from core.contracts.common import Currency

MONEY_DECIMALS = 2
PERCENT_DECIMALS = 1
MULTIPLE_DECIMALS = 1
COUNT_DECIMALS = 2

# Characters that must never reach a rendered number.
BIDI_CONTROLS = dict.fromkeys(
    [0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069],
    None,
)


class NumberKind(StrEnum):
    """How a number is displayed."""

    CURRENCY = "currency"
    PERCENT = "percent"
    MULTIPLE = "multiple"
    COUNT = "count"


def to_decimal(value: float | int | str | Decimal) -> Decimal:
    """Convert a value to Decimal without binary float noise."""
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def _quantize(value: Decimal, places: int) -> Decimal:
    step = Decimal(1).scaleb(-places)
    return value.quantize(step, rounding=ROUND_HALF_UP)


def _group(value: Decimal, places: int, trim: bool) -> str:
    text = f"{_quantize(value, places):,.{places}f}"
    if trim and "." in text:
        text = text.rstrip("0").rstrip(".")
    return text


def format_money(value: Decimal, currency: Currency) -> str:
    """Money with two places, thousands separators and the Latin currency code."""
    return f"{_group(value, MONEY_DECIMALS, trim=False)} {currency.value}"


def format_percent(value: Decimal) -> str:
    """A ratio prints as a percentage with one decimal: 0.36 -> 36.0%."""
    return f"{_group(value * 100, PERCENT_DECIMALS, trim=False)}%"


def format_multiple(value: Decimal) -> str:
    """A multiple prints with one decimal and an x: 20 -> 20.0x."""
    return f"{_group(value, MULTIPLE_DECIMALS, trim=False)}x"


def format_count(value: Decimal) -> str:
    """A count prints with up to two decimals, trailing zeros trimmed."""
    return _group(value, COUNT_DECIMALS, trim=True)


NUMBER_TOKEN = re.compile(r"\d[\d,]*(?:\.\d+)?")
ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")


def number_tokens(text: str) -> list[str]:
    """Every numeric token in a text, with Arabic-Indic digits normalised to Western."""
    return NUMBER_TOKEN.findall(text.translate(ARABIC_DIGITS))


def strip_bidi(text: str) -> str:
    """Remove bidi control characters, for text extracted from a rendered file."""
    return text.translate(BIDI_CONTROLS)


def isolate(text: str) -> str:
    """Wrap a value in bidi isolates so it keeps its direction inside RTL text."""
    return f"\u2066{text}\u2069"


NUMBER_IN_TEXT = re.compile(r"\d[\d,]*(?:\.\d+)?(?:\s?[A-Z]{3})?(?:%|x)?")


def isolate_numbers(text: str) -> str:
    """Wrap every number in a sentence with bidi isolates.

    Word and Chromium disagree about how "170.00 EGP" sits inside an Arabic
    sentence, and one of them puts the currency code before the amount. Isolating
    each number makes the order explicit instead of leaving it to the reader.
    """
    return NUMBER_IN_TEXT.sub(lambda match: isolate(match.group(0)), text)
