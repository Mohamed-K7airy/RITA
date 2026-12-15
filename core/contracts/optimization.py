"""Operations Research (OR) input/output contracts (`core/contracts/optimization.py`).

Owner of implementation (`core/optimization`): سمعان.
All 4 models use strict Pydantic v2 request schemas and `< 2000ms` solve SLA.
"""

from __future__ import annotations

from collections.abc import Mapping
from enum import StrEnum
from typing import cast, get_args, get_origin

from pydantic import BaseModel, ConfigDict, Field, model_validator

from core.contracts.common import BilingualText, Currency, ProvenanceType

_STRICT_INPUT = ConfigDict(extra="forbid", strict=True)


class OptimizationModelName(StrEnum):
    """Approved MVP Operations Research models."""

    BUDGET_ALLOCATION = "budget_allocation"
    PRICING_PRODUCT_MIX = "pricing_product_mix"
    INVENTORY_CASHFLOW = "inventory_cashflow"
    SALES_CAPACITY = "sales_capacity"


class OptimizationStatus(StrEnum):
    """Solver execution outcome."""

    OPTIMAL = "OPTIMAL"
    FEASIBLE = "FEASIBLE"
    INFEASIBLE_RELAXED = "INFEASIBLE_RELAXED"
    INFEASIBLE = "INFEASIBLE"
    ERROR = "ERROR"


# ---------------------------------------------------------------------------
# Model #1: Marketing Budget & Channel Allocation (Piecewise-Linear Concave LP)
# ---------------------------------------------------------------------------


class ResponseSegment(BaseModel):
    """Single linear spend bracket of a concave diminishing-returns curve f_c(x_c)."""

    model_config = _STRICT_INPUT

    max_spend: float = Field(gt=0.0, description="Width (maximum spend) of this bracket.")
    marginal_orders_per_currency: float = Field(
        ge=0.0,
        description="Expected orders generated per 1 currency unit spent in this bracket.",
    )


class ChannelSpec(BaseModel):
    """Marketing channel parameters for BudgetAllocationModel."""

    model_config = _STRICT_INPUT

    channel_id: str = Field(min_length=1)
    label: BilingualText | None = None
    current_spend: float = Field(default=0.0, ge=0.0)
    min_spend: float = Field(default=0.0, ge=0.0)
    max_spend: float = Field(gt=0.0)
    net_margin_per_order: float = Field(
        description=(
            "Net contribution margin per gross order AFTER COGS, shipping, COD fees, "
            "and expected channel-specific return losses (before ad spend)."
        )
    )
    working_capital_per_order: float = Field(
        default=0.0,
        ge=0.0,
        description="Cash tied up per order (inventory + upfront courier cost) before settlement.",
    )
    response_segments: list[ResponseSegment] = Field(min_length=1)

    @model_validator(mode="after")
    def _validate_channel_curve(self) -> ChannelSpec:
        if self.min_spend > self.max_spend:
            raise ValueError(
                f"Channel '{self.channel_id}': min_spend ({self.min_spend}) "
                f"exceeds max_spend ({self.max_spend})."
            )
        prev_rate = float("inf")
        total_seg_capacity = 0.0
        for idx, seg in enumerate(self.response_segments):
            if seg.marginal_orders_per_currency > prev_rate + 1e-12:
                raise ValueError(
                    f"Channel '{self.channel_id}' segment {idx} violates diminishing returns "
                    f"concavity ({seg.marginal_orders_per_currency} > {prev_rate})."
                )
            prev_rate = seg.marginal_orders_per_currency
            total_seg_capacity += seg.max_spend
        if total_seg_capacity + 1e-9 < self.max_spend:
            raise ValueError(
                f"Channel '{self.channel_id}': sum of response_segments max_spend "
                f"({total_seg_capacity}) is less than channel max_spend ({self.max_spend})."
            )
        return self

    def expected_orders_at_spend(self, spend: float) -> float:
        """Evaluate concave piecewise-linear order response f_c(spend) exactly."""
        remaining = max(0.0, min(spend, self.max_spend))
        orders = 0.0
        for seg in self.response_segments:
            used = min(remaining, seg.max_spend)
            orders += used * seg.marginal_orders_per_currency
            remaining -= used
            if remaining <= 1e-12:
                break
        return orders

    @classmethod
    def from_diminishing_cpa(
        cls,
        *,
        channel_id: str,
        label: BilingualText | None,
        current_spend: float,
        min_spend: float,
        max_spend: float,
        net_margin_per_order: float,
        base_cpa: float,
        working_capital_per_order: float = 0.0,
        bracket_splits: tuple[float, ...] = (0.35, 0.35, 0.30),
        cpa_multipliers: tuple[float, ...] = (1.0, 1.35, 1.85),
    ) -> ChannelSpec:
        """Convenience builder creating a concave 3-bracket diminishing-returns curve from CPA."""
        if base_cpa <= 0:
            raise ValueError("base_cpa must be strictly positive.")
        if len(bracket_splits) != len(cpa_multipliers):
            raise ValueError("bracket_splits and cpa_multipliers must have equal length.")
        if abs(sum(bracket_splits) - 1.0) > 1e-6:
            raise ValueError("bracket_splits must sum to 1.0.")
        segments = [
            ResponseSegment(
                max_spend=max_spend * split,
                marginal_orders_per_currency=1.0 / (base_cpa * mult),
            )
            for split, mult in zip(bracket_splits, cpa_multipliers, strict=True)
        ]
        return cls(
            channel_id=channel_id,
            label=label,
            current_spend=current_spend,
            min_spend=min_spend,
            max_spend=max_spend,
            net_margin_per_order=net_margin_per_order,
            working_capital_per_order=working_capital_per_order,
            response_segments=segments,
        )


class BudgetAllocationRequest(BaseModel):
    """Strict Pydantic input for Model #1: BudgetAllocationModel (LP / Convex)."""

    model_config = _STRICT_INPUT

    business_id: str = Field(min_length=1)
    currency: Currency = Currency.USD
    total_budget_max: float = Field(ge=0.0)
    fixed_monthly_costs: float = Field(default=0.0, ge=0.0)
    working_capital_limit: float | None = Field(default=None, ge=0.0)
    monthly_fulfilment_capacity_orders: float | None = Field(default=None, ge=0.0)
    target_min_net_profit: float | None = Field(
        default=None,
        description=(
            "Optional aspirational profit floor; triggers Infeasibility Relaxation if unreachable."
        ),
    )
    channels: list[ChannelSpec] = Field(min_length=1)
    time_limit_ms: int = Field(default=1500, ge=10, le=2000)

    @model_validator(mode="after")
    def _validate_unique_channels(self) -> BudgetAllocationRequest:
        ids = [c.channel_id for c in self.channels]
        if len(ids) != len(set(ids)):
            raise ValueError("Channel IDs in BudgetAllocationRequest must be unique.")
        return self


# ---------------------------------------------------------------------------
# Strict Pydantic Input Contracts for Models #2, #3, #4 (Owner: سمعان)
# ---------------------------------------------------------------------------


class PricingCandidateOffer(BaseModel):
    """Single SKU price-tier or bundle option for Model #2 (MILP)."""

    model_config = _STRICT_INPUT

    offer_id: str = Field(min_length=1)
    sku_id: str = Field(min_length=1)
    selling_price: float = Field(gt=0.0)
    unit_cost: float = Field(ge=0.0)
    expected_return_rate: float = Field(default=0.0, ge=0.0, le=1.0)
    expected_monthly_demand: float = Field(ge=0.0)
    is_current_offer: bool = False

    @model_validator(mode="after")
    def _validate_cost_against_price(self) -> PricingCandidateOffer:
        if self.unit_cost >= self.selling_price:
            raise ValueError(
                f"Offer '{self.offer_id}': unit_cost ({self.unit_cost}) must be strictly less "
                f"than selling_price ({self.selling_price}) so the offer can generate profit."
            )
        return self


class PricingProductMixRequest(BaseModel):
    """Strict Pydantic input for Model #2: Pricing, Bundles & Product Mix (MILP)."""

    model_config = _STRICT_INPUT

    business_id: str = Field(min_length=1)
    currency: Currency = Currency.USD
    min_gross_margin_ratio: float = Field(default=0.2, ge=0.0, le=1.0)
    inventory_limits_by_sku: dict[str, int] = Field(default_factory=dict)
    candidate_offers: list[PricingCandidateOffer] = Field(min_length=1)
    time_limit_ms: int = Field(default=1500, ge=10, le=2000)

    @model_validator(mode="after")
    def _validate_inventory_limits_reference_offers(self) -> PricingProductMixRequest:
        offer_ids = [offer.offer_id for offer in self.candidate_offers]
        if len(offer_ids) != len(set(offer_ids)):
            raise ValueError("Offer IDs in PricingProductMixRequest must be unique.")
        known = {offer.sku_id for offer in self.candidate_offers}
        unknown = sorted(set(self.inventory_limits_by_sku) - known)
        if unknown:
            raise ValueError(
                "inventory_limits_by_sku names SKUs with no candidate offer: "
                + ", ".join(unknown)
            )
        return self


class InventorySKUSpec(BaseModel):
    """Single SKU reorder parameters for Model #3 (MILP / Newsvendor)."""

    model_config = _STRICT_INPUT

    sku_id: str = Field(min_length=1)
    unit_purchase_cost: float = Field(gt=0.0)
    unit_contribution_margin: float = Field(gt=0.0)
    supplier_moq: int = Field(default=0, ge=0)
    max_order_qty: int = Field(gt=0)
    current_stock: int = Field(default=0, ge=0)
    expected_demand: float = Field(ge=0.0)
    stockout_penalty_per_unit: float = Field(default=0.0, ge=0.0)
    holding_cost_per_unit: float = Field(default=0.0, ge=0.0)
    storage_units_per_item: float = Field(default=1.0, gt=0.0)
    baseline_order_qty: int = Field(default=0, ge=0)


class InventoryCashflowRequest(BaseModel):
    """Strict Pydantic input for Model #3: SKU Reorder & MOQ under Working Capital (MILP)."""

    model_config = _STRICT_INPUT

    business_id: str = Field(min_length=1)
    currency: Currency = Currency.USD
    working_capital_limit: float = Field(gt=0.0)
    storage_capacity_units: float | None = Field(default=None, ge=0.0)
    skus: list[InventorySKUSpec] = Field(min_length=1)
    time_limit_ms: int = Field(default=1500, ge=10, le=2000)

    @model_validator(mode="after")
    def _validate_unique_skus(self) -> InventoryCashflowRequest:
        ids = [sku.sku_id for sku in self.skus]
        if len(ids) != len(set(ids)):
            raise ValueError("SKU IDs in InventoryCashflowRequest must be unique.")
        return self


class SalesTaskSegment(BaseModel):
    """Single sales/CS task bucket for Model #4 (LP / Assignment)."""

    model_config = _STRICT_INPUT

    task_id: str = Field(min_length=1)
    label: BilingualText | None = None
    current_weekly_hours: float = Field(default=0.0, ge=0.0)
    min_weekly_hours: float = Field(default=0.0, ge=0.0)
    max_weekly_hours: float = Field(gt=0.0)
    expected_realized_margin_per_hour: float = Field(ge=0.0)


class SalesCapacityRequest(BaseModel):
    """Strict Pydantic input for Model #4: Sales/CS Team Hours Allocation (LP)."""

    model_config = _STRICT_INPUT

    business_id: str = Field(min_length=1)
    currency: Currency = Currency.USD
    total_weekly_hours: float = Field(gt=0.0)
    tasks: list[SalesTaskSegment] = Field(min_length=1)
    time_limit_ms: int = Field(default=1500, ge=10, le=2000)

    @model_validator(mode="after")
    def _validate_unique_tasks(self) -> SalesCapacityRequest:
        ids = [task.task_id for task in self.tasks]
        if len(ids) != len(set(ids)):
            raise ValueError("Task IDs in SalesCapacityRequest must be unique.")
        return self


OptimizationRequest = (
    BudgetAllocationRequest
    | PricingProductMixRequest
    | InventoryCashflowRequest
    | SalesCapacityRequest
)


_REQUEST_MODELS: dict[OptimizationModelName, type[BaseModel]] = {
    OptimizationModelName.BUDGET_ALLOCATION: BudgetAllocationRequest,
    OptimizationModelName.PRICING_PRODUCT_MIX: PricingProductMixRequest,
    OptimizationModelName.INVENTORY_CASHFLOW: InventoryCashflowRequest,
    OptimizationModelName.SALES_CAPACITY: SalesCapacityRequest,
}


def _coerce_scalar(value: object, annotation: object) -> object:
    if isinstance(value, bool) and annotation in (float, int):
        return value
    if annotation is float and isinstance(value, (int, str)):
        try:
            return float(value)
        except ValueError:
            return value
    if annotation is int and isinstance(value, (int, float, str)):
        if isinstance(value, float) and not value.is_integer():
            return value
        try:
            return int(value)
        except ValueError:
            return value
    if annotation is bool and isinstance(value, str):
        normalised = value.strip().lower()
        if normalised in {"true", "yes", "1"}:
            return True
        if normalised in {"false", "no", "0"}:
            return False
        return value
    if isinstance(annotation, type) and issubclass(annotation, StrEnum) and isinstance(value, str):
        try:
            return annotation(value)
        except ValueError:
            return value
    return value


def _coerce_payload(value: object, annotation: object) -> object:
    origin = get_origin(annotation)
    args = get_args(annotation)
    if origin is not None and type(None) in args:
        if value is None:
            return None
        for option in (arg for arg in args if arg is not type(None)):
            coerced = _coerce_payload(value, option)
            if coerced is not value:
                return coerced
        return value
    if origin is list and args:
        if not isinstance(value, list):
            return value
        return [_coerce_payload(item, args[0]) for item in value]
    if origin is dict and len(args) == 2:
        if not isinstance(value, dict):
            return value
        return {key: _coerce_payload(item, args[1]) for key, item in value.items()}
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        if not isinstance(value, Mapping):
            return value
        fields = annotation.model_fields
        return {
            name: _coerce_payload(item, fields[name].annotation) if name in fields else item
            for name, item in value.items()
        }
    return _coerce_scalar(value, annotation)


def parse_optimization_request(
    model_name: OptimizationModelName, payload: Mapping[str, object]
) -> OptimizationRequest:
    """Coerce a JSON-shaped payload into a strict request model, once, at the boundary."""
    model = _REQUEST_MODELS[model_name]
    coerced = _coerce_payload(dict(payload), model)
    return cast("OptimizationRequest", model.model_validate(coerced))


# ---------------------------------------------------------------------------
# Unified Output Contracts (Shared Across All 4 OR Models)
# ---------------------------------------------------------------------------


class ChannelAllocation(BaseModel):
    """Per-channel optimal vs current comparison."""

    channel_id: str
    current_spend: float
    optimal_spend: float
    delta_spend: float
    expected_orders_current: float
    expected_orders_optimal: float
    expected_profit_contribution_current: float
    expected_profit_contribution_optimal: float


class ShadowPrice(BaseModel):
    """Dual value / marginal profit impact of relaxing a constraint by +1 unit."""

    constraint_name: str
    is_binding: bool
    dual_value: float
    slack: float
    unit_description: BilingualText


class ConstraintRelaxation(BaseModel):
    """Minimum mathematical relaxation needed on a constraint to make target feasible."""

    constraint_name: str
    current_limit: float
    required_relaxation: float
    suggested_new_limit: float
    explanation: BilingualText


class RelaxationReport(BaseModel):
    """Actionable diagnostics returned when the strict optimization problem is infeasible."""

    reason: BilingualText
    target_requested: float | None = None
    best_achievable_without_relaxation: float | None = None
    relaxations: list[ConstraintRelaxation] = Field(default_factory=list)


class OptimizationResult(BaseModel):
    """Unified verified output returned by all `core/optimization` solvers."""

    model_config = ConfigDict(protected_namespaces=())

    model_name: OptimizationModelName
    solver_backend: str
    status: OptimizationStatus
    currency: Currency
    solve_time_ms: float = Field(ge=0.0)
    provenance_type: ProvenanceType = ProvenanceType.OPTIMIZED
    baseline_objective: float
    optimal_objective: float
    objective_uplift: float
    objective_uplift_pct: float
    allocations: list[ChannelAllocation] = Field(default_factory=list)
    decision_variables: dict[str, float] = Field(default_factory=dict)
    shadow_prices: list[ShadowPrice] = Field(default_factory=list)
    binding_constraints: list[str] = Field(default_factory=list)
    relaxation_report: RelaxationReport | None = None

    def verified_number_pool(self) -> dict[str, float]:
        """Extract every mathematically verified number for `core/trust` checking."""
        pool: dict[str, float] = {
            "or:baseline_objective": self.baseline_objective,
            "or:optimal_objective": self.optimal_objective,
            "or:objective_uplift": self.objective_uplift,
            "or:objective_uplift_pct": self.objective_uplift_pct,
        }
        for alloc in self.allocations:
            cid = alloc.channel_id
            pool[f"or:{cid}:current_spend"] = alloc.current_spend
            pool[f"or:{cid}:optimal_spend"] = alloc.optimal_spend
            pool[f"or:{cid}:delta_spend"] = abs(alloc.delta_spend)
            pool[f"or:{cid}:delta_spend_signed"] = alloc.delta_spend
            pool[f"or:{cid}:orders_current"] = alloc.expected_orders_current
            pool[f"or:{cid}:orders_optimal"] = alloc.expected_orders_optimal
            pool[f"or:{cid}:profit_optimal"] = alloc.expected_profit_contribution_optimal
        for sp in self.shadow_prices:
            pool[f"or:shadow:{sp.constraint_name}"] = sp.dual_value
            pool[f"or:slack:{sp.constraint_name}"] = sp.slack
        if self.relaxation_report is not None:
            if self.relaxation_report.target_requested is not None:
                pool["or:relax:target"] = self.relaxation_report.target_requested
            if self.relaxation_report.best_achievable_without_relaxation is not None:
                pool["or:relax:best_achievable"] = (
                    self.relaxation_report.best_achievable_without_relaxation
                )
            for r in self.relaxation_report.relaxations:
                pool[f"or:relax:{r.constraint_name}:current"] = r.current_limit
                pool[f"or:relax:{r.constraint_name}:delta"] = r.required_relaxation
                pool[f"or:relax:{r.constraint_name}:suggested"] = r.suggested_new_limit
        return pool
