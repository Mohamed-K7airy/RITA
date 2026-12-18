"""The report payload that the renderers consume.

A number reaches a report only as a `ReportNumber`: value, `as_of` date, source
and version are all required, so a number without provenance cannot be built at
all. Free text is scanned too: any numeric token that is not the formatted form
of a registered number is rejected, so the prose cannot smuggle in a figure the
engine never produced.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from core.contracts.common import BilingualText, Currency, Locale, ProvenanceType
from core.reports.numbers import (
    NumberKind,
    format_count,
    format_money,
    format_multiple,
    format_percent,
    number_tokens,
)


class UnsourcedNumberError(Exception):
    """Raised when a report text carries a number that no source backs.

    Deliberately not a `ValueError`: pydantic wraps ValueError from a model
    validator into a generic ValidationError, and a caller needs to see which
    numbers were unsourced.
    """

    def __init__(self, offenders: list[str]) -> None:
        self.offenders = offenders
        super().__init__("numbers without a source: " + ", ".join(offenders))


class ReportNumber(BaseModel):
    """One number in a report, with everything needed to defend it."""

    model_config = ConfigDict(frozen=True)

    key: str = Field(min_length=1, pattern=r"^[a-z][a-z0-9_.]*$")
    label: BilingualText
    value: Decimal
    kind: NumberKind
    currency: Currency | None = None
    as_of: date
    source: str = Field(min_length=1)
    version: int = Field(ge=1)
    provenance_type: ProvenanceType = ProvenanceType.COMPUTED

    @field_validator("value")
    @classmethod
    def _finite(cls, v: Decimal) -> Decimal:
        if not v.is_finite():
            raise ValueError("number value must be finite")
        return v

    @field_validator("source")
    @classmethod
    def _source_not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("source must not be blank")
        return v

    @model_validator(mode="after")
    def _currency_rules(self) -> ReportNumber:
        if self.kind == NumberKind.CURRENCY and self.currency is None:
            raise ValueError(f"currency number '{self.key}' needs a currency")
        if self.kind != NumberKind.CURRENCY and self.currency is not None:
            raise ValueError(f"number '{self.key}' of kind {self.kind} must not carry a currency")
        return self

    def formatted(self) -> str:
        """The one string this number prints as, in every output and language."""
        if self.kind == NumberKind.CURRENCY:
            return format_money(self.value, self.currency)
        if self.kind == NumberKind.PERCENT:
            return format_percent(self.value)
        if self.kind == NumberKind.MULTIPLE:
            return format_multiple(self.value)
        return format_count(self.value)

    def label_for(self, locale: Locale) -> str:
        return self.label.for_locale(locale)


class ReportRow(BaseModel):
    """One table row: a label and the numbers under it."""

    label: BilingualText
    keys: list[str] = Field(min_length=1)


class ReportTable(BaseModel):
    """A table of registered numbers. Every cell is a reference, never free text."""

    title: BilingualText
    columns: list[BilingualText] = Field(min_length=2)
    rows: list[ReportRow] = Field(min_length=1)

    @model_validator(mode="after")
    def _columns_match_rows(self) -> ReportTable:
        for row in self.rows:
            if len(row.keys) + 1 != len(self.columns):
                raise ValueError(
                    f"row '{row.label.en}' has {len(row.keys)} numbers but the table "
                    f"declares {len(self.columns)} columns"
                )
        return self


class ReportParagraph(BaseModel):
    """A prose paragraph in both languages."""

    heading: BilingualText
    body: BilingualText


class ReportDocument(BaseModel):
    """A complete bilingual report: numbers, tables, prose, and the source appendix."""

    report_id: str = Field(min_length=1)
    business_name: BilingualText
    currency: Currency
    generated_at: datetime
    numbers: list[ReportNumber] = Field(min_length=1)
    headline_keys: list[str] = Field(min_length=1)
    tables: list[ReportTable] = Field(default_factory=list)
    paragraphs: list[ReportParagraph] = Field(default_factory=list)
    country_code: str | None = None
    allowed_literals: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check(self) -> ReportDocument:
        keys = [n.key for n in self.numbers]
        duplicates = sorted({k for k in keys if keys.count(k) > 1})
        if duplicates:
            raise ValueError("duplicate number keys: " + ", ".join(duplicates))
        known = set(keys)
        for key in self.headline_keys:
            if key not in known:
                raise ValueError(f"headline number '{key}' is not registered")
        for table in self.tables:
            for row in table.rows:
                for key in row.keys:
                    if key not in known:
                        raise ValueError(f"table number '{key}' is not registered")
        shown = set(self.headline_keys)
        for table in self.tables:
            for row in table.rows:
                shown.update(row.keys)
        hidden = sorted(known - shown)
        if hidden:
            raise ValueError(
                "numbers registered but not shown in the report: " + ", ".join(hidden)
            )
        self._check_text_numbers(known)
        return self

    def _text_fields(self) -> list[tuple[str, str]]:
        fields: list[tuple[str, str]] = [
            ("business_name", self.business_name.en),
            ("business_name", self.business_name.ar),
        ]
        for number in self.numbers:
            fields.append((f"label[{number.key}]", number.label.en))
            fields.append((f"label[{number.key}]", number.label.ar))
        for table in self.tables:
            fields.append(("table title", table.title.en))
            fields.append(("table title", table.title.ar))
            for column in table.columns:
                fields.append(("column", column.en))
                fields.append(("column", column.ar))
            for row in table.rows:
                fields.append(("row label", row.label.en))
                fields.append(("row label", row.label.ar))
        for paragraph in self.paragraphs:
            fields.append(("heading", paragraph.heading.en))
            fields.append(("heading", paragraph.heading.ar))
            fields.append(("paragraph", paragraph.body.en))
            fields.append(("paragraph", paragraph.body.ar))
        return fields

    def allowed_tokens(self) -> set[str]:
        """Numeric tokens a report text may contain."""
        tokens: set[str] = set()
        for number in self.numbers:
            tokens.update(number_tokens(number.formatted()))
        dates = {self.generated_at.date()} | {n.as_of for n in self.numbers}
        for one_date in dates:
            tokens.update(number_tokens(one_date.isoformat()))
            tokens.update(number_tokens(one_date.strftime("%d %B %Y")))
            tokens.update(number_tokens(one_date.strftime("%d %b %Y")))
        for literal in self.allowed_literals:
            tokens.update(number_tokens(literal))
        return tokens

    def _check_text_numbers(self, known: set[str]) -> None:
        allowed = self.allowed_tokens()
        offenders: list[str] = []
        for _field_name, text in self._text_fields():
            for token in number_tokens(text):
                if token not in allowed and token not in offenders:
                    offenders.append(token)
        if offenders:
            raise UnsourcedNumberError(offenders)

    @property
    def by_key(self) -> dict[str, ReportNumber]:
        return {n.key: n for n in self.numbers}

    def formatted(self, key: str) -> str:
        return self.by_key[key].formatted()

    def headline(self, locale: Locale) -> list[tuple[str, str]]:
        """(label, formatted value) for the headline numbers."""
        return [
            (self.by_key[key].label_for(locale), self.by_key[key].formatted())
            for key in self.headline_keys
        ]

    def table_rows(self, table: ReportTable, locale: Locale) -> list[list[str]]:
        """Rows of display strings for one table."""
        rows: list[list[str]] = []
        for row in table.rows:
            cells = [row.label.for_locale(locale)]
            for key in row.keys:
                cells.append(self.by_key[key].formatted())
            rows.append(cells)
        return rows

    def source_rows(self, locale: Locale) -> list[list[str]]:
        """One appendix row per number: label, as_of, source, version."""
        rows: list[list[str]] = []
        for number in self.numbers:
            rows.append(
                [
                    number.label_for(locale),
                    number.as_of.isoformat(),
                    number.source,
                    str(number.version),
                ]
            )
        return rows
