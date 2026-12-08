"""Deterministic Financial Engine contracts (`core/engine` interface)."""

from __future__ import annotations

from pydantic import BaseModel, Field

from core.contracts.common import Currency, ProvenanceType


class FinancialScenarios(BaseModel):
    """Three-scenario monthly net profit projection."""

    pessimistic: float
    base: float
    optimistic: float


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


class FinancialComputeResult(BaseModel):
    """Verified deterministic output from core/engine."""

    currency: Currency
    net_margin_per_order: float
    cod_return_loss_per_order: float
    breakeven_cpa: float
    breakeven_roas: float
    monthly_net_profit: float
    scenarios: FinancialScenarios
    provenance_type: ProvenanceType = ProvenanceType.COMPUTED

    def verified_number_pool(self) -> dict[str, float]:
        """Return computed numbers for core/trust numeric verification."""
        return {
            "engine:net_margin_per_order": self.net_margin_per_order,
            "engine:cod_return_loss_per_order": self.cod_return_loss_per_order,
            "engine:breakeven_cpa": self.breakeven_cpa,
            "engine:breakeven_roas": self.breakeven_roas,
            "engine:monthly_net_profit": self.monthly_net_profit,
            "engine:scenario_pessimistic": self.scenarios.pessimistic,
            "engine:scenario_base": self.scenarios.base,
            "engine:scenario_optimistic": self.scenarios.optimistic,
        }
