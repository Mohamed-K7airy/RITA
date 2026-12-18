"""Bilingual display names for countries, currencies and the report title.

The report shows the country by name, not by ISO code: Egypt prints as مصر in
Arabic. A code with no entry prints as the code itself rather than a guess.
"""

from __future__ import annotations

from core.contracts.common import BilingualText, Currency, Locale

REPORT_TITLES: dict[Locale, str] = {
    Locale.EN: "Business Decision Report",
    Locale.AR: "تقرير قرارات الأعمال",
}

COUNTRY_NAMES: dict[str, BilingualText] = {
    "EG": BilingualText(en="Egypt", ar="مصر"),
    "SA": BilingualText(en="Saudi Arabia", ar="السعودية"),
    "AE": BilingualText(en="United Arab Emirates", ar="الإمارات"),
    "US": BilingualText(en="United States", ar="الولايات المتحدة"),
}

CURRENCY_NAMES: dict[Currency, BilingualText] = {
    Currency.EGP: BilingualText(en="Egyptian pound", ar="الجنيه المصري"),
    Currency.USD: BilingualText(en="US dollar", ar="الدولار الأمريكي"),
    Currency.SAR: BilingualText(en="Saudi riyal", ar="الريال السعودي"),
    Currency.AED: BilingualText(en="UAE dirham", ar="الدرهم الإماراتي"),
}


def country_name(code: str, locale: Locale) -> str:
    """Country display name for a locale, falling back to the code."""
    entry = COUNTRY_NAMES.get(code.upper())
    if entry is None:
        return code.upper()
    return entry.for_locale(locale)


def currency_name(currency: Currency, locale: Locale) -> str:
    """Currency display name for a locale, falling back to the code."""
    entry = CURRENCY_NAMES.get(currency)
    if entry is None:
        return currency.value
    return entry.for_locale(locale)
