# ريتا (Rita) — Bilingual Multi-Agent AI Business Decision, OR & Game-Theory Co-Pilot

**Rita** is a bilingual (**English LTR + Arabic RTL**) AI Business Decision & Growth Co-Pilot combining:
1. **7-Agent Collaborative Multi-Agent System (`core/orchestrator/multi_agent`):** Supervisor-led team (`supervisor`, `diagnostic`, `data_analyst`, `or_strategist`, `competitor_strategist`, `research_playbook`, `critic`) with strict per-agent tool scoping, parallel specialist delegation, verified `[[slot_id]]` Number Slots, Reflection Critic gate, Postgres state persistence, and `agent_role`-tagged Typed SSE streaming — plus backward-compatible single-agent (`build_production_agent`) and 6-stage offline (`build_offline_orchestrator`) modes.
2. **Deterministic Game-Theory Engine (`core/game_theory`):**
   - **Single-Leader, Multi-Follower Stackelberg + Backward Induction (`multi_follower_stackelberg.py`):** Models the `supervisor` as Leader committing to a strategic posture (`aggressive_growth`, `balanced_scale`, `cash_protection`, `price_defense`) while 4 specialist Followers (`or_strategist`, `data_analyst`, `competitor_strategist`, `research_playbook`) play a Normal-Form Nash Equilibrium subgame.
   - **Normal-Form Games & Exact LP Minimax (`normal_form.py`):** Exact Pure Strategy Nash Equilibrium enumeration, Mixed Strategy Nash Equilibrium solver, and exact Linear-Programming Minimax (`SciPy HiGHS`) worst-case safety audit enforced by the `critic` Agent across 4 adversarial market shocks.
   - **Competitive-Pricing Stackelberg & Bertrand-Nash (`stackelberg.py`):** Two-player leader-follower pricing game against external competitors quantifying `first_mover_advantage`, `value_of_anticipation`, follower reaction slope, and own-price elasticity sensitivity.
3. **Operations Research Engine (`core/optimization`):** Deterministic LP/MILP/Convex optimization (`SciPy HiGHS`, `OR-Tools`, `CVXPY`) across 4 production models (`budget_allocation`, `pricing_product_mix`, `inventory_cashflow`, `sales_capacity`) delivering **Optimal Uplift**, exact/bounded **Shadow Prices**, and **Elastic Infeasibility Relaxation** in `< 2s`.
4. **Living Business Profile, Financial Engine & Gateway (`core/profile`, `core/engine`, `core/gateway`, `core/diagnostic`):** Versioned canonical `Fact`s with mandatory provenance, deterministic unit-economics & FX engine, multi-provider LLM routing (`LiteLLM` / Groq / Gemini / OpenAI) with fallback, cost tracking, and pre-call PII scrubbing.
5. **Client Data, Hard-Filtered Playbooks & Background Researcher (`core/data`, `core/playbooks`, `core/research`):** Aggregate-only Polars CSV/Excel analysis (automatic PII column dropping, AOV, return rate, per-SKU contribution margins), 15 bilingual playbooks returning missing-fact questions instead of guessing, and a non-blocking background Researcher Agent (`3–5` dated URL sources, token cap, per-niche cache).
6. **Trust, Critic & Evals Gate (`core/trust`, `evals/`):** Programmatic numeric verifier, provenance tagging, deterministic Minimax & binding-constraint Critic checks, bilingual golden cases, and strict one-way architecture DAG tests.

---

## 7-Agent Multi-Agent Roster

| # | Agent Role | Mission & Game-Theory Role | Scoped Tools |
|---|---|---|---|
| 1 | **`supervisor`** | User-facing coordinator & **Stackelberg Leader** (fast path on greetings; parallel delegation on complex turns) | `delegate_to_agent`, `coordinate_team_stackelberg`, `think_deeper`, `ask_user` |
| 2 | **`diagnostic`** | Extracts & persists explicit canonical facts, checks readiness (runs before parallel specialists) | `save_business_facts`, `get_profile_details`, `check_readiness` |
| 3 | **`data_analyst`** | **Follower #2 (Cash-Flow Guardian)** — deterministic unit economics & Polars CSV/Excel sales analysis | `analyze_sales_file`, `compute_unit_economics`, `inspect_last_result` |
| 4 | **`or_strategist`** | **Follower #1 (Growth Optimizer)** — solves all 4 LP/MILP models & non-mutating what-if scenarios | `run_optimization`, `compare_scenarios`, `inspect_last_result`, `think_deeper` |
| 5 | **`competitor_strategist`** | **Follower #3 (Pricing Strategist)** — 2-player Stackelberg & Bertrand-Nash competitive pricing | `simulate_competitor_response`, `get_market_research`, `inspect_last_result`, `think_deeper` |
| 6 | **`research_playbook`** | **Follower #4 (Ops & Playbooks)** — hard-filtered bilingual playbooks & cached niche research | `find_playbooks`, `get_market_research`, `inspect_last_result` |
| 7 | **`critic`** | **Reflection & LP Minimax Gate** — numeric Trust Gate, Minimax worst-case safety check, LLM review | Deterministic `TrustVerifierProtocol` + Minimax safety gate + LLM audit |

---

## Architecture & Team Ownership (AI Core)

| # | Stream | Modules | Owner |
|---|---|---|---|
| 1 | **Orchestrator, Multi-Agent & Contracts** | [`core/orchestrator/`](core/orchestrator/) • [`core/contracts/`](core/contracts/) | **يوسف** |
| 2 | **Operations Research (OR) & Game Theory** | [`core/optimization/`](core/optimization/) • [`core/game_theory/`](core/game_theory/) | **سمعان** |
| 3 | **Profile, Gateway & Diagnostic** | [`core/profile/`](core/profile/) • [`core/gateway/`](core/gateway/) • [`core/diagnostic/`](core/diagnostic/) | **خيري** |
| 4 | **Data, Playbooks & Researcher** | [`core/data/`](core/data/) • [`core/playbooks/`](core/playbooks/) • [`core/research/`](core/research/) | **جشوا** |
| 5 | **Trust, Critic & Evals** | [`core/trust/`](core/trust/) • [`evals/`](evals/) | **أمير** |

### Start Here & Interactive Guides
- **Interactive Architecture & Game-Theory Guide (Arabic RTL HTML + Live Simulator):** [`docs/Rita_MultiAgent_GameTheory_Guide.html`](docs/Rita_MultiAgent_GameTheory_Guide.html)
- **Team Onboarding Guide:** [`docs/AI_CORE_START_HERE.md`](docs/AI_CORE_START_HERE.md)
- **Typed SSE Protocol Spec:** [`docs/specs/sse_protocol.md`](docs/specs/sse_protocol.md)
- **ToolResult & 6-Stage Pipeline Spec:** [`docs/specs/tool_contracts_and_pipeline.md`](docs/specs/tool_contracts_and_pipeline.md)
- **OR Mathematical Models Spec:** [`docs/specs/or_models_spec.md`](docs/specs/or_models_spec.md)

---

## Local Server & API Quick Start

1. Copy `.env.example` to `.env` and add your LLM key (`GROQ_API_KEY`, `GEMINI_API_KEY`, or `OPENAI_API_KEY`).
   - **Auto-Activation:** The 7-agent Multi-Agent + Game Theory mode activates **automatically** whenever an LLM API key is configured (or explicitly via `RITA_USE_MULTI_AGENT=true`). Without keys, it runs safely in offline deterministic mode.
2. Start the FastAPI AI Core service:

```powershell
uvicorn apps.api.main:app --host 127.0.0.1 --port 8001 --reload
```

### Key FastAPI Endpoints (`apps/api/main.py`)
- `GET /health` — Liveness probe reporting `agentMode`, 7-agent `agentRoster`, OR models, and Game-Theory models.
- `GET /v1/capabilities` — Capability discovery for OR, Game Theory, and Multi-Agent roster.
- `POST /sessions/{session_id}/stream` — Typed SSE streaming endpoint emitting `agent.step` (with `agent_role`), `or.result`, `text.delta`, `trust.verified`, `report.ready`, and `stream.done`.
- `POST /v1/game-theory/multi-follower-stackelberg` — Deterministic 1-Leader / 4-Follower Stackelberg Backward Induction + Normal-Form Nash + LP Minimax endpoint.
- `POST /v1/game-theory/stackelberg` — Deterministic 2-player Stackelberg & Bertrand-Nash competitive pricing endpoint.
- `POST /v1/optimize` — HMAC-SHA256 signed Operations Research v1 bridge (all 4 LP/MILP models).

---

## Quick Verification Commands

```powershell
# Lint check (zero errors)
ruff check core apps evals tests scripts

# Run full unit, contract, Multi-Agent, Game-Theory, architecture DAG & OR property tests
pytest -v

# Run bilingual golden evaluation gate (8/8 golden cases)
python evals/runner.py

# Run 6-stage bilingual E2E CLI demo (EN + Egyptian AR + Infeasible target relaxation)
python scripts/demo_vertical_slice.py
```
