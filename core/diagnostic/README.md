# core/diagnostic
**Owner:** خيري

Bilingual (EN + Egyptian/MSA Arabic) diagnostic question bank, structured `Fact` extraction from real conversations, and `stage` / `bottleneck` classification.

## Contracts to Implement
- `DiagnosticExtractorProtocol` in [`core/contracts/protocols.py`](../contracts/protocols.py)
- Canonical keys in `CanonicalFactKey` ([`core/contracts/facts.py`](../contracts/facts.py))

## Starter Files
- `question_bank.py`: Bilingual `DIAGNOSTIC_QUESTIONS` + `get_next_diagnostic_questions(...)`.
- `extractor.py`: `BilingualDiagnosticExtractor` (upgrade to LLM structured extraction using `LiteLLMGateway`).

## Acceptance Criteria
1. Extracts `stage` (`idea | first_customers | growth | scale`) and `bottleneck` accurately from real EN & Egyptian Arabic conversations.
2. Every extracted `Fact` uses a `CanonicalFactKey` and valid unit (`RATIO` strictly in `[0.0, 1.0]`).
3. Never fabricates missing numbers — flags unknown metrics for the question bank instead.
