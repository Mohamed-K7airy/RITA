"""Safe AI <-> Deterministic Engine & OR Bridge (Section 6.3 of Tech Doc).

Never allows the LLM to write solver code. Maps canonical Living Business Profile
facts into strictly validated `FinancialComputeRequest` and `BudgetAllocationRequest`
Pydantic payloads, or explicitly reports missing canonical fact keys.
"""

from __future__ import annotations

from core.contracts.common import BilingualText, FactUnit, ProvenanceType
from core.contracts.facts import FACT_KEY_REGISTRY, BusinessProfileSnapshot, CanonicalFactKey, Fact
from core.contracts.financial import (
    FinancialComputeRequest,
    FinancialComputeResult,
    FinancialScenarios,
)
from core.contracts.optimization import BudgetAllocationRequest, ChannelSpec
from core.engine import compute as compute_engine_financials

REQUIRED_BUDGET_OR_KEYS: tuple[CanonicalFactKey, ...] = (
    CanonicalFactKey.MONTHLY_AD_BUDGET,
    CanonicalFactKey.AVG_ORDER_VALUE,
    CanonicalFactKey.COGS_PER_ORDER,
)


def missing_facts_for_budget_or(profile: BusinessProfileSnapshot) -> list[str]:
    """Identify which canonical facts are missing before running BudgetAllocationModel."""
    missing: list[str] = []
    for key in REQUIRED_BUDGET_OR_KEYS:
        val = profile.get_numeric(key)
        if val is None or val <= 0:
            missing.append(key.value)
    return missing


def build_financial_request(profile: BusinessProfileSnapshot) -> FinancialComputeRequest | None:
    """Build a deterministic FinancialComputeRequest from the Living Business Profile."""
    aov = profile.get_numeric(CanonicalFactKey.AVG_ORDER_VALUE)
    cogs = profile.get_numeric(CanonicalFactKey.COGS_PER_ORDER)
    budget = profile.get_numeric(CanonicalFactKey.MONTHLY_AD_BUDGET)
    if aov is None or aov <= 0 or cogs is None or budget is None:
        return None

    shipping = profile.get_numeric(CanonicalFactKey.SHIPPING_COST_PER_ORDER, 0.0) or 0.0
    cod_fee = profile.get_numeric(CanonicalFactKey.COD_FEE_PER_ORDER, 0.0) or 0.0
    return_rate = profile.get_numeric(CanonicalFactKey.COD_RETURN_RATE, 0.0) or 0.0
    return_loss = profile.get_numeric(CanonicalFactKey.RETURN_SHIPPING_LOSS, shipping) or 0.0
    fixed_costs = profile.get_numeric(CanonicalFactKey.FIXED_MONTHLY_COSTS, 0.0) or 0.0
    monthly_orders = profile.get_numeric(CanonicalFactKey.MONTHLY_ORDERS)
    if monthly_orders is None:
        # Derive conservative baseline orders from blended CAC if available, else 25% of AOV
        cpa = profile.get_numeric(CanonicalFactKey.BLENDED_CAC) or max(aov * 0.25, 1.0)
        monthly_orders = budget / cpa

    repeat_rate = profile.get_numeric(CanonicalFactKey.REPEAT_PURCHASE_RATE, 0.0) or 0.0
    gross_margin = profile.get_numeric(CanonicalFactKey.GROSS_MARGIN_RATIO)
    blended_cac = profile.get_numeric(CanonicalFactKey.BLENDED_CAC)
    monthly_cap = profile.get_numeric(CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY)
    if monthly_cap is None:
        weekly_cap = profile.get_numeric(CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY)
        if weekly_cap is not None:
            monthly_cap = round(weekly_cap * 4.33, 2)
    working_capital = profile.get_numeric(CanonicalFactKey.AVAILABLE_WORKING_CAPITAL)
    target_profit = profile.get_numeric(CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT)

    return FinancialComputeRequest(
        business_id=profile.business_id,
        currency=profile.currency,
        avg_order_value=aov,
        cogs_per_order=cogs,
        shipping_cost_per_order=shipping,
        cod_fee_per_order=cod_fee,
        cod_return_rate=return_rate,
        return_shipping_loss=return_loss,
        monthly_orders=monthly_orders,
        monthly_ad_budget=budget,
        fixed_monthly_costs=fixed_costs,
        repeat_purchase_rate=repeat_rate,
        gross_margin_ratio=gross_margin,
        blended_cac=blended_cac,
        monthly_fulfilment_capacity=monthly_cap,
        available_working_capital=working_capital,
        target_monthly_net_profit=target_profit,
    )


def compute_baseline_financials(request: FinancialComputeRequest) -> FinancialComputeResult:
    """Deterministic unit-economics calculation (fallback until `core/engine` plugs in)."""
    delivered_ratio = 1.0 - request.cod_return_rate
    delivered_margin = (
        request.avg_order_value
        - request.cogs_per_order
        - request.shipping_cost_per_order
        - request.cod_fee_per_order
    )
    return_loss_per_order = request.cod_return_rate * (
        request.shipping_cost_per_order + request.return_shipping_loss
    )
    net_margin_per_order = (delivered_ratio * delivered_margin) - return_loss_per_order
    breakeven_cpa = max(0.0, net_margin_per_order)
    breakeven_roas = (
        round(request.avg_order_value / breakeven_cpa, 2) if breakeven_cpa > 1e-6 else 0.0
    )
    base_profit = (
        net_margin_per_order * request.monthly_orders
        - request.monthly_ad_budget
        - request.fixed_monthly_costs
    )

    # Sensitivity scenarios: pessimistic (-15% orders, +5pp returns),
    # optimistic (+15% orders, -5pp returns)
    pess_rr = min(0.95, request.cod_return_rate + 0.05)
    pess_margin = ((1.0 - pess_rr) * delivered_margin) - pess_rr * (
        request.shipping_cost_per_order + request.return_shipping_loss
    )
    pess_profit = (
        pess_margin * (request.monthly_orders * 0.85)
        - request.monthly_ad_budget
        - request.fixed_monthly_costs
    )

    opt_rr = max(0.0, request.cod_return_rate - 0.05)
    opt_margin = ((1.0 - opt_rr) * delivered_margin) - opt_rr * (
        request.shipping_cost_per_order + request.return_shipping_loss
    )
    opt_profit = (
        opt_margin * (request.monthly_orders * 1.15)
        - request.monthly_ad_budget
        - request.fixed_monthly_costs
    )

    return FinancialComputeResult(
        currency=request.currency,
        net_margin_per_order=round(net_margin_per_order, 2),
        cod_return_loss_per_order=round(return_loss_per_order, 2),
        breakeven_cpa=round(breakeven_cpa, 2),
        breakeven_roas=breakeven_roas,
        monthly_net_profit=round(base_profit, 2),
        scenarios=FinancialScenarios(
            pessimistic=round(pess_profit, 2),
            base=round(base_profit, 2),
            optimistic=round(opt_profit, 2),
        ),
    )


def apply_scenario_overrides(
    profile: BusinessProfileSnapshot,
    overrides: dict[str, float] | None,
) -> BusinessProfileSnapshot:
    """Return an ephemeral copy of `profile` with temporary what-if numeric overrides.

    Does NOT mutate or persist the Living Business Profile.
    """
    if not overrides:
        return profile
    temp_facts: list[Fact] = []
    for raw_key, raw_val in overrides.items():
        try:
            ck = CanonicalFactKey(raw_key)
            spec = FACT_KEY_REGISTRY[ck]
            unit = spec.unit
            val = float(raw_val)
            if unit == FactUnit.RATIO and 1.0 < val <= 100.0:
                val = round(val / 100.0, 6)
            if unit == FactUnit.RATIO and not (0.0 <= val <= 1.0):
                continue
        except (ValueError, KeyError):
            unit = FactUnit.CURRENCY
            val = float(raw_val)
        temp_facts.append(
            Fact(
                business_id=profile.business_id,
                key=raw_key,
                value=val,
                unit=unit,
                currency=profile.currency if unit == FactUnit.CURRENCY else None,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="Temporary what-if scenario override",
                confidence=1.0,
            )
        )
    return profile.upsert_facts(temp_facts) if temp_facts else profile


def build_budget_allocation_request(
    profile: BusinessProfileSnapshot,
    financial_result: FinancialComputeResult | None = None,
) -> tuple[BudgetAllocationRequest | None, list[str]]:
    """Map Living Business Profile into a validated BudgetAllocationRequest."""
    missing = missing_facts_for_budget_or(profile)
    if missing:
        return None, missing

    budget = profile.get_numeric(CanonicalFactKey.MONTHLY_AD_BUDGET)
    aov = profile.get_numeric(CanonicalFactKey.AVG_ORDER_VALUE)
    cogs = profile.get_numeric(CanonicalFactKey.COGS_PER_ORDER)
    assert budget is not None and aov is not None and cogs is not None

    shipping = profile.get_numeric(CanonicalFactKey.SHIPPING_COST_PER_ORDER, 0.0) or 0.0
    fixed_costs = profile.get_numeric(CanonicalFactKey.FIXED_MONTHLY_COSTS, 0.0) or 0.0
    working_capital = profile.get_numeric(CanonicalFactKey.AVAILABLE_WORKING_CAPITAL)
    target_profit = profile.get_numeric(CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT)

    monthly_cap = profile.get_numeric(CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY)
    if monthly_cap is None:
        weekly_cap = profile.get_numeric(CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY)
        if weekly_cap is not None:
            monthly_cap = round(weekly_cap * 4.33, 2)

    if financial_result is None:
        fin_req = build_financial_request(profile)
        assert fin_req is not None
        financial_result = compute_engine_financials(fin_req)

    net_margin = financial_result.net_margin_per_order
    wc_per_order = cogs + shipping
    blended_cpa = profile.get_numeric(CanonicalFactKey.BLENDED_CAC) or max(aov * 0.24, 2.0)

    # Build a 3-channel diminishing-returns portfolio calibrated to the business's blended CPA
    channels = [
        ChannelSpec.from_diminishing_cpa(
            channel_id="meta_prospecting",
            label=BilingualText(en="Meta Prospecting Ads", ar="إعلانات الاستحواذ (ميتا)"),
            current_spend=round(budget * 0.60, 2),
            min_spend=round(budget * 0.15, 2),
            max_spend=round(budget * 0.85, 2),
            net_margin_per_order=net_margin,
            base_cpa=blended_cpa * 1.05,
            working_capital_per_order=wc_per_order,
        ),
        ChannelSpec.from_diminishing_cpa(
            channel_id="meta_retargeting",
            label=BilingualText(en="Meta Retargeting", ar="إعلانات إعادة الاستهداف"),
            current_spend=round(budget * 0.25, 2),
            min_spend=0.0,
            max_spend=round(budget * 0.50, 2),
            net_margin_per_order=net_margin,
            base_cpa=blended_cpa * 0.68,
            working_capital_per_order=wc_per_order,
        ),
        ChannelSpec.from_diminishing_cpa(
            channel_id="whatsapp_reactivation",
            label=BilingualText(en="WhatsApp Repeat Reactivation", ar="تنشيط العملاء عبر واتساب"),
            current_spend=round(budget * 0.15, 2),
            min_spend=0.0,
            max_spend=round(budget * 0.30, 2),
            net_margin_per_order=net_margin,
            base_cpa=blended_cpa * 0.52,
            working_capital_per_order=wc_per_order,
        ),
    ]

    return (
        BudgetAllocationRequest(
            business_id=profile.business_id,
            currency=profile.currency,
            total_budget_max=budget,
            fixed_monthly_costs=fixed_costs,
            working_capital_limit=working_capital,
            monthly_fulfilment_capacity_orders=monthly_cap,
            target_min_net_profit=target_profit,
            channels=channels,
        ),
        [],
    )
