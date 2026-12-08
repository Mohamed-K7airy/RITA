# core/playbooks
**Owner:** جشوا

Bilingual YAML Playbook schema, strict hard-filtered selector (`niche` + `stage` + `bottleneck`), missing-facts question generator, and 15 bilingual playbooks with honest `evidence_status`.

## Contracts to Implement
- `PlaybookSelectorProtocol` in [`core/contracts/protocols.py`](../contracts/protocols.py)
- `Playbook`, `EvidenceStatus`, `PlaybookSelectionResult` in [`core/contracts/playbooks_and_trust.py`](../contracts/playbooks_and_trust.py)

## Key Behavior Already Enforced in `selector.py`
1. Hard filters strictly on `(niche, stage, bottleneck)`.
2. If any `required_facts` are missing from `profile.facts`, the playbook is **blocked** (not blindly selected) and localized `follow_up_questions` are returned.
3. Every YAML file in [`content/playbooks/`](../../content/playbooks/) must declare an explicit `evidence_status` (`field_tested | benchmark_backed | hypothesis`).
