"""Deterministic Financial Engine contracts (`core/engine` interface).

Owner of `core/engine`: عمر حسين.
Contract change 2026-12-16 (engine owner, needs review by يوسف + خيري):
  - request gains the inputs the engine was missing (repeat purchase rate,
    gross margin ratio, blended CAC, fulfilment capacity, working capital,
    target monthly net profit) as optional fields with defaults, so every
    existing caller keeps working unchanged.
  - result gains revenue, break-even revenue/orders, LTV, CAC payback, cash
    runway, the two-axis sensitivity grid, `flags` and `sources`.
Money stays `float` at this boundary: `core/engine` computes in `Decimal` and
applies one rounding rule (`core/engine/money.py`) before returning.
"""

from __future__ import annotations

from pydantic import BaseModel, Field

from core.contracts.common import Currency, ProvenanceType


class FinancialScenarios(BaseModel):
    """Three-scenario monthly net profit projection."""

    pessimistic: float
    base: float
    optimistic: float


class FinancialSensitivityCell(BaseModel):
    """One cell of the two-axis sensitivity grid."""

    avg_order_value_factor: float
    monthly_orders_factor: float
    monthly_net_profit: float


class FinancialSensitivity(BaseModel):
    """Monthly net profit over an AOV axis and a monthly-orders axis."""

    avg_order_value_factors: list[float]
    monthly_orders_factors: list[float]
    cells: list[FinancialSensitivityCell]


class FinancialComputeRequest(BaseModel):
    """Deterministic unit-economics input payload."""

    business_id: str = Field(min_length=1)
    currency: Currency = Currency.USD
    avg_order_value: float = Field(gt=0.0)
    cogs_per_order: float = Field(ge=0.0)
    shipping_cost_per_order: float = Field(default=0.0, ge=0.0)
    cod_fee_per_order: float = Field(default=0.0, ge=0.0)
    cod_return_rate: float = Field(default=0.0, ge=0.0, le=1.0)
    return_shipping_loss: float = Field(default=0.0, ge=0.0)
    monthly_orders: float = Field(ge=0.0)
    monthly_ad_budget: float = Field(ge=0.0)
    fixed_monthly_costs: float = Field(default=0.0, ge=0.0)

    # Inputs the engine needs for LTV, CAC payback, runway and capacity.
    repeat_purchase_rate: float = Field(default=0.0, ge=0.0, le=1.0)
    gross_margin_ratio: float | None = Field(default=None, ge=0.0, le=1.0)
    blended_cac: float | None = Field(default=None, ge=0.0)
    monthly_fulfilment_capacity: float | None = Field(default=None, ge=0.0)
    available_working_capital: float | None = Field(default=None, ge=0.0)
    target_monthly_net_profit: float | None = None


class FinancialComputeResult(BaseModel):
    """Verified deterministic output from core/engine."""

    currency: Currency
    net_margin_per_order: float
    cod_return_loss_per_order: float
    breakeven_cpa: float
    breakeven_roas: float
    monthly_net_profit: float
    scenarios: FinancialScenarios

    # Revenue and volume, after returns and after the capacity cap.
    monthly_revenue: float = 0.0
    delivered_orders: float = 0.0
    contribution_margin_per_order: float = 0.0
    monthly_contribution_margin: float = 0.0

    # Break-even and targets. `None` means the number does not exist for this
    # input (negative unit margin, or a cash-positive business has no runway).
    breakeven_orders: float | None = None
    breakeven_revenue: float | None = None
    orders_to_target: float | None = None

    # Customer economics.
    ltv: float | None = None
    ltv_to_cac: float | None = None
    cac_payback_orders: float | None = None

    # Cash and capacity.
    runway_months: float | None = None
    capacity_utilisation: float | None = None

    sensitivity: FinancialSensitivity | None = None
    flags: list[str] = Field(default_factory=list)
    sources: dict[str, str] = Field(default_factory=dict)
    engine_version: str = ""

    provenance_type: ProvenanceType = ProvenanceType.COMPUTED

    def verified_number_pool(self) -> dict[str, float]:
        """Return computed numbers for core/trust numeric verification."""
        pool: dict[str, float] = {
            "engine:net_margin_per_order": self.net_margin_per_order,
            "engine:cod_return_loss_per_order": self.cod_return_loss_per_order,
            "engine:breakeven_cpa": self.breakeven_cpa,
            "engine:breakeven_roas": self.breakeven_roas,
            "engine:monthly_net_profit": self.monthly_net_profit,
            "engine:scenario_pessimistic": self.scenarios.pessimistic,
            "engine:scenario_base": self.scenarios.base,
            "engine:scenario_optimistic": self.scenarios.optimistic,
            "engine:monthly_revenue": self.monthly_revenue,
            "engine:delivered_orders": self.delivered_orders,
            "engine:contribution_margin_per_order": self.contribution_margin_per_order,
            "engine:monthly_contribution_margin": self.monthly_contribution_margin,
        }
        optional = {
            "engine:breakeven_orders": self.breakeven_orders,
            "engine:breakeven_revenue": self.breakeven_revenue,
            "engine:orders_to_target": self.orders_to_target,
            "engine:ltv": self.ltv,
            "engine:ltv_to_cac": self.ltv_to_cac,
            "engine:cac_payback_orders": self.cac_payback_orders,
            "engine:runway_months": self.runway_months,
            "engine:capacity_utilisation": self.capacity_utilisation,
        }
        for key, value in optional.items():
            if value is not None:
                pool[key] = value
        if self.sensitivity is not None:
            for i, cell in enumerate(self.sensitivity.cells):
                pool[f"engine:sensitivity[{i}]"] = cell.monthly_net_profit
        return pool
