# core/research
**Owner:** جشوا

Background **Researcher Agent** with search, read, and structured extraction tools producing a cached, provenance-backed `ResearchBundle` per niche.

## Contracts to Implement
- `ResearcherProtocol` in [`core/contracts/protocols.py`](../contracts/protocols.py)
- `ResearchRequest`, `ResearchFinding`, `ResearchBundle` in [`core/contracts/research.py`](../contracts/research.py)

## Hard Constraints Enforced by Contract
1. **Background-only:** `ResearchRequest.background_only == True` — interactive orchestrator turns ONLY call `get_cached_bundle(...)` and never block on live web calls.
2. **Source bounds:** Strictly **3 to 5** unique `source_url`s per `ResearchBundle`.
3. **Provenance:** Every `ResearchFinding` MUST carry a valid HTTP(S) `source_url` + explicit `source_date`.
4. **Token ceiling & Cache:** `tokens_used <= token_budget`, cached per `(niche, market)` with TTL (`NicheResearchCache`).
