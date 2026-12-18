"""Country and currency names in both languages."""

from core.contracts.common import Currency, Locale
from core.reports.localization import REPORT_TITLES, country_name, currency_name


def test_egypt_prints_as_misr_in_arabic() -> None:
    assert country_name("EG", Locale.AR) == "مصر"


def test_egypt_prints_as_egypt_in_english() -> None:
    assert country_name("EG", Locale.EN) == "Egypt"


def test_country_lookup_is_case_insensitive() -> None:
    assert country_name("eg", Locale.AR) == "مصر"


def test_unknown_country_falls_back_to_the_code() -> None:
    assert country_name("FR", Locale.AR) == "FR"


def test_currency_names_in_both_languages() -> None:
    assert currency_name(Currency.EGP, Locale.AR) == "الجنيه المصري"
    assert currency_name(Currency.EGP, Locale.EN) == "Egyptian pound"


def test_report_titles_in_both_languages() -> None:
    assert REPORT_TITLES[Locale.AR] == "تقرير قرارات الأعمال"
    assert REPORT_TITLES[Locale.EN] == "Business Decision Report"
