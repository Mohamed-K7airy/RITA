"""Tests for the Living Business Profile adapter in core/engine/profile_input.py."""

import pytest

from core.contracts.common import Currency, FactUnit, ProvenanceType
from core.contracts.facts import BusinessProfileSnapshot, CanonicalFactKey, Fact
from core.engine import MissingEngineFactsError, build_request, compute_from_profile, missing_facts
from core.engine.profile_input import REQUIRED_KEYS


def fact(key: CanonicalFactKey, value: float | int | str, unit: FactUnit) -> Fact:
    return Fact(
        business_id="biz-1",
        key=key.value,
        value=value,
        unit=unit,
        provenance_type=ProvenanceType.USER_DATA,
        source_ref="user:onboarding",
    )


def full_profile() -> BusinessProfileSnapshot:
    profile = BusinessProfileSnapshot(business_id="biz-1", currency=Currency.EGP)
    facts = [
        fact(CanonicalFactKey.AVG_ORDER_VALUE, 500.0, FactUnit.CURRENCY),
        fact(CanonicalFactKey.COGS_PER_ORDER, 200.0, FactUnit.CURRENCY),
        fact(CanonicalFactKey.SHIPPING_COST_PER_ORDER, 50.0, FactUnit.CURRENCY),
        fact(CanonicalFactKey.COD_FEE_PER_ORDER, 10.0, FactUnit.CURRENCY),
        fact(CanonicalFactKey.COD_RETURN_RATE, 0.2, FactUnit.RATIO),
        fact(CanonicalFactKey.RETURN_SHIPPING_LOSS, 60.0, FactUnit.CURRENCY),
        fact(CanonicalFactKey.MONTHLY_ORDERS, 100, FactUnit.COUNT),
        fact(CanonicalFactKey.MONTHLY_AD_BUDGET, 5000.0, FactUnit.CURRENCY),
        fact(CanonicalFactKey.FIXED_MONTHLY_COSTS, 8000.0, FactUnit.CURRENCY),
        fact(CanonicalFactKey.REPEAT_PURCHASE_RATE, 0.3, FactUnit.RATIO),
        fact(CanonicalFactKey.BLENDED_CAC, 150.0, FactUnit.CURRENCY),
        fact(CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY, 120, FactUnit.COUNT),
        fact(CanonicalFactKey.AVAILABLE_WORKING_CAPITAL, 100000.0, FactUnit.CURRENCY),
        fact(CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT, 10000.0, FactUnit.CURRENCY),
    ]
    return profile.upsert_facts(facts)


def test_request_is_built_from_the_profile() -> None:
    request = build_request(full_profile())
    assert request.avg_order_value == 500.0
    assert request.cod_return_rate == 0.2
    assert request.repeat_purchase_rate == 0.3
    assert request.blended_cac == 150.0
    assert request.monthly_fulfilment_capacity == 120.0
    assert request.target_monthly_net_profit == 10000.0
    assert request.currency == Currency.EGP


def test_compute_from_profile_matches_a_direct_request() -> None:
    result = compute_from_profile(full_profile())
    assert result.monthly_net_profit == 4000.0
    assert result.ltv == 342.86
    assert result.capacity_utilisation == 0.8333


def test_missing_required_facts_are_reported() -> None:
    profile = BusinessProfileSnapshot(business_id="biz-2")
    profile = profile.upsert_facts(
        [fact(CanonicalFactKey.AVG_ORDER_VALUE, 100.0, FactUnit.CURRENCY)]
    )
    missing = missing_facts(profile)
    assert CanonicalFactKey.COGS_PER_ORDER.value in missing
    assert CanonicalFactKey.AVG_ORDER_VALUE.value not in missing
    assert len(missing) == len(REQUIRED_KEYS) - 1


def test_build_request_raises_with_the_missing_keys() -> None:
    profile = BusinessProfileSnapshot(business_id="biz-3")
    with pytest.raises(MissingEngineFactsError) as error:
        build_request(profile)
    assert set(error.value.missing) == {key.value for key in REQUIRED_KEYS}


def test_return_shipping_loss_defaults_to_shipping_cost() -> None:
    profile = BusinessProfileSnapshot(business_id="biz-4")
    profile = profile.upsert_facts(
        [
            fact(CanonicalFactKey.AVG_ORDER_VALUE, 500.0, FactUnit.CURRENCY),
            fact(CanonicalFactKey.COGS_PER_ORDER, 200.0, FactUnit.CURRENCY),
            fact(CanonicalFactKey.SHIPPING_COST_PER_ORDER, 50.0, FactUnit.CURRENCY),
            fact(CanonicalFactKey.MONTHLY_ORDERS, 100, FactUnit.COUNT),
            fact(CanonicalFactKey.MONTHLY_AD_BUDGET, 5000.0, FactUnit.CURRENCY),
        ]
    )
    request = build_request(profile)
    assert request.return_shipping_loss == 50.0
    assert request.repeat_purchase_rate == 0.0
    assert request.blended_cac is None
