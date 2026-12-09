# ADR-006: Pre-LLM PII Anonymization & Business Metric Preservation

- **Status:** Accepted
- **Date:** 2026-12-09
- **Owners:** محمد خيري، أمير، مينا

## Context
Egyptian Personal Data Protection Law (151/2020) and GDPR standards require preventing personal customer identifiers (names, phone numbers, emails, national IDs, payment cards) from leaking to external LLM providers. At the same time, Rita's financial and OR engines depend critically on preserving all business figures (budgets, AOV, COGS, return rates, order counts) in both ASCII and Arabic-Indic digits (`٠–٩`).

## Decision
1. **Mandatory Pre-Dispatch Guard:** `core/gateway/LiteLLMGateway` invokes `scrub_pii(...)` automatically before every external `complete_structured` and `stream_text` call, in addition to `core/orchestrator`'s Stage 1 (`intake`) sanitization.
2. **Redaction Coverage (`core/gateway/pii_filter.py`):**
   - Emails → `[REDACTED_EMAIL]`
   - Payment cards (13–19 digits passing Luhn checksum) → `[REDACTED_CARD]`
   - Egyptian 14-digit National IDs (validated century + YYMMDD structure) → `[REDACTED_ID]`
   - Egyptian (`010/011/012/015`, `+20`), Gulf (`+966/+971/+965/+974/+973/+968`, `05x`), and international phones in both ASCII and Arabic-Indic digits → `[REDACTED_PHONE]`
   - Contextual personal names in English and Arabic (`اسمي`, `العميل`, `تواصل مع`, `Contact:`, `My name is`) with stopword guards → `[REDACTED_NAME]`
3. **1-to-1 Shadow Digit Matching:** Arabic-Indic digits are normalized on an equal-length shadow string for pattern matching so only matched PII spans are redacted, leaving non-PII Arabic business numerals (`٤٢٠٠`) untouched.
4. **Safe Audit Logging:** `scrub_pii_with_audit(...)` logs only aggregate counts per category (`{"phone": 1, "email": 1}`) and **never** logs or persists raw PII values.

## Consequences
- Zero raw PII leaves Rita's backend in LLM prompts or logs.
- Business numbers remain 100% intact for downstream deterministic calculation and trust verification.
