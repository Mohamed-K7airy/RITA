"""FX provider interface: exact-date lookups, and a loud failure when a rate is missing."""

from __future__ import annotations

import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from core.contracts.common import Currency
from core.engine.fx import (
    CallbackFXRateProvider,
    FXProviderError,
    FXRate,
    JsonFileFXRateProvider,
    MissingRateError,
    StaticFXRateProvider,
)

DAY = date(2026, 12, 16)
PREVIOUS_DAY = date(2026, 12, 15)


def test_static_provider_returns_the_rate_for_that_date() -> None:
    provider = StaticFXRateProvider({(Currency.USD, Currency.EGP): {DAY: Decimal("48.45")}})
    rate = provider.rate(Currency.USD, Currency.EGP, DAY)

    assert rate.rate == Decimal("48.45")
    assert rate.as_of == DAY
    assert rate.base == Currency.USD
    assert rate.quote == Currency.EGP
    assert rate.provider == "static"


def test_static_provider_does_not_use_a_neighbouring_date() -> None:
    provider = StaticFXRateProvider(
        {(Currency.USD, Currency.EGP): {PREVIOUS_DAY: Decimal("48.10")}}
    )
    with pytest.raises(MissingRateError) as caught:
        provider.rate(Currency.USD, Currency.EGP, DAY)
    assert caught.value.on == DAY
    assert "does not approximate" in str(caught.value)


def test_static_provider_raises_for_an_unlisted_pair() -> None:
    provider = StaticFXRateProvider({})
    with pytest.raises(MissingRateError):
        provider.rate(Currency.USD, Currency.SAR, DAY)


def test_same_currency_is_exactly_one_without_asking_the_provider() -> None:
    def never_called(base: Currency, quote: Currency, on: date) -> Decimal:
        raise AssertionError("the provider must not be asked for an identity rate")

    provider = CallbackFXRateProvider(never_called, name="forbidden")
    rate = provider.rate(Currency.EGP, Currency.EGP, DAY)
    assert rate.rate == Decimal(1)


def test_flat_static_rate_applies_to_every_date() -> None:
    provider = StaticFXRateProvider({(Currency.USD, Currency.EGP): Decimal("48.45")})
    assert provider.rate(Currency.USD, Currency.EGP, DAY).rate == Decimal("48.45")
    assert provider.rate(Currency.USD, Currency.EGP, PREVIOUS_DAY).rate == Decimal("48.45")


def test_non_positive_rate_is_refused() -> None:
    provider = StaticFXRateProvider({(Currency.USD, Currency.EGP): Decimal("0")})
    with pytest.raises(FXProviderError):
        provider.rate(Currency.USD, Currency.EGP, DAY)


def test_fx_rate_refuses_a_rate_other_than_one_for_a_currency_against_itself() -> None:
    with pytest.raises(FXProviderError):
        FXRate(
            base=Currency.USD,
            quote=Currency.USD,
            rate=Decimal("2"),
            as_of=DAY,
            provider="broken",
        )


def write_rates(path: Path, rows: list[dict[str, str]]) -> Path:
    path.write_text(json.dumps({"provider": "cbe-daily", "rates": rows}), encoding="utf-8")
    return path


def test_json_file_provider_reads_the_row_for_that_date(tmp_path: Path) -> None:
    path = write_rates(
        tmp_path / "rates.json",
        [{"base": "USD", "quote": "EGP", "as_of": "2026-12-16", "rate": "48.4500"}],
    )
    provider = JsonFileFXRateProvider(path)
    rate = provider.rate(Currency.USD, Currency.EGP, DAY)

    assert rate.rate == Decimal("48.4500")
    assert rate.provider == "cbe-daily"


def test_json_file_provider_raises_for_a_missing_date(tmp_path: Path) -> None:
    path = write_rates(
        tmp_path / "rates.json",
        [{"base": "USD", "quote": "EGP", "as_of": "2026-12-15", "rate": "48.1000"}],
    )
    provider = JsonFileFXRateProvider(path)
    with pytest.raises(MissingRateError):
        provider.rate(Currency.USD, Currency.EGP, DAY)


def test_json_file_provider_refuses_a_duplicate_row(tmp_path: Path) -> None:
    path = write_rates(
        tmp_path / "rates.json",
        [
            {"base": "USD", "quote": "EGP", "as_of": "2026-12-16", "rate": "48.4500"},
            {"base": "USD", "quote": "EGP", "as_of": "2026-12-16", "rate": "49.0000"},
        ],
    )
    with pytest.raises(FXProviderError):
        JsonFileFXRateProvider(path)


def test_json_file_provider_reports_a_missing_file(tmp_path: Path) -> None:
    with pytest.raises(FXProviderError):
        JsonFileFXRateProvider(tmp_path / "absent.json")


def test_json_file_provider_reports_broken_json(tmp_path: Path) -> None:
    path = tmp_path / "broken.json"
    path.write_text("{not json", encoding="utf-8")
    with pytest.raises(FXProviderError):
        JsonFileFXRateProvider(path)


def test_json_file_provider_reports_an_unreadable_row(tmp_path: Path) -> None:
    path = tmp_path / "rates.json"
    path.write_text(json.dumps({"rates": [{"base": "USD"}]}), encoding="utf-8")
    with pytest.raises(FXProviderError):
        JsonFileFXRateProvider(path)


def test_callback_provider_wraps_any_lookup() -> None:
    provider = CallbackFXRateProvider(
        lambda base, quote, on: Decimal("48.45"),
        name="treasury-feed",
    )
    rate = provider.rate(Currency.USD, Currency.EGP, DAY)
    assert rate.rate == Decimal("48.45")
    assert rate.provider == "treasury-feed"


def test_callback_provider_refuses_a_bad_rate() -> None:
    provider = CallbackFXRateProvider(lambda base, quote, on: Decimal("-1"), name="bad")
    with pytest.raises(FXProviderError):
        provider.rate(Currency.USD, Currency.EGP, DAY)
