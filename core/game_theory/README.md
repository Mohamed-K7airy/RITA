# core/game_theory

Deterministic Game-Theory engine powering Rita's **Multi-Agent Coordinator** (`supervisor` + 4 specialist followers + `critic`) and the **Competitor Strategist Agent** (`competitor_strategist`).

## Models Implemented
1. **Normal-Form Games & Exact LP Minimax (`normal_form.py`)**:
   - Finite N-player Normal-Form Game solver finding all **Pure Strategy Nash Equilibria** and computing **Mixed Strategy Nash Equilibria** (exact 2-player support enumeration + N-player multiplicative-weights/replicator refinement with verified regret bound `epsilon`).
   - Exact **Minimax** zero-sum / worst-case security-level solver (`solve_minimax_lp`) via Linear Programming (`SciPy HiGHS`) returning both pure maximin and mixed minimax strategies.
2. **Single-Leader, Multi-Follower Stackelberg + Backward Induction (`multi_follower_stackelberg.py`)**:
   - **Leader:** `supervisor` commits to a strategic posture (`aggressive_growth`, `balanced_scale`, `cash_protection`, `price_defense`).
   - **Followers (4 Specialist Agents):** `or_strategist`, `data_analyst`, `competitor_strategist`, and `research_playbook` play a 4-player Normal-Form Nash Equilibrium subgame for each Leader commitment.
   - Solved via **Backward Induction** (Stage 2 follower equilibria first, Stage 1 optimal Leader commitment second), paired with the **Critic Agent's LP Minimax safety audit** across 4 adversarial market shocks (`normal_market`, `competitor_price_war`, `cod_return_spike`, `ad_cpa_inflation`).
3. **Competitive-Pricing Stackelberg & Bertrand-Nash (`stackelberg.py`)**:
   - Two-player differentiated-Bertrand pricing game against an external market competitor: Stackelberg leader-follower equilibrium, simultaneous Bertrand-Nash benchmark (`first_mover_advantage`), naive no-reaction gap (`value_of_anticipation`), and own-price elasticity sensitivity.

## Architecture Rule
Pure domain leaf module (`numpy` + `scipy` + `core.contracts` only). Zero dependency on `core.orchestrator`, LLMs, or `apps`.
