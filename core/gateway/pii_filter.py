"""PII Scrubber (`core/gateway/pii_filter.py` — Owner: محمد خيري).

Principle #7: Runs BEFORE every external LLM call so customer names,
phone numbers, and emails never leave Rita's backend.
"""

from __future__ import annotations

import re

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# Covers Egyptian (010/011/012/015), Gulf (+966/+971), and general international numbers
_PHONE_RE = re.compile(
    r"(?:\+?\d{1,3}[\s\-]?)?"
    r"(?:\(?0?1[0125]\d?\)?[\s\-]?\d{3,4}[\s\-]?\d{4}|\d{3}[\s\-]\d{3}[\s\-]\d{4})"
)


def scrub_pii(text: str) -> str:
    """Mask personal identifiers before forwarding text to any LLM provider.

    TODO (محمد خيري):
        - Extend with Arabic/English personal name NER or structured redaction rules.
        - Add national ID / credit card patterns and audit logging (without storing raw PII).
        - Preserve business metric numbers (budget, AOV, orders) untouched!
    """
    masked = _EMAIL_RE.sub("[REDACTED_EMAIL]", text)
    masked = _PHONE_RE.sub("[REDACTED_PHONE]", masked)
    return masked
