"""Deterministic Numeric Verifier, Provenance Tagger & Critic Pass (`core/trust/verifier.py`).

Owner: أمير (`core/trust` + `evals`).
Implements `TrustVerifierProtocol` from `core/contracts/protocols.py`.
Zero dependency on `core/orchestrator` (strict one-way DAG).

One rule, applied without exception: a number that cannot be tied to a documented
value is a failure, not a warning. The verifier never repairs a number, never rounds
one into range, and never accepts a figure because it looks plausible. It refuses it
with a machine-readable reason and the turn fails.

What this module reads
----------------------
* Arabic-Indic (٠-٩) and Eastern Arabic-Indic (۰-۹) digits, the Arabic decimal and
  thousands separators (٫ ٬ ،), and the Arabic percent sign (٪).
* Shorthand scale notation: ``1.5K``, ``2M``, ``50k``, ``3 آلاف``, ``2 مليون``,
  and the Arabic word forms with no digits at all: ``نص مليون``, ``نصف مليون``,
  ``ربع مليون``, ``مليونين``, ``ألفين``, ``مليون ونص``.
* Currency symbols, codes and words next to a number (``$``, ``US$``, ``€``,
  ``EGP``, ``جنيه``, ``ريال``, ``درهم`` ...) so the figure itself is still read
  exactly once.
* Structural digits that are not business figures (list markers, ``Step 2``,
  ``3-Step``, ``(3 خطوات)``, dates, URLs, code spans, ``ADR-010``, and the
  ``per +1 EGP`` unit step of a shadow price).

Written precision is respected
------------------------------
A bare ``14.2`` claims [14.15, 14.25); a bare ``15`` claims [14.5, 15.5);
``1.5K`` claims [1450, 1550). A number further from its source than the precision
it was written with is rejected, however close it looks. A hedge ("about",
"حوالي") widens the window by ``tolerance_ratio`` because the writer said out loud
that the figure is approximate.

Known limitation (contract-level, not a bug here)
-------------------------------------------------
`TrustVerifierProtocol.verify_text` receives `verified_number_pool` as
`dict[str, float]`: source id -> value. That pool carries no unit and no currency,
so this verifier can *read* a currency but cannot *validate* one: "95.22 EGP" and
"95.22 USD" ground against the same pool entry. Unit/currency-aware refusal needs a
richer pool type in `core/contracts`, which this slice deliberately does not change.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from enum import StrEnum

from core.contracts.common import ProvenanceType
from core.contracts.playbooks_and_trust import NumericClaim, TrustVerificationReport

# ---------------------------------------------------------------------------
# Text normalization
# ---------------------------------------------------------------------------

_ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩"
_EXTENDED_ARABIC_INDIC = "۰۱۲۳۴۵۶۷۸۹"
_ASCII_DIGITS = "0123456789"

_CHAR_MAP: dict[str, str] = {}
_CHAR_MAP.update(dict(zip(_ARABIC_INDIC, _ASCII_DIGITS, strict=True)))
_CHAR_MAP.update(dict(zip(_EXTENDED_ARABIC_INDIC, _ASCII_DIGITS, strict=True)))
_CHAR_MAP.update(
    {
        "\u066b": ".",  # ٫ Arabic decimal separator
        "\u066c": ",",  # ٬ Arabic thousands separator
        "\u060c": ",",  # ، Arabic comma, used as a grouping separator in figures
        "\u066a": "%",  # ٪ Arabic percent sign
        "\uff05": "%",  # ％ fullwidth percent sign
        "\uff0c": ",",  # ， fullwidth comma
        "\u2013": "-",  # – en dash
        "\u2014": "-",  # — em dash
        "\u2212": "-",  # − minus sign
    }
)

# Bidi control characters carry no value and are removed outright, so a number
# split by a direction mark is still one number.
_STRIPPED = frozenset("\u200e\u200f\u061c\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")

# Group separators that may appear *inside* a numeric literal. A plain space is
# deliberately not one of them: "5 orders 3 channels" must stay two numbers.
_INNER_SEPARATORS = ".,\u00a0\u202f\u2009"


@dataclass(frozen=True)
class _Normalized:
    """Normalized text plus the map back to the offsets the reader saw."""

    text: str
    original: str
    index_map: tuple[int, ...]

    def original_span(self, start: int, end: int) -> tuple[int, int]:
        if not self.index_map:
            return (start, end)
        first = min(max(start, 0), len(self.index_map) - 1)
        if end <= start:
            return (self.index_map[first], self.index_map[first])
        last = min(max(end - 1, 0), len(self.index_map) - 1)
        return (self.index_map[first], self.index_map[last] + 1)


def _normalize(text: str) -> _Normalized:
    out: list[str] = []
    index_map: list[int] = []
    for position, char in enumerate(text):
        if char in _STRIPPED:
            continue
        for produced in _CHAR_MAP.get(char, char):
            out.append(produced)
            index_map.append(position)
    return _Normalized("".join(out), text, tuple(index_map))


# ---------------------------------------------------------------------------
# Refusal vocabulary
# ---------------------------------------------------------------------------


class RejectCode(StrEnum):
    """Why one written number could not be grounded (machine-readable)."""

    EMPTY_POOL = "empty_pool"
    MALFORMED_LITERAL = "malformed_literal"
    NO_SOURCE = "no_source"
    OUTSIDE_TOLERANCE = "outside_tolerance"


class _Hedge(StrEnum):
    """How the writer qualified a number ("about 1,180", "up to 3 آلاف")."""

    NONE = "none"
    APPROXIMATE = "approximate"
    LOWER_BOUND = "lower_bound"
    UPPER_BOUND = "upper_bound"


# ---------------------------------------------------------------------------
# Digits that are structure, not business figures
# ---------------------------------------------------------------------------

_EXEMPT_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("code_span", re.compile(r"`[^`\n]*`")),
    ("url", re.compile(r"(?:https?://|www\.)\S+", re.IGNORECASE)),
    (
        "date",
        re.compile(r"\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b|\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b"),
    ),
    (
        "identifier",
        re.compile(
            r"(?<![A-Za-z0-9])(?:[A-Za-z][A-Za-z_.]*[-_#]?\d+[A-Za-z0-9_.-]*|#\d+|v\d+(?:\.\d+)*)\b"
        ),
    ),
    ("list_ordinal", re.compile(r"(?m)^[ \t]*\d+[.)][ \t]+")),
    ("step_marker", re.compile(r"(?i)\b(?:step|الخطوة|خطوه|خطوة)\s*#?\s*\d+\b")),
    (
        "structural_step_count",
        re.compile(r"(?i)\b\d+\s*-\s*step\b|\(\s*\d+\s*خطوات\s*\)|\b\d+\s*خطوات\b"),
    ),
    (
        # "the profit added per +1 EGP of budget" is the *unit* of a shadow price,
        # not a figure the reply is claiming.
        "marginal_step",
        re.compile(
            r"(?i)(?:\bper\b|\beach\b|\bfor\s+every\b|\bevery\b|لكل|عن\s+كل|كل)\s*"
            r"(?:extra\s+|additional\s+|more\s+|إضافي[ةه]?\s*)?\+?\s*\d+(?:[.,]\d+)?"
        ),
    ),
)


@dataclass(frozen=True)
class _Exemption:
    code: str
    raw: str
    start: int
    end: int


def _find_exemptions(normalized: _Normalized) -> list[_Exemption]:
    spans: list[_Exemption] = []
    for code, pattern in _EXEMPT_PATTERNS:
        for match in pattern.finditer(normalized.text):
            if not any(char.isdigit() for char in match.group(0)):
                continue
            spans.append(_Exemption(code, match.group(0), match.start(), match.end()))
    spans.sort(key=lambda item: (item.start, -(item.end - item.start)))
    kept: list[_Exemption] = []
    for span in spans:
        if any(span.start < other.end and other.start < span.end for other in kept):
            continue
        kept.append(span)
    return sorted(kept, key=lambda item: item.start)


# ---------------------------------------------------------------------------
# Reading one number: sign, scale, percent, currency, hedge
# ---------------------------------------------------------------------------

_LITERAL_RE = re.compile(rf"\d+(?:[{_INNER_SEPARATORS}]\d+)*")

# Longest suffix first: "billion" must not be read as "b".
_SCALE_SUFFIXES: tuple[tuple[re.Pattern[str], float, str], ...] = (
    (
        re.compile(r"(?:bn|billion|b|مليارات|مليار)\b", re.IGNORECASE),
        1_000_000_000.0,
        "B",
    ),
    (
        re.compile(r"(?:mn|million|ملايين|مليون|m)\b", re.IGNORECASE),
        1_000_000.0,
        "M",
    ),
    (
        re.compile(r"(?:thousand|k|آلاف|الاف|ألاف|ألف|الف)\b", re.IGNORECASE),
        1_000.0,
        "K",
    ),
)

# Arabic fraction words that can stand in front of a scale word with no digits at all.
_FRACTION_WORDS: dict[str, float] = {
    "نص": 0.5,
    "نصف": 0.5,
    "ربع": 0.25,
    "تلت": 1 / 3,
    "ثلث": 1 / 3,
    "خمس": 0.2,
    "عشر": 0.1,
}
_SCALE_WORDS: dict[str, float] = {
    "ألف": 1_000.0,
    "الف": 1_000.0,
    "مليون": 1_000_000.0,
    "مليار": 1_000_000_000.0,
}

# "نص مليون" / "نصف مليون" / "ربع مليون" / "تلت مليون"
_FRACTION_SCALE_RE = re.compile(
    r"(?P<frac>نص|نصف|ربع|تلت|ثلث|خمس|عشر)\s*(?:من\s*)?(?P<scale>مليون|مليار|ألف|الف)\b"
)
# "مليونين" (two million) / "ألفين" (two thousand)
_DUAL_SCALE_RE = re.compile(r"(?P<scale>مليون|مليار|ألف|الف)(?:ين|ان)\b")
# "مليون ونص" (one and a half million) / "ألف ونص"
_SCALE_AND_HALF_RE = re.compile(r"(?P<scale>مليون|مليار|ألف|الف)\s*(?:و\s*)?(?:نص|نصف)\b")
# "half a million" / "a million and a half"
_EN_HALF_SCALE_RE = re.compile(
    r"(?i)\bhalf\s+(?:a\s+)?(?P<scale>million|billion|thousand)\b"
)

_PERCENT_AFTER = re.compile(
    r"^\s*(?:%|percent\b|per\s*cent\b|بالمية|بالمئة|في\s*المية|في\s*المئة)",
    re.IGNORECASE,
)

_CURRENCY_SYMBOLS: tuple[tuple[str, str], ...] = (
    ("US$", "USD"),
    ("$", "USD"),
    ("€", "EUR"),
    ("£", "GBP"),
    ("﷼", "SAR"),
    ("ج.م", "EGP"),
)
_CURRENCY_WORDS: tuple[tuple[str, str], ...] = (
    ("usd", "USD"),
    ("egp", "EGP"),
    ("sar", "SAR"),
    ("aed", "AED"),
    ("eur", "EUR"),
    ("gbp", "GBP"),
    ("دولار", "USD"),
    ("جنيه", "EGP"),
    ("ريال", "SAR"),
    ("درهم", "AED"),
    ("يورو", "EUR"),
    ("استرليني", "GBP"),
    ("إسترليني", "GBP"),
)

_APPROX_BEFORE = re.compile(
    r"(?:about|around|approximately|approx\.?|roughly|circa|nearly|almost|some|~|≈"
    r"|حوالي|نحو|تقريبا|تقريبًا|قرابة|ما\s*يقارب)\s*$",
    re.IGNORECASE,
)
_LOWER_BEFORE = re.compile(
    r"(?:over|above|more\s+than|at\s+least|upwards\s+of|أكثر\s+من|اكتر\s+من|بحد\s*أدنى|فوق)\s*$",
    re.IGNORECASE,
)
_UPPER_BEFORE = re.compile(
    r"(?:under|below|less\s+than|at\s+most|up\s+to|أقل\s+من|اقل\s+من|بحد\s*أقصى|تحت|حتى)\s*$",
    re.IGNORECASE,
)


def _detect_hedge(before: str) -> _Hedge:
    if _APPROX_BEFORE.search(before):
        return _Hedge.APPROXIMATE
    if _LOWER_BEFORE.search(before):
        return _Hedge.LOWER_BOUND
    if _UPPER_BEFORE.search(before):
        return _Hedge.UPPER_BOUND
    return _Hedge.NONE


def _detect_currency(before: str, after: str) -> str | None:
    tail = before[-14:]
    for symbol, code in _CURRENCY_SYMBOLS:
        if tail.rstrip().endswith(symbol):
            return code
    lowered_tail = tail.lower().rstrip()
    for word, code in _CURRENCY_WORDS:
        if lowered_tail.endswith(word):
            return code
    lowered_head = after[:16].lower().lstrip()
    for word, code in _CURRENCY_WORDS:
        if lowered_head.startswith(word):
            return code
    return None


def _detect_scale(after: str) -> tuple[float, int, str]:
    """Return (multiplier, characters consumed, canonical suffix letter)."""
    stripped = after.lstrip()
    if not stripped:
        return 1.0, 0, ""
    for pattern, multiplier, letter in _SCALE_SUFFIXES:
        match = pattern.match(stripped)
        if match is not None:
            consumed = len(after) - len(stripped) + match.end()
            return multiplier, consumed, letter
    return 1.0, 0, ""


def _detect_percent(after: str) -> int:
    match = _PERCENT_AFTER.match(after)
    return match.end() if match is not None else 0


def _parse_literal(literal: str) -> tuple[float, int]:
    """Parse one numeric literal written in English or Arabic conventions.

    Documented separator rules (ADR-010):
      * Both "." and "," present: the rightmost one is the decimal separator.
      * One separator type repeated: it is a group separator ("1,234,567").
      * One separator, exactly three digits after it and a non-zero integer part:
        a group separator ("1,500" = 1500, "1.500" = 1500).
      * Otherwise it is a decimal separator ("0.500" = 0.5, "1,50" = 1.5).

    Returns (value, decimals_written). Raises ValueError on a malformed literal.
    """
    text = literal.replace("\u00a0", "").replace("\u202f", "").replace("\u2009", "").strip()
    if not text:
        raise ValueError("empty numeric literal")
    has_comma = "," in text
    has_dot = "." in text
    integer_part = text
    fraction_part = ""
    if has_comma and has_dot:
        if text.rfind(",") > text.rfind("."):
            head, _, fraction_part = text.rpartition(",")
            integer_part = head.replace(",", "").replace(".", "")
        else:
            head, _, fraction_part = text.rpartition(".")
            integer_part = head.replace(".", "").replace(",", "")
    elif has_comma or has_dot:
        separator = "," if has_comma else "."
        pieces = text.split(separator)
        if any(piece == "" for piece in pieces):
            raise ValueError(f"malformed numeric literal: {literal!r}")
        if len(pieces) > 2:
            if all(len(piece) == 3 for piece in pieces[1:]):
                integer_part = "".join(pieces)
            else:
                raise ValueError(f"malformed numeric literal: {literal!r}")
        else:
            head, tail = pieces
            if len(tail) == 3 and head not in ("", "0"):
                integer_part = head + tail
            else:
                integer_part, fraction_part = head, tail
    if not integer_part.isdigit() or (fraction_part and not fraction_part.isdigit()):
        raise ValueError(f"malformed numeric literal: {literal!r}")
    value = float(f"{integer_part}.{fraction_part}") if fraction_part else float(integer_part)
    return value, len(fraction_part)


@dataclass(frozen=True)
class _Token:
    """One number as the reader sees it, before any matching happens."""

    raw: str
    normalized: str
    value: float
    decimals: int
    scale: float
    is_percent: bool
    currency: str | None
    hedge: _Hedge
    start: int
    end: int
    malformed: bool = False

    @property
    def half_unit(self) -> float:
        """Half of the last written digit, in units of the written scale.

        "14.2" claims +/-0.05, "15" claims +/-0.5, and "1.5K" claims +/-50: the scale
        suffix multiplies the precision exactly as it multiplies the value.
        """
        step = 10.0**-self.decimals if self.decimals else 1.0
        return 0.5 * step * self.scale


def _is_negative(before: str) -> bool:
    """True when a "-" right before a number is a minus sign, not a range dash.

    The two are told apart by spacing, which is how people write them:

    * ``1,200-1,500`` and ``1,200 - 1,500`` are ranges: both ends stay positive.
    * ``-500``, ``(-500)``, ``-$1,200`` and ``0.00 -1.00`` are negative figures:
      the dash touches the number and is preceded by space, punctuation or nothing.
    """
    gap_after_dash = len(before) - len(before.rstrip())
    trimmed = before.rstrip()
    for symbol, _code in _CURRENCY_SYMBOLS:
        if trimmed.endswith(symbol):
            trimmed = trimmed[: -len(symbol)].rstrip()
            break
    else:
        lowered = trimmed.lower()
        for word, _code in _CURRENCY_WORDS:
            if lowered.endswith(word):
                trimmed = trimmed[: -len(word)].rstrip()
                break
    if not trimmed.endswith("-"):
        return False
    if gap_after_dash:
        # "1,200 - 1,500" reads as a range; " -1,200" was caught above by rstrip.
        return False
    previous = trimmed[-2:-1]
    return previous not in (",", ".") and not previous.isdigit()


def _build_token(
    normalized: _Normalized,
    start: int,
    end: int,
    literal: str,
    *,
    multiplier: float = 1.0,
    scale_letter: str = "",
    scale_chars: int = 0,
) -> _Token:
    text = normalized.text
    before = text[max(0, start - 28) : start]
    after = text[end : end + 28]

    percent_chars = _detect_percent(after[scale_chars:])
    consumed_end = end + scale_chars + percent_chars
    currency = _detect_currency(before, text[consumed_end : consumed_end + 18])
    hedge = _detect_hedge(before)

    negative = _is_negative(before)

    malformed = False
    try:
        value, decimals = _parse_literal(literal)
    except ValueError:
        value, decimals = math.nan, 0
        malformed = True
    if not malformed:
        value = value * multiplier * (-1.0 if negative else 1.0)

    normalized_key = ("-" if negative else "") + literal
    if scale_letter:
        normalized_key += scale_letter
    if percent_chars:
        normalized_key += "%"

    raw_start, raw_end = normalized.original_span(start, consumed_end)
    return _Token(
        raw=normalized.original[raw_start:raw_end],
        normalized=normalized_key,
        value=value,
        decimals=decimals,
        scale=multiplier,
        is_percent=bool(percent_chars),
        currency=currency,
        hedge=hedge,
        start=raw_start,
        end=raw_end,
        malformed=malformed,
    )


def _extract_tokens(text: str) -> tuple[list[_Token], list[_Exemption]]:
    """Return every number in the text, in reading order, plus the exemptions."""
    normalized = _normalize(text)
    exemptions = _find_exemptions(normalized)
    body = normalized.text
    tokens: list[_Token] = []

    position = 0
    while True:
        match = _LITERAL_RE.search(body, position)
        if match is None:
            break
        start, end = match.span()
        literal = match.group(0).rstrip(",.")
        end = start + len(literal)
        overlap = next(
            (item for item in exemptions if item.start < end and start < item.end), None
        )
        if overlap is not None:
            if overlap.start <= start:
                position = max(overlap.end, end)
                continue
            end = overlap.start
            literal = body[start:end].rstrip(",.")
            end = start + len(literal)
            if not literal:
                position = max(overlap.end, end)
                continue
        multiplier, scale_chars, scale_letter = _detect_scale(body[end : end + 24])
        tokens.append(
            _build_token(
                normalized,
                start,
                end,
                literal,
                multiplier=multiplier,
                scale_letter=scale_letter,
                scale_chars=scale_chars,
            )
        )
        position = end

    tokens.extend(_extract_word_numerals(normalized, exemptions))
    tokens.sort(key=lambda token: token.start)
    return tokens, exemptions


def _extract_word_numerals(normalized: _Normalized, exemptions: list[_Exemption]) -> list[_Token]:
    """Read scale numbers written entirely in Arabic words ("نص مليون", "ألفين")."""
    body = normalized.text
    found: list[_Token] = []

    def add(match: re.Match[str], value: float, key: str) -> None:
        start, end = match.span()
        if any(item.start < end and start < item.end for item in exemptions):
            return
        raw_start, raw_end = normalized.original_span(start, end)
        found.append(
            _Token(
                raw=normalized.original[raw_start:raw_end],
                normalized=key,
                value=value,
                decimals=0,
                scale=1.0,
                is_percent=False,
                currency=_detect_currency(body[max(0, start - 28) : start], body[end : end + 18]),
                hedge=_detect_hedge(body[max(0, start - 28) : start]),
                start=raw_start,
                end=raw_end,
            )
        )

    for match in _FRACTION_SCALE_RE.finditer(body):
        fraction = _FRACTION_WORDS.get(match.group("frac"))
        scale = _SCALE_WORDS.get(match.group("scale"))
        if fraction and scale:
            add(match, fraction * scale, f"{match.group(0).strip()}")
    for match in _DUAL_SCALE_RE.finditer(body):
        scale = _SCALE_WORDS.get(match.group("scale"))
        if scale:
            add(match, 2.0 * scale, match.group(0).strip())
    for match in _SCALE_AND_HALF_RE.finditer(body):
        scale = _SCALE_WORDS.get(match.group("scale"))
        if scale:
            add(match, 1.5 * scale, match.group(0).strip())
    for match in _EN_HALF_SCALE_RE.finditer(body):
        scale = {"million": 1e6, "billion": 1e9, "thousand": 1e3}[match.group("scale").lower()]
        add(match, 0.5 * scale, f"0.5{match.group('scale')[0].upper()}")
    return found


# ---------------------------------------------------------------------------
# Matching one number against the documented pool
# ---------------------------------------------------------------------------

# When two documented numbers share a value the badge has to pick one: a figure the
# owner stated is theirs even if a computation lands on the same value; a computed
# figure outranks the solver's copy of it; an estimate loses to everything.
_PROVENANCE_PRIORITY: dict[ProvenanceType, int] = {
    ProvenanceType.USER_DATA: 0,
    ProvenanceType.COMPUTED: 1,
    ProvenanceType.OPTIMIZED: 2,
    ProvenanceType.SOURCED: 3,
    ProvenanceType.ESTIMATED: 4,
}


@dataclass(frozen=True)
class _Claim:
    """One number, its verdict, and (when refused) why."""

    token: _Token
    matched: bool
    source: str | None = None
    provenance: ProvenanceType | None = None
    code: RejectCode | None = None
    detail: str = ""


def _source_to_provenance(source: str) -> ProvenanceType:
    """Map a pool source id to one of the five provenance tags (prefix convention)."""
    if source.startswith("or:"):
        return ProvenanceType.OPTIMIZED
    if source.startswith("engine:") or source.startswith("unit:"):
        return ProvenanceType.COMPUTED
    if source.startswith("sourced:") or source.startswith("playbook:"):
        return ProvenanceType.SOURCED
    if source.startswith("estimated:"):
        return ProvenanceType.ESTIMATED
    if source.startswith("profile:"):
        return ProvenanceType.USER_DATA
    return ProvenanceType.COMPUTED


def _interpretations(token: _Token) -> list[tuple[float, float]]:
    """Legitimate readings of one written number: as written, and (for %) as a ratio."""
    written = (token.value, token.half_unit)
    if token.is_percent:
        return [written, (token.value / 100.0, token.half_unit / 100.0)]
    return [written]


def _match_token(
    token: _Token,
    pool: dict[str, float],
    tolerance_ratio: float,
) -> _Claim:
    if token.malformed or math.isnan(token.value):
        return _Claim(
            token,
            matched=False,
            code=RejectCode.MALFORMED_LITERAL,
            detail=f"'{token.raw}' is not a readable number.",
        )
    if not pool:
        return _Claim(
            token,
            matched=False,
            code=RejectCode.EMPTY_POOL,
            detail="no verified-number pool was supplied, so no figure can be grounded.",
        )

    grounded: list[tuple[float, float, str, ProvenanceType]] = []
    for source, reference in pool.items():
        if isinstance(reference, bool) or not isinstance(reference, (int, float)):
            continue
        ref = float(reference)
        for candidate, half_unit in _interpretations(token):
            allowed = half_unit + 1e-9
            if token.hedge is not _Hedge.NONE:
                allowed += abs(ref) * tolerance_ratio
            delta = abs(candidate - ref)
            if delta <= allowed:
                grounded.append((delta, allowed, source, _source_to_provenance(source)))
                break

    if grounded:
        delta, _allowed, source, provenance = min(
            grounded, key=lambda item: (item[0], item[1], item[2])
        )
        return _Claim(
            token,
            matched=True,
            source=source,
            provenance=provenance,
            detail=f"delta {delta:,.6g}",
        )

    # Nothing grounded it: explain the refusal against the nearest documented value.
    nearest: tuple[float, str, float, float] | None = None
    for source, reference in pool.items():
        if isinstance(reference, bool) or not isinstance(reference, (int, float)):
            continue
        ref = float(reference)
        for candidate, half_unit in _interpretations(token):
            delta = abs(candidate - ref)
            allowed = half_unit + (
                abs(ref) * tolerance_ratio if token.hedge is not _Hedge.NONE else 0.0
            )
            if nearest is None or delta < nearest[0]:
                nearest = (delta, source, allowed, ref)
    # A near miss (inside ten times the allowed window) is a wrong number; anything
    # further away is a number with no source at all.
    if nearest is not None and nearest[0] <= max(nearest[2], 1e-9) * 10:
        delta, source, allowed, ref = nearest
        return _Claim(
            token,
            matched=False,
            code=RejectCode.OUTSIDE_TOLERANCE,
            detail=(
                f"nearest documented '{source}' = {ref:,.4f}; off by {delta:,.4f} while the "
                f"written precision allows {allowed:,.4g}"
            ),
        )
    return _Claim(
        token,
        matched=False,
        code=RejectCode.NO_SOURCE,
        detail=(
            "no documented source (engine, optimization, profile fact or sourced research) "
            "carries this value"
        ),
    )


# ---------------------------------------------------------------------------
# The Critic: the part of trust that numbers cannot prove
# ---------------------------------------------------------------------------

_CONSTRAINT_LABELS: dict[str, tuple[str, str]] = {
    "monthly_fulfilment_capacity_orders": ("monthly fulfilment capacity", "طاقة التجهيز الشهرية"),
    "total_budget_max": ("total ad budget", "سقف ميزانية الإعلانات"),
    "working_capital_limit": ("working capital limit", "حد السيولة المتاحة"),
    "storage_capacity_units": ("storage capacity", "سعة التخزين"),
    "total_weekly_hours": ("weekly team hours", "ساعات الفريق الأسبوعية"),
    "inventory_limits": ("inventory limits", "حدود المخزون"),
}

_INCREASE_EN = (
    "double",
    "increase",
    "raise",
    "boost",
    "scale up",
    "put more",
    "shift more",
    "add more",
)
_INCREASE_AR = ("ضاعف", "زوّد", "زود", "ارفع", "كبّر", "كبر", "حول أكثر", "ضخ أكثر", "زيادة")
_SPEND_EN = ("ad budget", "ads budget", "advertising budget", "ad spend", "ads spend", "ads")
_SPEND_AR = (
    "ميزانية الإعلانات",
    "ميزانية الاعلانات",
    "ميزانية إعلانات",
    "ميزانية اعلانات",
    "الإنفاق الإعلاني",
    "الانفاق الاعلاني",
    "إنفاق إعلاني",
)
_CASH_WORDS_EN = ("cash", "working capital", "liquidity", "liquid")
_CASH_WORDS_AR = ("سيولة", "السيولة", "كاش", "رأس المال", "راس المال")
_LOSS_WORDS = ("loss", "loses", "losing", "negative", "خسارة", "خساره", "خاسر", "بالسالب")
_CERTAINTY_WORDS = (
    "guaranteed",
    "guarantee",
    "risk-free",
    "risk free",
    "will definitely",
    "100%",
    "مضمون",
    "مضمونة",
    "أكيد",
    "بالتأكيد",
    "من غير مخاطرة",
)
_ESTIMATE_WORDS = ("estimate", "estimated", "assumption", "assumed", "تقدير", "افتراض")

_NEGATIONS = ("not ", "cannot", "can't", "won't", "never", "no ", "مش", "لن ", "لا ", "مفيش", "غير")
_SENTENCE_SPLIT = re.compile(r"[.!?\n;؛]+")
_ARABIC_LETTERS = re.compile(r"[\u0621-\u064A]")
_ARABIC_RANGE = "\u0621-\u064A"

# (code, blocking) pairs: advisory findings are reported but never fail the gate.
_CRITIC_BLOCKING = {
    "CAPACITY_CONTRADICTION",
    "CASHFLOW_CONTRADICTION",
    "NEGATIVE_MARGIN_CONTRADICTION",
    "CERTAINTY_OVERCLAIM",
}
_CRITIC_ADVISORY = {"BINDING_CONSTRAINT_NOT_MENTIONED", "UNLABELED_ESTIMATE"}


def _contains_word(text: str, term: str) -> bool:
    """True when `term` appears as a word in the script it is written in.

    Substring search is wrong for Arabic: "تأكيد" (confirmation) contains "أكيد"
    (certain), and a check that cannot tell them apart would flag a normal
    confirmation step as a guarantee.
    """
    if _ARABIC_LETTERS.search(term):
        pattern = rf"(?<![{_ARABIC_RANGE}]){re.escape(term)}(?![{_ARABIC_RANGE}])"
    else:
        pattern = rf"(?<![A-Za-z]){re.escape(term)}(?![A-Za-z])"
    return re.search(pattern, text, re.IGNORECASE) is not None


def _sentences(text: str) -> list[str]:
    return [part for part in _SENTENCE_SPLIT.split(text) if part.strip()]


def _mentions(text: str, terms: tuple[str, ...]) -> bool:
    lowered = text.lower()
    return any(term in lowered for term in terms) or any(term in text for term in terms)


def _names_constraint(sentence: str, constraint: str) -> bool:
    label_en, label_ar = _CONSTRAINT_LABELS.get(
        constraint, (constraint.replace("_", " "), constraint.replace("_", " "))
    )
    if constraint in sentence or label_ar in sentence:
        return True
    lowered = sentence.lower()
    if label_en.lower() in lowered:
        return True
    tail = " ".join(label_en.split()[-2:]).lower()
    return bool(tail) and tail in lowered


def _spend_increase_sentence(text: str) -> str | None:
    """The first sentence that tells the reader to spend more on ads, if any."""
    for sentence in _sentences(text):
        if not _mentions(sentence, _SPEND_EN + _SPEND_AR):
            continue
        if not _mentions(sentence, _INCREASE_EN + _INCREASE_AR):
            continue
        lowered = sentence.lower()
        negated = any(word in lowered for word in _NEGATIONS) or any(
            word in sentence for word in _NEGATIONS
        )
        if negated:
            continue
        return sentence.strip()
    return None


def _critic_findings(
    *,
    response_text: str,
    binding_constraints: list[str],
    claims: list[_Claim],
) -> list[tuple[str, str]]:
    """Return (code, message) for every Critic finding, blocking or advisory."""
    findings: list[tuple[str, str]] = []
    constraints = [name for name in binding_constraints if name]
    increase_sentence = _spend_increase_sentence(response_text)

    capacity_binding = any("capacity" in name or "hours" in name for name in constraints)
    budget_binding = any("budget" in name for name in constraints)
    capacity_named = increase_sentence is not None and (
        any(_names_constraint(increase_sentence, name) for name in constraints)
        or _mentions(increase_sentence, ("bottleneck", "capacity", "القيد الخانق", "طاقة"))
    )
    if (
        capacity_binding
        and not budget_binding
        and increase_sentence is not None
        and not capacity_named
    ):
        findings.append(
            (
                "CAPACITY_CONTRADICTION",
                "Recommends more ad spend while fulfilment capacity is the binding "
                "constraint: extra orders cannot be shipped, so the spend cannot pay back.",
            )
        )

    cash_binding = any("working_capital" in name or "cash" in name for name in constraints)
    cash_named = increase_sentence is not None and _mentions(
        increase_sentence, _CASH_WORDS_EN + _CASH_WORDS_AR
    )
    if cash_binding and increase_sentence is not None and not cash_named:
        findings.append(
            (
                "CASHFLOW_CONTRADICTION",
                "Recommends spending more while working capital is the binding constraint, "
                "and never says the extra spend has to be financed from cash.",
            )
        )

    margin_negative = _stated_net_margin_is_negative(response_text)
    if margin_negative and increase_sentence is not None:
        findings.append(
            (
                "NEGATIVE_MARGIN_CONTRADICTION",
                "States that a delivered order loses money and still recommends spending more "
                "on ads: every extra order deepens the loss until unit economics are fixed.",
            )
        )

    certainty = [word for word in _CERTAINTY_WORDS if _contains_word(response_text, word)]
    if certainty:
        findings.append(
            (
                "CERTAINTY_OVERCLAIM",
                "Promises certainty a projection cannot support: "
                + ", ".join(sorted(set(certainty)))
                + ". Say what the figure assumes instead.",
            )
        )

    if constraints and not any(_names_constraint(response_text, name) for name in constraints):
        labels = [
            _CONSTRAINT_LABELS.get(name, (name.replace("_", " "), name))[0] for name in constraints
        ]
        findings.append(
            (
                "BINDING_CONSTRAINT_NOT_MENTIONED",
                "The binding constraint is never named, so the reader cannot see what actually "
                "limits them: " + ", ".join(labels),
            )
        )

    estimated = [
        claim
        for claim in claims
        if claim.matched and claim.provenance is ProvenanceType.ESTIMATED
    ]
    if estimated and not _mentions(response_text, _ESTIMATE_WORDS):
        findings.append(
            (
                "UNLABELED_ESTIMATE",
                "Carries estimated figures ("
                + ", ".join(claim.token.normalized for claim in estimated)
                + ") without telling the reader they are estimates.",
            )
        )

    return findings


_NET_MARGIN_LABEL = re.compile(
    r"(?:net\s*margin(?:\s*/\s*order)?|صافي\s*هامش(?:\s*الطلب)?|هامش\s*الطلب)[^\-\d\n]{0,24}"
    r"(?P<value>-\d[\d,]*(?:\.\d+)?)",
    re.IGNORECASE,
)


def _stated_net_margin_is_negative(text: str) -> bool:
    """True when the reply itself says a delivered order's net margin is negative."""
    if _NET_MARGIN_LABEL.search(text) is not None:
        return True
    return bool(_mentions(text, _LOSS_WORDS)) and _mentions(
        text, ("per order", "each order", "الطلب", "للطلب")
    )


# ---------------------------------------------------------------------------
# The verifier
# ---------------------------------------------------------------------------


@dataclass
class _Verification:
    """Full audit trail: one claim per number plus the contract report."""

    report: TrustVerificationReport
    claims: list[_Claim] = field(default_factory=list)
    exemptions: list[_Exemption] = field(default_factory=list)

    def rejection_code(self, raw_text: str) -> RejectCode | None:
        """Look up why one written number was refused (None when it was verified)."""
        for claim in self.claims:
            if claim.token.normalized == raw_text or claim.token.raw == raw_text:
                return claim.code
        return None


class DeterministicTrustVerifier:
    """Numeric verifier + provenance tagger + Critic pass implementing `TrustVerifierProtocol`."""

    def verify_text(
        self,
        *,
        response_text: str,
        verified_number_pool: dict[str, float],
        tolerance_ratio: float = 0.015,
        binding_constraints: list[str] | None = None,
    ) -> TrustVerificationReport:
        """Verify every number programmatically, attach provenance tags, run the Critic."""
        return self.verify(
            response_text=response_text,
            verified_number_pool=verified_number_pool,
            tolerance_ratio=tolerance_ratio,
            binding_constraints=binding_constraints,
        ).report

    def verify(
        self,
        *,
        response_text: str,
        verified_number_pool: dict[str, float],
        tolerance_ratio: float = 0.015,
        binding_constraints: list[str] | None = None,
    ) -> _Verification:
        """Verify and keep the typed refusal reason for every number."""
        tokens, exemptions = _extract_tokens(response_text)
        claims = [
            _match_token(token, verified_number_pool, tolerance_ratio) for token in tokens
        ]

        verified = [claim for claim in claims if claim.matched]
        refused = [claim for claim in claims if not claim.matched]

        provenance_tags: dict[str, ProvenanceType] = {}
        for claim in verified:
            if claim.provenance is not None:
                provenance_tags.setdefault(claim.token.normalized, claim.provenance)

        findings = _critic_findings(
            response_text=response_text,
            binding_constraints=list(binding_constraints or []),
            claims=claims,
        )
        blocking = [item for item in findings if item[0] in _CRITIC_BLOCKING]
        critic_issues = [
            f"[{code}] {message}" for code, message in findings if code in _CRITIC_BLOCKING
        ] + [
            f"[{code}] (advisory) {message}"
            for code, message in findings
            if code in _CRITIC_ADVISORY
        ]
        critic_passed = not blocking
        passed = not refused and critic_passed

        reasons: list[str] = []
        if refused:
            listed = "; ".join(
                f"{claim.token.raw} [{claim.code}]"
                + (f" ({claim.detail})" if claim.detail else "")
                for claim in refused
            )
            reasons.append(f"Unverified numbers detected: {listed}")
        reasons.extend(f"Critic: {issue}" for issue in critic_issues if "(advisory)" not in issue)

        return _Verification(
            report=TrustVerificationReport(
                passed=passed,
                verified_numbers=len(verified),
                unverified_numbers=len(refused),
                badges_attached=True,
                claims=[
                    NumericClaim(
                        raw_text=claim.token.normalized,
                        parsed_value=0.0 if math.isnan(claim.token.value) else claim.token.value,
                        matched=claim.matched,
                        matched_source=claim.source,
                        provenance_type=claim.provenance,
                    )
                    for claim in claims
                ],
                provenance_tags=provenance_tags,
                critic_passed=critic_passed,
                critic_issues=critic_issues,
                rejection_reason=" | ".join(reasons) if reasons else None,
            ),
            claims=claims,
            exemptions=exemptions,
        )

    @staticmethod
    def run_critic_pass(
        *,
        response_text: str,
        binding_constraints: list[str],
    ) -> list[str]:
        """Critic-only entry point: every finding, blocking ones first."""
        findings = _critic_findings(
            response_text=response_text,
            binding_constraints=list(binding_constraints),
            claims=[],
        )
        return [
            f"[{code}]" + (" (advisory) " if code in _CRITIC_ADVISORY else " ") + message
            for code, message in findings
        ]


__all__ = ["DeterministicTrustVerifier", "RejectCode"]
