"""Unit tests for core/engine/unit_economics.py."""

from decimal import Decimal

import pytest

from core.engine import unit_economics


def d(x: str) -> Decimal:
    return Decimal(x)


def test_delivered_margin_subtracts_every_variable_cost() -> None:
    assert unit_economics.delivered_margin(d("500"), d("200"), d("50"), d("10")) == d("240")


def test_delivered_margin_can_be_negative() -> None:
    assert unit_economics.delivered_margin(d("100"), d("200"), d("0"), d("0")) == d("-100")


def test_return_loss_is_zero_when_return_rate_is_zero() -> None:
    assert unit_economics.return_loss_per_order(d("50"), d("60"), d("0")) == d("0")


def test_return_loss_equals_full_shipping_loss_when_every_order_is_returned() -> None:
    assert unit_economics.return_loss_per_order(d("50"), d("60"), d("1")) == d("110")


def test_return_loss_scales_with_the_rate() -> None:
    assert unit_economics.return_loss_per_order(d("50"), d("60"), d("0.2")) == d("22.0")


def test_net_margin_with_no_returns_is_the_delivered_margin() -> None:
    got = unit_economics.net_margin(d("500"), d("200"), d("50"), d("10"), d("60"), d("0"))
    assert got == d("240")


def test_net_margin_identity() -> None:
    # (1 - p) * delivered_margin - p * (shipping + return_loss)
    got = unit_economics.net_margin(d("500"), d("200"), d("50"), d("10"), d("60"), d("0.2"))
    assert got == d("170.0")


def test_net_margin_when_every_order_returns() -> None:
    got = unit_economics.net_margin(d("500"), d("200"), d("50"), d("10"), d("60"), d("1"))
    assert got == d("-110")


def test_net_margin_negative_when_cogs_exceed_revenue() -> None:
    got = unit_economics.net_margin(d("100"), d("200"), d("0"), d("0"), d("0"), d("0"))
    assert got < 0


def test_lifetime_value_without_repeat_purchase_is_one_order() -> None:
    ltv, capped = unit_economics.lifetime_value(d("240"), d("0"))
    assert ltv == d("240")
    assert capped is False


def test_lifetime_value_grows_with_repeat_rate() -> None:
    ltv, _ = unit_economics.lifetime_value(d("240"), d("0.3"))
    assert ltv == pytest.approx(Decimal("342.8571428571428571428571429"))


def test_lifetime_value_caps_a_repeat_rate_of_one() -> None:
    ltv, capped = unit_economics.lifetime_value(d("240"), d("1"))
    assert capped is True
    assert ltv == d("4800")


def test_lifetime_value_is_none_when_the_unit_margin_is_not_positive() -> None:
    ltv, capped = unit_economics.lifetime_value(d("-5"), d("0.3"))
    assert ltv is None
    assert capped is False


def test_cac_payback_in_orders() -> None:
    assert unit_economics.cac_payback_orders(d("150"), d("240")) == d("0.625")


def test_cac_payback_is_none_without_a_cac() -> None:
    assert unit_economics.cac_payback_orders(None, d("240")) is None


def test_cac_payback_is_none_when_margin_is_not_positive() -> None:
    assert unit_economics.cac_payback_orders(d("150"), d("-1")) is None
