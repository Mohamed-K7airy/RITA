"""Unit tests for core/engine/sensitivity.py."""

from decimal import Decimal

from core.engine import sensitivity


def d(x: str) -> Decimal:
    return Decimal(x)


def grid(capacity: Decimal | None = None, orders: str = "100") -> list:
    return sensitivity.sensitivity_grid(
        d("500"),
        d("200"),
        d("50"),
        d("10"),
        d("60"),
        d("0.2"),
        d(orders),
        capacity,
        d("5000"),
        d("8000"),
    )


def test_grid_has_25_cells() -> None:
    assert len(grid()) == 25


def test_grid_center_is_the_base_profit() -> None:
    cells = grid()
    center = [c for c in cells if c[0] == d("1") and c[1] == d("1")]
    assert len(center) == 1
    assert center[0][2] == d("4000.0")


def test_profit_rises_with_orders_along_a_row() -> None:
    cells = grid()
    row = [c for c in cells if c[0] == d("1")]
    profits = [c[2] for c in row]
    assert profits == sorted(profits)


def test_profit_rises_with_aov_along_a_column() -> None:
    cells = grid()
    column = [c for c in cells if c[1] == d("1")]
    profits = [c[2] for c in column]
    assert profits == sorted(profits)


def test_capacity_flattens_the_orders_axis() -> None:
    cells = grid(capacity=d("50"))
    row = [c[2] for c in cells if c[0] == d("1")]
    assert len(set(row)) == 1
