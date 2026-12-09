"""PII Scrubber (`core/gateway/pii_filter.py` — Owner: محمد خيري).

Principle #7: Runs BEFORE every external LLM call so customer names,
phone numbers, emails, national IDs, and payment cards never leave Rita's backend.
Business numbers (budgets, AOV, orders, percentages) are strictly preserved.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)

_DIGIT_NORMALIZATION = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")

# 13-19 digit sequences (optionally separated by single spaces or hyphens) — validated via Luhn.
_CARD_CANDIDATE_RE = re.compile(r"(?<!\d)(?:\d[ \-]?){13,18}\d(?!\d)")

# Egyptian 14-digit National ID: century (2|3) + YY + MM (01-12) + DD (01-31) + 7 digits.
_EGYPT_NID_RE = re.compile(
    r"(?<!\d)[23]\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{7}(?!\d)"
)

# Egyptian mobile/landline, Gulf (+966/+971/+965/+974/+973/+968 or 05x), and international phones.
_PHONE_RE = re.compile(
    r"(?<!\d)(?:"
    r"(?:(?:\+|00)20[\s\-]?)?0?1[0125]\d[\s\-]?\d{3,4}[\s\-]?\d{4}"
    r"|(?:\+|00)20[\s\-]?[2-9]\d?[\s\-]?\d{7,8}"
    r"|(?:\+|00)(?:966|971|965|974|973|968)[\s\-]?0?\d(?:[\s\-]?\d){7,8}"
    r"|05\d[\s\-]?\d{3}[\s\-]?\d{4}"
    r"|\+\d{1,3}[\s\-]?\(?\d{2,4}\)?[\s\-]?\d{3,4}[\s\-]?\d{3,4}"
    r"|\(?\d{3}\)?[\s\-]\d{3}[\s\-]\d{4}"
    r")(?!\d)"
)

_EN_NAME_CONTEXT_RE = re.compile(
    r"\b((?i:my\s+name\s+is|contact(?:\s+person)?\s*(?::|is)?|"
    r"customer(?:\s+name)?\s*(?::|is)?|client(?:\s+name)?\s*(?::|is)?|"
    r"owner(?:\s+name)?\s*(?::|is)?)\s+)"
    r"([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20}){0,2})\b"
)

_AR_NAME_TRIGGERS = frozenset(
    {
        "اسمي",
        "العميل",
        "العميلة",
        "الأستاذ",
        "الاستاذ",
        "أستاذ",
        "المهندس",
        "الدكتور",
    }
)

_AR_NAME_CONTEXT_RE = re.compile(
    r"((?:و)?(?:اسمي|العميل|العميلة|تواصل\s+مع|الأستاذ|الاستاذ|أستاذ|المهندس|الدكتور|د\.|أ\.)\s+)"
    r"([\u0621-\u064A]{2,20}(?:\s+[\u0621-\u064A]{2,20}){0,2})"
)

_AR_NAME_STOPWORDS = frozenset(
    {
        "و",
        "أو",
        "او",
        "في",
        "من",
        "على",
        "علي",
        "عن",
        "مع",
        "إلى",
        "الى",
        "عندي",
        "عايز",
        "محتاج",
        "رقمي",
        "رقم",
        "كلمني",
        "الميزانية",
        "ميزانية",
        "المتجر",
        "متجر",
        "المشروع",
        "مشروع",
        "الطلب",
        "طلبات",
        "شغال",
        "ببيع",
        "بصرف",
        "عشان",
        "هو",
        "هي",
        "ده",
        "دي",
        "اللي",
        "بس",
        "مش",
        "لا",
        "نعم",
    }
)


@dataclass(frozen=True)
class PIIScrubResult:
    """Result of PII scrubbing with safe aggregate audit counts (never stores raw PII)."""

    cleaned_text: str
    counts: dict[str, int] = field(default_factory=dict)

    @property
    def total_redacted(self) -> int:
        return sum(self.counts.values())

    @property
    def had_pii(self) -> bool:
        return self.total_redacted > 0


def _passes_luhn(digits: str) -> bool:
    """Validate a candidate payment card number using the Luhn checksum."""
    if not digits.isdigit() or not (13 <= len(digits) <= 19):
        return False
    total = 0
    reverse_digits = digits[::-1]
    for idx, ch in enumerate(reverse_digits):
        n = int(ch)
        if idx % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return total % 10 == 0


def _replace_spans_via_ascii(
    text: str,
    pattern: re.Pattern[str],
    placeholder: str,
    *,
    validator: re.Pattern[str] | None = None,
    luhn_check: bool = False,
) -> tuple[str, int]:
    """Match pattern on 1-to-1 digit-normalized shadow string and redact on original text."""
    _ = validator
    ascii_shadow = text.translate(_DIGIT_NORMALIZATION)
    matches: list[tuple[int, int]] = []
    for match in pattern.finditer(ascii_shadow):
        if luhn_check:
            digits = re.sub(r"\D", "", match.group(0))
            if not _passes_luhn(digits):
                continue
        matches.append((match.start(), match.end()))

    if not matches:
        return text, 0

    parts: list[str] = []
    cursor = 0
    for start, end in matches:
        parts.append(text[cursor:start])
        parts.append(placeholder)
        cursor = end
    parts.append(text[cursor:])
    return "".join(parts), len(matches)


def _is_ar_name_boundary(token: str) -> bool:
    if token in _AR_NAME_STOPWORDS or token in _AR_NAME_TRIGGERS:
        return True
    if token.startswith("و") and len(token) > 2:
        stem = token[1:]
        if stem in _AR_NAME_STOPWORDS or stem in _AR_NAME_TRIGGERS:
            return True
    return False


def _redact_arabic_contextual_names(text: str) -> tuple[str, int]:
    """Redact Arabic contextual names iteratively so adjacent mentions are both caught."""
    total_count = 0
    current = text
    # Pass up to 3 times in case a trailing trigger token was restored on a prior match
    for _ in range(3):
        pass_count = 0

        def _sub(match: re.Match[str]) -> str:
            nonlocal pass_count
            prefix = match.group(1)
            candidate_tokens = match.group(2).split()
            name_tokens: list[str] = []
            trailing_tokens: list[str] = []
            for tok in candidate_tokens:
                if not trailing_tokens and not _is_ar_name_boundary(tok):
                    name_tokens.append(tok)
                else:
                    trailing_tokens.append(tok)
            if not name_tokens:
                return match.group(0)
            pass_count += 1
            suffix = (" " + " ".join(trailing_tokens)) if trailing_tokens else ""
            return f"{prefix}[REDACTED_NAME]{suffix}"

        updated = _AR_NAME_CONTEXT_RE.sub(_sub, current)
        total_count += pass_count
        if pass_count == 0 or updated == current:
            break
        current = updated
    return current, total_count


def scrub_pii_with_audit(text: str) -> PIIScrubResult:
    """Mask personal identifiers and return safe aggregate audit counts (zero raw PII logged)."""
    if not text:
        return PIIScrubResult(cleaned_text=text, counts={})

    counts: dict[str, int] = {}

    # 1. Emails
    cleaned, email_hits = _EMAIL_RE.subn("[REDACTED_EMAIL]", text)
    if email_hits:
        counts["email"] = email_hits

    # 2. Payment cards (before phones/IDs so 16-digit cards are not partially matched)
    cleaned, card_hits = _replace_spans_via_ascii(
        cleaned, _CARD_CANDIDATE_RE, "[REDACTED_CARD]", luhn_check=True
    )
    if card_hits:
        counts["card"] = card_hits

    # 3. Egyptian National IDs (14 digits)
    cleaned, nid_hits = _replace_spans_via_ascii(cleaned, _EGYPT_NID_RE, "[REDACTED_ID]")
    if nid_hits:
        counts["national_id"] = nid_hits

    # 4. Phones (Egyptian, Gulf, international — ASCII & Arabic-Indic digits)
    cleaned, phone_hits = _replace_spans_via_ascii(cleaned, _PHONE_RE, "[REDACTED_PHONE]")
    if phone_hits:
        counts["phone"] = phone_hits

    # 5. Contextual personal names (EN + AR)
    cleaned, en_name_hits = _EN_NAME_CONTEXT_RE.subn(r"\1[REDACTED_NAME]", cleaned)
    cleaned, ar_name_hits = _redact_arabic_contextual_names(cleaned)
    name_hits = en_name_hits + ar_name_hits
    if name_hits:
        counts["name"] = name_hits

    result = PIIScrubResult(cleaned_text=cleaned, counts=counts)
    if result.had_pii:
        logger.info("PII scrubbed prior to external LLM call: %s", counts)
    return result


def scrub_pii(text: str) -> str:
    """Mask personal identifiers before forwarding text to any LLM provider."""
    return scrub_pii_with_audit(text).cleaned_text
