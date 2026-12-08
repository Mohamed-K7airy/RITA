# core/contracts
**Contract Governance:** يوسف مصطفى (`ToolResult`, `StreamEvent`, `PipelineStage`) • خيري (`Fact`, `BusinessProfileSnapshot`) • سمعان (`OptimizationRequest`, `OptimizationResult`) • جشوا (`DataAnalysisResult`, `Playbook`, `ResearchBundle`) • أمير (`TrustVerificationReport`)

Single Source of Truth for all locked Pydantic v2 contracts and `Protocol` interfaces across the 5 AI Core streams.

## Non-Negotiable Rules
1. **No one builds on an unlocked contract:** Lock schema changes here first via reviewed PR.
2. **Zero infrastructure imports:** Only Python stdlib + `pydantic` are allowed in `core/contracts/`.
3. **One-way dependency:** All `core/*` modules import from `core/contracts/`, never the reverse.
4. **Strict units & provenance:** Every ratio MUST be in `[0.0, 1.0]`; every number carries `ProvenanceType`.
