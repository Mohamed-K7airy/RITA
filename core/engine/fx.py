"""FX rate provider interface for multi-currency results (`core/engine`).

Owner: عمر حسين.

The engine computes in one currency. Turning a result into another currency is
a lookup, not a calculation the engine invents: a provider is asked for the
rate of one pair on one date, and if it has no rate for that exact date the
call raises `MissingRateError`. There is no nearest-date lookup, no
interpolation, no triangulation through a third currency and no built-in
default table, because each of those silently invents a number the business
would then report as a fact.

A rate is always `Decimal`, never `float`. Wiring a live source (the Central
Bank of Egypt, a paid FX API, a treasury feed) means writing one class with a
`rate` method and passing it in; nothing else in the engine changes.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Protocol, runtime_checkable

from core.contracts.common import Currency


class FXError(Exception):
    """Base class for a currency-conversion failure."""


class MissingRateError(FXError):
    """No provider has a rate for this pair on this exact date."""

    def __init__(self, *, base: Currency, quote: Currency, on: date, provider: str) -> None:
        super().__init__(
            f"no {base}->{quote} rate for {on.isoformat()} from provider '{provider}'. "
            "The engine does not approximate a missing rate: supply the rate for that "
            "date or keep the result in its own currency."
        )
        self.base = base
        self.quote = quote
        self.on = on
        self.provider = provider


class FXProviderError(FXError):
    """The provider itself is unusable: unreadable file, bad rate, duplicate entry."""


@dataclass(frozen=True)
class FXRate:
    """One rate, with everything needed to trace it later."""

    base: Currency
    quote: Currency
    rate: Decimal
    as_of: date
    provider: str

    def __post_init__(self) -> None:
        if not self.rate.is_finite() or self.rate <= 0:
            raise FXProviderError(
                f"{self.provider} returned a non-positive {self.base}->{self.quote} rate: "
                f"{self.rate}"
            )
        if self.base == self.quote and self.rate != Decimal(1):
            raise FXProviderError(
                f"{self.provider} returned a {self.base}->{self.quote} rate of {self.rate}, "
                "but a currency is always worth exactly 1 of itself"
            )


@runtime_checkable
class FXRateProvider(Protocol):
    """Anything that can answer "what was 1 base worth in quote on this date?"."""

    name: str

    def rate(self, base: Currency, quote: Currency, on: date) -> FXRate: ...


class StaticFXRateProvider:
    """Rates supplied explicitly by the caller.

    A mapping value may be a single `Decimal`, declared by the caller as valid
    for every date (a fixed rate), or a `{date: Decimal}` table that is looked
    up by exact date only.
    """

    def __init__(
        self,
        rates: Mapping[tuple[Currency, Currency], Decimal | Mapping[date, Decimal]],
        *,
        name: str = "static",
    ) -> None:
        self.name = name
        self._rates: dict[tuple[Currency, Currency], Decimal | dict[date, Decimal]] = {}
        for (base, quote), value in rates.items():
            if isinstance(value, Mapping):
                self._rates[(base, quote)] = dict(value)
            else:
                self._rates[(base, quote)] = Decimal(str(value))

    def rate(self, base: Currency, quote: Currency, on: date) -> FXRate:
        if base == quote:
            return FXRate(base=base, quote=quote, rate=Decimal(1), as_of=on, provider=self.name)
        table = self._rates.get((base, quote))
        if table is None:
            raise MissingRateError(base=base, quote=quote, on=on, provider=self.name)
        if isinstance(table, dict):
            value = table.get(on)
            if value is None:
                raise MissingRateError(base=base, quote=quote, on=on, provider=self.name)
        else:
            value = table
        return FXRate(base=base, quote=quote, rate=value, as_of=on, provider=self.name)


class JsonFileFXRateProvider:
    """Rates from a JSON file, looked up by exact date.

    File shape::

        {
          "provider": "cbe-daily",
          "rates": [
            {"base": "USD", "quote": "EGP", "as_of": "2026-12-16", "rate": "48.4500"}
          ]
        }
    """

    def __init__(self, path: str | Path, *, name: str | None = None) -> None:
        self._path = Path(path)
        payload = self._load(self._path)
        self.name = name or str(payload.get("provider") or self._path.name)
        rows = payload.get("rates")
        if not isinstance(rows, list) or not rows:
            raise FXProviderError(f"{self._path} has no 'rates' list")
        self._rates: dict[tuple[Currency, Currency, date], Decimal] = {}
        for row in rows:
            self._add(row)

    def rate(self, base: Currency, quote: Currency, on: date) -> FXRate:
        if base == quote:
            return FXRate(base=base, quote=quote, rate=Decimal(1), as_of=on, provider=self.name)
        value = self._rates.get((base, quote, on))
        if value is None:
            raise MissingRateError(base=base, quote=quote, on=on, provider=self.name)
        return FXRate(base=base, quote=quote, rate=value, as_of=on, provider=self.name)

    def _add(self, row: object) -> None:
        if not isinstance(row, dict):
            raise FXProviderError(f"{self._path} has a rate row that is not an object")
        try:
            base = Currency(str(row["base"]).upper())
            quote = Currency(str(row["quote"]).upper())
            as_of = date.fromisoformat(str(row["as_of"]))
            rate = Decimal(str(row["rate"]))
        except (KeyError, ValueError, InvalidOperation) as error:
            raise FXProviderError(f"{self._path} has an unreadable rate row: {row}") from error
        key = (base, quote, as_of)
        if key in self._rates:
            raise FXProviderError(
                f"{self._path} lists {base}->{quote} on {as_of.isoformat()} twice"
            )
        self._rates[key] = rate

    @staticmethod
    def _load(path: Path) -> dict[str, object]:
        try:
            raw = path.read_text(encoding="utf-8")
        except OSError as error:
            raise FXProviderError(f"cannot read FX rate file {path}: {error}") from error
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError as error:
            raise FXProviderError(f"{path} is not valid JSON: {error}") from error
        if not isinstance(payload, dict):
            raise FXProviderError(f"{path} must hold a JSON object")
        return payload


class CallbackFXRateProvider:
    """Wraps any callable, for wiring an HTTP source without writing a class."""

    def __init__(
        self,
        lookup: Callable[[Currency, Currency, date], Decimal],
        *,
        name: str,
    ) -> None:
        self.name = name
        self._lookup = lookup

    def rate(self, base: Currency, quote: Currency, on: date) -> FXRate:
        if base == quote:
            return FXRate(base=base, quote=quote, rate=Decimal(1), as_of=on, provider=self.name)
        value = Decimal(str(self._lookup(base, quote, on)))
        return FXRate(base=base, quote=quote, rate=value, as_of=on, provider=self.name)
