# core/game_theory

Deterministic Game-Theory engine powering Rita's **Competitor Strategist Agent** (`competitor_strategist`) and the `simulate_competitor_response` tool.

## Models Implemented
- **Stackelberg Price Leadership (`stackelberg.py`)**:
  - Two-player differentiated-Bertrand linear demand system calibrated around the business's and competitor's observed prices and volumes.
  - **Stackelberg equilibrium** (backward induction / subgame-perfect): the business (leader) moves first and maximises profit anticipating the competitor's (follower's) exact best-response price under price bounds and optional fulfilment capacity.
  - **Simultaneous Bertrand-Nash equilibrium**: fixed point of best-response functions for benchmarking the **first-mover advantage**.
  - **Naive plan** (optimising as if the competitor keeps today's price, then evaluating what happens when the competitor reacts anyway) to quantify the **value of anticipation**.
  - Built-in **own-price elasticity sensitivity** checks (`0.75x`, `1.25x`) and explicit assumption reporting.

## Architecture Rule
Pure domain leaf module (`scipy` + `core.contracts` only). Zero dependency on `core.orchestrator`, LLMs, or `apps`.
