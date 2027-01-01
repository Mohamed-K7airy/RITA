"""Single-Leader, Multi-Follower Stackelberg + Backward Induction Coordinator.

Implements genuine multi-agent Game Theory across Rita's agent team using ONLY classic
game-theoretic solution concepts:

1. **Stackelberg Game (1 Leader + 4 Followers):**
   - **Leader:** `supervisor` (Rita) commits to one strategic business posture:
       `aggressive_growth`, `balanced_scale`, `cash_protection`, `price_defense`.
   - **Followers (4 Specialist Agents):**
       * `or_strategist`:         (`aggressive_spend`, `disciplined_spend`)
       * `data_analyst`:          (`strict_cash_guard`, `flexible_margin`)
       * `competitor_strategist`: (`hold_premium_price`, `match_rival_price`)
       * `research_playbook`:     (`fix_cod_bottleneck`, `scale_acquisition_playbooks`)

2. **Backward Induction + Normal-Form Nash Equilibrium:**
   - **Stage 2 (Followers' Subgame):** Given each Leader policy `s_L`, the 4 followers play
     a 4-player **Normal-Form Game** (`2^4 = 16` profiles). We compute all **Pure Strategy
     Nash Equilibria**; if none exists, we compute a **Mixed Strategy Nash Equilibrium**.
     If multiple Pure NE exist, tie-breaking follows `request.tie_breaking` (`pessimistic`
     conservative Stackelberg or `optimistic` strong Stackelberg).
   - **Stage 1 (Leader Commitment):** The Supervisor compares its utility `U_L(s_L, a*(s_L))`
     across every evaluated branch and commits to the Subgame-Perfect Stackelberg optimum.

3. **Minimax Security Audit (for the `critic` Agent):**
   - Evaluates all 4 Leader policies (under their Backward-Induction follower equilibria)
     against 4 adversarial market states (`normal_market`, `competitor_price_war`,
     `cod_return_spike`, `ad_cpa_inflation`) using the exact **Linear-Programming Minimax**
     solver (`solve_minimax_lp`) to report the worst-case profit floor and security value.
"""

from __future__ import annotations

import itertools
from dataclasses import dataclass

import numpy as np

from core.contracts.game_theory import (
    BackwardInductionBranch,
    FollowerActionOutcome,
    LeaderPolicy,
    MinimaxAuditSummary,
    MultiFollowerStackelbergRequest,
    MultiFollowerStackelbergResult,
)
from core.game_theory.normal_form import NormalFormGame, solve_minimax_lp

FOLLOWER_ROLES: tuple[str, ...] = (
    "or_strategist",
    "data_analyst",
    "competitor_strategist",
    "research_playbook",
)

FOLLOWER_ACTIONS: tuple[tuple[str, ...], ...] = (
    ("aggressive_spend", "disciplined_spend"),
    ("strict_cash_guard", "flexible_margin"),
    ("hold_premium_price", "match_rival_price"),
    ("fix_cod_bottleneck", "scale_acquisition_playbooks"),
)

LEADER_POLICIES: tuple[LeaderPolicy, ...] = (
    LeaderPolicy.AGGRESSIVE_GROWTH,
    LeaderPolicy.BALANCED_SCALE,
    LeaderPolicy.CASH_PROTECTION,
    LeaderPolicy.PRICE_DEFENSE,
)

MARKET_SHOCK_STATES: tuple[str, ...] = (
    "normal_market",
    "competitor_price_war",
    "cod_return_spike",
    "ad_cpa_inflation",
)


@dataclass(frozen=True)
class _ProfileEconomics:
    """Economic outcomes & per-agent utilities at one (leader_policy, follower_actions) tuple."""

    projected_profit: float
    projected_cash_buffer: float
    follower_payoffs: tuple[float, float, float, float]
    leader_payoff: float


def _evaluate_profile(
    req: MultiFollowerStackelbergRequest,
    policy: LeaderPolicy,
    a_or: str,
    a_data: str,
    a_comp: str,
    a_pb: str,
) -> _ProfileEconomics:
    """Deterministically evaluate economics and utility for each agent at one action profile."""
    aov = req.avg_order_value
    cost = req.unit_cost
    orders = req.monthly_orders
    budget = req.monthly_ad_budget
    cod_rate = req.cod_return_rate
    ret_loss = req.return_shipping_loss
    fixed = req.fixed_monthly_costs

    # Effective price & demand multiplier from competitor_strategist action
    price_gap_ratio = (
        max(0.0, (aov - req.competitor_price) / aov)
        if req.competitor_price is not None and req.competitor_price < aov
        else 0.0
    )
    if a_comp == "match_rival_price":
        price_cut = min(0.14, max(0.05, price_gap_ratio * 0.75))
        eff_price = aov * (1.0 - price_cut)
        price_vol_mult = 1.0 + price_cut * 1.35
    else:
        eff_price = aov
        # Holding premium loses volume if rival significantly undercuts us
        price_vol_mult = max(0.82, 1.0 - price_gap_ratio * 0.85)

    # Effective COD return rate from research_playbook action
    if a_pb == "fix_cod_bottleneck":
        eff_cod = max(0.0, cod_rate * 0.65)
        pb_vol_mult = 1.01
    else:
        eff_cod = cod_rate
        pb_vol_mult = 1.07

    # Effective ad spend & order uplift from or_strategist + leader policy
    policy_spend_cap = {
        LeaderPolicy.AGGRESSIVE_GROWTH: 1.25,
        LeaderPolicy.BALANCED_SCALE: 1.05,
        LeaderPolicy.CASH_PROTECTION: 0.80,
        LeaderPolicy.PRICE_DEFENSE: 0.95,
    }[policy]

    if a_or == "aggressive_spend":
        spend_mult = policy_spend_cap
        ad_vol_mult = 1.0 + 0.18 * (spend_mult / 1.15)
    else:
        spend_mult = min(1.0, policy_spend_cap)
        ad_vol_mult = 1.0 + 0.08 * spend_mult

    # Extra OR uplift credit if an OR solve already quantified optimal reallocation gains
    or_uplift_bonus = 0.0
    if req.or_optimal_profit is not None and req.or_baseline_profit is not None:
        raw_bonus = max(0.0, req.or_optimal_profit - req.or_baseline_profit)
        or_uplift_bonus = raw_bonus * (1.0 if a_or == "disciplined_spend" else 0.75)

    eff_budget = budget * spend_mult
    raw_orders = orders * price_vol_mult * pb_vol_mult * ad_vol_mult

    # Capacity constraint
    cap = req.monthly_fulfilment_capacity
    cap_binding = "monthly_fulfilment_capacity_orders" in req.or_binding_constraints
    overflow_orders = 0.0
    if cap is not None and raw_orders > cap:
        overflow_orders = raw_orders - cap
        eff_orders = cap
    else:
        eff_orders = raw_orders

    # Unit economics & monthly profit
    delivered_ratio = max(0.05, 1.0 - eff_cod)
    gross_margin_per_order = eff_price - cost
    cod_loss_per_order = eff_cod * (ret_loss + 0.15 * cost)
    net_contrib = delivered_ratio * gross_margin_per_order - cod_loss_per_order
    # Data analyst's strict_cash_guard enforces stricter payment/return discipline (+margin floor)
    if a_data == "strict_cash_guard":
        eff_budget *= 0.92
        cod_loss_per_order *= 0.90
        net_contrib = delivered_ratio * gross_margin_per_order - cod_loss_per_order

    projected_profit = eff_orders * net_contrib - eff_budget - fixed + or_uplift_bonus

    # Working capital & cash-flow buffer
    working_cap_need = eff_orders * cost + eff_budget
    if req.available_working_capital is not None:
        cash_buffer = req.available_working_capital - working_cap_need
    else:
        # Proxy cash buffer relative to baseline working-capital outlay
        baseline_need = orders * cost + budget
        cash_buffer = baseline_need * 1.15 - working_cap_need

    wc_shortfall = max(0.0, -cash_buffer)
    wc_binding = "working_capital_limit" in req.or_binding_constraints or wc_shortfall > 0.0

    # Baseline scale for normalizing alignment terms in currency units
    scale = max(1000.0, abs(orders * max(1.0, aov - cost)) * 0.12)

    # --- Follower 1: `or_strategist` (profit & efficient ad scaling) ---
    u_or = projected_profit
    if a_or == "aggressive_spend" and (overflow_orders > 0 or cap_binding or wc_binding):
        # Wasting ad spend into a binding fulfilment or working-capital wall hurts OR utility
        u_or -= 0.45 * wc_shortfall + overflow_orders * max(10.0, abs(net_contrib)) * 0.8
        if cap_binding:
            u_or -= 0.65 * scale
    if (policy == LeaderPolicy.AGGRESSIVE_GROWTH and a_or == "aggressive_spend") or (
        policy == LeaderPolicy.CASH_PROTECTION and a_or == "disciplined_spend"
    ):
        u_or += 0.35 * scale
    # Coordination with research_playbook: scaling ads works better with acquisition playbooks
    if a_or == "aggressive_spend" and a_pb == "scale_acquisition_playbooks" and cod_rate < 0.18:
        u_or += 0.20 * scale
    if a_or == "disciplined_spend" and a_data == "strict_cash_guard":
        u_or += 0.12 * scale

    # --- Follower 2: `data_analyst` (cash-flow safety, margin floor & COD risk control) ---
    margin_ratio = net_contrib / max(1.0, eff_price)
    u_data = 0.65 * projected_profit + 0.50 * cash_buffer - 1.40 * wc_shortfall
    if a_data == "strict_cash_guard":
        if wc_binding or cod_rate >= 0.18 or margin_ratio < 0.22:
            u_data += 0.55 * scale
        else:
            u_data -= 0.15 * scale  # Slight opportunity cost when cash is abundant
    else:
        if not wc_binding and cod_rate < 0.15 and margin_ratio >= 0.25:
            u_data += 0.30 * scale
        if a_or == "aggressive_spend" and wc_shortfall > 0:
            u_data -= 0.60 * wc_shortfall
    if policy == LeaderPolicy.CASH_PROTECTION and a_data == "strict_cash_guard":
        u_data += 0.30 * scale
    elif policy == LeaderPolicy.AGGRESSIVE_GROWTH and a_data == "flexible_margin":
        u_data += 0.20 * scale

    # --- Follower 3: `competitor_strategist` (competitive profit & share retention) ---
    u_comp = 0.75 * projected_profit + (eff_orders * eff_price) * 0.08
    if a_comp == "match_rival_price":
        if price_gap_ratio >= 0.08:
            u_comp += (0.50 + 2.0 * price_gap_ratio) * scale
        else:
            # Cutting price unnecessarily triggers margin erosion with little share gain
            u_comp -= 0.45 * scale
        if a_data == "strict_cash_guard":
            # Tension: price cut narrows margin while cash guard demands margin safety
            u_comp -= 0.15 * scale
    else:
        if price_gap_ratio < 0.08:
            u_comp += 0.35 * scale
        else:
            u_comp -= (0.35 + 1.5 * price_gap_ratio) * scale
    if policy == LeaderPolicy.PRICE_DEFENSE and a_comp == "match_rival_price":
        u_comp += 0.45 * scale
    elif policy == LeaderPolicy.CASH_PROTECTION and a_comp == "hold_premium_price":
        u_comp += 0.25 * scale

    # --- Follower 4: `research_playbook` (bottleneck elimination vs acquisition playbooks) ---
    u_pb = 0.60 * projected_profit
    if a_pb == "fix_cod_bottleneck":
        if cod_rate >= 0.15 or overflow_orders > 0 or cap_binding:
            u_pb += (0.45 + 2.2 * cod_rate) * scale
        else:
            u_pb -= 0.15 * scale
        if a_data == "strict_cash_guard":
            u_pb += 0.18 * scale
    else:
        if cod_rate < 0.15 and not cap_binding:
            u_pb += 0.45 * scale
        else:
            u_pb -= (0.35 + 1.5 * cod_rate) * scale
        if a_or == "aggressive_spend":
            u_pb += 0.20 * scale
    if (policy == LeaderPolicy.AGGRESSIVE_GROWTH and a_pb == "scale_acquisition_playbooks") or (
        policy == LeaderPolicy.CASH_PROTECTION and a_pb == "fix_cod_bottleneck"
    ):
        u_pb += 0.25 * scale

    # --- Leader: `supervisor` (total risk-adjusted business value) ---
    # Penalises infeasible cash shortfalls, wasted ad spend above capacity, and unaddressed
    # severe COD / price-war risks so the Leader picks the truly optimal strategic posture.
    u_leader = (
        projected_profit
        + 0.20 * min(cash_buffer, scale * 2.0)
        - 1.25 * wc_shortfall
        - overflow_orders * max(10.0, abs(net_contrib)) * 0.50
    )
    if price_gap_ratio >= 0.10 and a_comp == "hold_premium_price":
        u_leader -= price_gap_ratio * scale * 0.80
    if cod_rate >= 0.20 and a_pb != "fix_cod_bottleneck":
        u_leader -= cod_rate * scale * 0.70

    return _ProfileEconomics(
        projected_profit=projected_profit,
        projected_cash_buffer=cash_buffer,
        follower_payoffs=(u_or, u_data, u_comp, u_pb),
        leader_payoff=u_leader,
    )


def _baseline_profit(req: MultiFollowerStackelbergRequest) -> float:
    if req.or_baseline_profit is not None:
        return req.or_baseline_profit
    delivered = max(0.05, 1.0 - req.cod_return_rate)
    margin = req.avg_order_value - req.unit_cost
    cod_loss = req.cod_return_rate * (req.return_shipping_loss + 0.15 * req.unit_cost)
    return (
        req.monthly_orders * (delivered * margin - cod_loss)
        - req.monthly_ad_budget
        - req.fixed_monthly_costs
    )


def _shocked_profit(
    req: MultiFollowerStackelbergRequest,
    branch: BackwardInductionBranch,
    shock: str,
) -> float:
    """Evaluate a coordinated team policy under one adversarial market shock for Minimax."""
    actions = {f.agent_role: f.chosen_action for f in branch.followers}
    base_profit = branch.projected_monthly_profit
    rev_scale = req.avg_order_value * req.monthly_orders

    if shock == "normal_market":
        return base_profit
    if shock == "competitor_price_war":
        # Defending price cushions the shock; aggressive spend without price defense hurts most
        hit = 0.06 if actions["competitor_strategist"] == "match_rival_price" else 0.14
        if branch.leader_policy == LeaderPolicy.PRICE_DEFENSE.value:
            hit *= 0.70
        elif branch.leader_policy == LeaderPolicy.AGGRESSIVE_GROWTH.value:
            hit *= 1.15
        return base_profit - rev_scale * hit
    if shock == "cod_return_spike":
        # Fixing COD + strict cash guard cuts shock damage sharply
        hit = 0.05 if actions["research_playbook"] == "fix_cod_bottleneck" else 0.13
        if actions["data_analyst"] == "strict_cash_guard":
            hit *= 0.75
        return base_profit - rev_scale * hit
    if shock == "ad_cpa_inflation":
        # Disciplined spend & cash protection limit exposure to ad cost spikes
        ad_exposure = req.monthly_ad_budget * (
            0.45 if actions["or_strategist"] == "aggressive_spend" else 0.22
        )
        if branch.leader_policy == LeaderPolicy.CASH_PROTECTION.value:
            ad_exposure *= 0.75
        return base_profit - ad_exposure
    return base_profit


def solve_multi_follower_stackelberg(
    request: MultiFollowerStackelbergRequest,
) -> MultiFollowerStackelbergResult:
    """Solve the 1-Leader, 4-Follower Stackelberg game by Backward Induction + LP Minimax."""
    shape = tuple(len(a) for a in FOLLOWER_ACTIONS)
    branches: list[BackwardInductionBranch] = []
    assumptions: list[str] = []
    if request.competitor_price is None:
        assumptions.append(
            "No competitor price provided; zero price-undercut gap assumed for "
            "competitor_strategist."
        )
    if request.available_working_capital is None:
        assumptions.append(
            "Working capital not specified; proxy cash buffer (1.15x baseline outlay) used."
        )

    # --- Backward Induction: Stage 2 (Follower Normal-Form Subgame for each Leader policy) ---
    for policy in LEADER_POLICIES:
        follower_tensors = [np.zeros(shape, dtype=float) for _ in FOLLOWER_ROLES]
        leader_tensor = np.zeros(shape, dtype=float)
        profit_tensor = np.zeros(shape, dtype=float)
        cash_tensor = np.zeros(shape, dtype=float)

        for idx_tuple in itertools.product(*(range(n) for n in shape)):
            a_names = tuple(FOLLOWER_ACTIONS[p][idx_tuple[p]] for p in range(len(FOLLOWER_ROLES)))
            ev = _evaluate_profile(request, policy, *a_names)
            for p_idx in range(len(FOLLOWER_ROLES)):
                follower_tensors[p_idx][idx_tuple] = ev.follower_payoffs[p_idx]
            leader_tensor[idx_tuple] = ev.leader_payoff
            profit_tensor[idx_tuple] = ev.projected_profit
            cash_tensor[idx_tuple] = ev.projected_cash_buffer

        subgame = NormalFormGame(
            players=FOLLOWER_ROLES,
            actions=FOLLOWER_ACTIONS,
            payoffs=follower_tensors,
        )
        pure_eqs = subgame.find_pure_nash_equilibria()

        if pure_eqs:
            # Tie-break multiple Pure NE per Stackelberg convention
            if request.tie_breaking == "optimistic":
                chosen_eq = max(pure_eqs, key=lambda eq: float(leader_tensor[eq.action_indices]))
            else:
                chosen_eq = min(pure_eqs, key=lambda eq: float(leader_tensor[eq.action_indices]))

            idx = chosen_eq.action_indices
            follower_outcomes = [
                FollowerActionOutcome(
                    agent_role=FOLLOWER_ROLES[p_idx],
                    chosen_action=chosen_eq.actions[p_idx],
                    action_probabilities={
                        act: (1.0 if act == chosen_eq.actions[p_idx] else 0.0)
                        for act in FOLLOWER_ACTIONS[p_idx]
                    },
                    payoff=round(chosen_eq.payoffs[p_idx], 4),
                )
                for p_idx in range(len(FOLLOWER_ROLES))
            ]
            branches.append(
                BackwardInductionBranch(
                    leader_policy=policy.value,
                    equilibrium_type="pure_nash",
                    num_pure_nash_equilibria=len(pure_eqs),
                    nash_max_regret_epsilon=0.0,
                    leader_payoff=round(float(leader_tensor[idx]), 4),
                    followers=follower_outcomes,
                    projected_monthly_profit=round(float(profit_tensor[idx]), 4),
                    projected_cash_buffer=round(float(cash_tensor[idx]), 4),
                )
            )
        else:
            mixed_eq = subgame.find_mixed_nash_equilibrium()
            mix_vecs = [
                np.array(
                    [mixed_eq.probabilities[p_idx][act] for act in FOLLOWER_ACTIONS[p_idx]],
                    dtype=float,
                )
                for p_idx in range(len(FOLLOWER_ROLES))
            ]
            joint = mix_vecs[0]
            for vec in mix_vecs[1:]:
                joint = np.multiply.outer(joint, vec)

            exp_leader = float(np.sum(leader_tensor * joint))
            exp_profit = float(np.sum(profit_tensor * joint))
            exp_cash = float(np.sum(cash_tensor * joint))

            follower_outcomes = [
                FollowerActionOutcome(
                    agent_role=FOLLOWER_ROLES[p_idx],
                    chosen_action=max(
                        mixed_eq.probabilities[p_idx].items(), key=lambda kv: kv[1]
                    )[0],
                    action_probabilities=mixed_eq.probabilities[p_idx],
                    payoff=round(mixed_eq.expected_payoffs[p_idx], 4),
                )
                for p_idx in range(len(FOLLOWER_ROLES))
            ]
            branches.append(
                BackwardInductionBranch(
                    leader_policy=policy.value,
                    equilibrium_type="mixed_nash",
                    num_pure_nash_equilibria=0,
                    nash_max_regret_epsilon=mixed_eq.max_regret_epsilon,
                    leader_payoff=round(exp_leader, 4),
                    followers=follower_outcomes,
                    projected_monthly_profit=round(exp_profit, 4),
                    projected_cash_buffer=round(exp_cash, 4),
                )
            )

    # --- Backward Induction: Stage 1 (Leader chooses best policy anticipating followers) ---
    optimal_branch = max(branches, key=lambda b: b.leader_payoff)

    # --- Critic Agent Minimax Safety Audit via Exact LP (`solve_minimax_lp`) ---
    policy_names = [b.leader_policy for b in branches]
    payoff_mat = np.array(
        [
            [_shocked_profit(request, branch, shock) for shock in MARKET_SHOCK_STATES]
            for branch in branches
        ],
        dtype=float,
    )
    minimax = solve_minimax_lp(
        strategies=policy_names,
        market_states=MARKET_SHOCK_STATES,
        payoff_matrix=payoff_mat,
    )
    opt_idx = policy_names.index(optimal_branch.leader_policy)
    opt_row = payoff_mat[opt_idx]
    worst_state_idx = int(np.argmin(opt_row))
    selected_worst_profit = round(float(opt_row[worst_state_idx]), 4)
    selected_worst_state = MARKET_SHOCK_STATES[worst_state_idx]

    base_profit = round(_baseline_profit(request), 4)
    uplift = round(optimal_branch.projected_monthly_profit - base_profit, 4)
    uplift_pct = (
        round((uplift / abs(base_profit)) * 100.0, 4) if abs(base_profit) > 1e-9 else 0.0
    )

    return MultiFollowerStackelbergResult(
        business_id=request.business_id,
        currency=request.currency,
        leader_role="supervisor",
        follower_roles=list(FOLLOWER_ROLES),
        critic_role="critic",
        optimal_leader_policy=optimal_branch.leader_policy,
        optimal_leader_payoff=optimal_branch.leader_payoff,
        equilibrium_type=optimal_branch.equilibrium_type,
        follower_responses=optimal_branch.followers,
        backward_induction_tree=branches,
        baseline_monthly_profit=base_profit,
        coordinated_monthly_profit=optimal_branch.projected_monthly_profit,
        coordination_profit_uplift=uplift,
        coordination_profit_uplift_pct=uplift_pct,
        minimax_audit=MinimaxAuditSummary(
            selected_policy_worst_case_profit=selected_worst_profit,
            selected_policy_worst_state=selected_worst_state,
            pure_minimax_policy=minimax.pure_strategy,
            pure_minimax_security_value=minimax.pure_security_value,
            mixed_minimax_security_value=minimax.mixed_security_value,
            mixed_minimax_policy_weights=minimax.mixed_strategy,
            adversary_worst_state_weights=minimax.adversary_mixed_strategy,
            worst_case_by_policy=minimax.worst_state_payoffs_by_strategy,
            safety_passed=(selected_worst_profit >= 0.0),
        ),
        assumptions=assumptions,
    )


class MultiFollowerStackelbergCoordinator:
    """Thin injectable wrapper around `solve_multi_follower_stackelberg`."""

    name = "multi_follower_stackelberg"

    def solve(self, request: MultiFollowerStackelbergRequest) -> MultiFollowerStackelbergResult:
        return solve_multi_follower_stackelberg(request)
