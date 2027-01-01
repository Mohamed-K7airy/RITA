# ريتا (Rita) — Bilingual AI Business Decision & OR Co-Pilot

**Rita** is a bilingual (**English LTR + Arabic RTL**) AI Business Decision & Growth Co-Pilot combining:
1. **7-Agent Collaborative Multi-Agent System & LangGraph Orchestrator (`core/orchestrator/multi_agent`, `core/orchestrator`):** Supervisor-led multi-agent team (`supervisor`, `diagnostic`, `data_analyst`, `or_strategist`, `competitor_strategist`, `research_playbook`, `critic`) with parallel specialist delegation, Reflection Critic gate, Postgres state persistence, Typed SSE streaming (`agent_role`-tagged), plus backward-compatible single-agent & 6-stage offline modes.
2. **Operations Research & Game-Theory Engines (`core/optimization`, `core/game_theory`):** Deterministic LP/MILP/Convex optimization (`SciPy HiGHS`, `OR-Tools`, `CVXPY`) delivering **Optimal Uplift**, exact/bounded **Shadow Prices**, and **Elastic Infeasibility Relaxation** in `< 2s`, plus deterministic **Single-Leader Multi-Follower Stackelberg (Backward Induction + Normal-Form Pure/Mixed Nash + LP Minimax)** team coordination and **Stackelberg/Bertrand-Nash** competitive pricing (`POST /v1/game-theory/multi-follower-stackelberg`, `POST /v1/game-theory/stackelberg`).
3. **Living Business Profile & Gateway (`core/profile`, `core/gateway`, `core/diagnostic`):** Versioned canonical `Fact`s with mandatory provenance, multi-provider LLM routing with fallback, cost tracking, and pre-call PII scrubbing.
4. **Client Data, Hard-Filtered Playbooks & Background Researcher (`core/data`, `core/playbooks`, `core/research`):** Aggregate-only CSV/Excel analysis (AOV, return rate, per-SKU contribution margins), 15 bilingual playbooks returning missing-fact questions instead of guessing, and a background Researcher Agent (`3–5` dated URL sources, token cap, per-niche cache).
5. **Trust & Evals Gate (`core/trust`, `evals/`):** Programmatic numeric verifier, provenance tagging, Critic pass, bilingual golden cases, and CI quality gate.

---

## Architecture & Team Ownership (AI Core)

| # | Stream | Modules | Owner |
|---|---|---|---|
| 1 | **Orchestrator & Contracts** | [`core/orchestrator/`](core/orchestrator/) • [`core/contracts/`](core/contracts/) | **يوسف** |
| 2 | **Operations Research (OR)** | [`core/optimization/`](core/optimization/) | **سمعان** |
| 3 | **Profile, Gateway & Diagnostic** | [`core/profile/`](core/profile/) • [`core/gateway/`](core/gateway/) • [`core/diagnostic/`](core/diagnostic/) | **خيري** |
| 4 | **Data, Playbooks & Researcher** | [`core/data/`](core/data/) • [`core/playbooks/`](core/playbooks/) • [`core/research/`](core/research/) | **جشوا** |
| 5 | **Trust, Critic & Evals** | [`core/trust/`](core/trust/) • [`evals/`](evals/) | **أمير** |

### Start Here & Locked Specs
- **Team Onboarding Guide:** [`docs/AI_CORE_START_HERE.md`](docs/AI_CORE_START_HERE.md)
- **Typed SSE Protocol Spec:** [`docs/specs/sse_protocol.md`](docs/specs/sse_protocol.md)
- **ToolResult & 6-Stage Pipeline Spec:** [`docs/specs/tool_contracts_and_pipeline.md`](docs/specs/tool_contracts_and_pipeline.md)
- **OR Mathematical Models Spec:** [`docs/specs/or_models_spec.md`](docs/specs/or_models_spec.md)

---

## Quick Verification Commands

```powershell
# Lint check
ruff check core evals tests scripts

# Run unit, contract, architecture DAG & 200 OR property-invariant tests
pytest -v

# Run bilingual golden evaluation gate
python evals/runner.py

# Run 6-stage bilingual E2E CLI demo (EN + Egyptian AR + Infeasible target relaxation)
python scripts/demo_vertical_slice.py
```
