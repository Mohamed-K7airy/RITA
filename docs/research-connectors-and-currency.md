# core/research connectors and multi-currency (owner: عمر حسين)

Two pieces of the backend share: the raw Google Places and Google Trends
connectors, and the multi-currency layer for the financial engine. Both follow
the team rules: no language model computes or interprets a number, every number
carries where it came from, and anything uncertain raises instead of guessing.

## 1. Research connectors

`core/research/places.py` and `core/research/trends.py` fetch raw provider data
and hand it back unchanged. They do not score, rank, compare, normalise or
summarise. The competitor saturation index (`مؤشر التشبع`) from S3-05 is a
separate module that reads these records; it is not in this package.

### Google Places

```python
from core.research.places import GooglePlacesConnector

places = GooglePlacesConnector()          # key from GOOGLE_PLACES_API_KEY
records = places.search_text("coffee shop in Manfalut", max_results=10)
records = places.search_nearby(
    latitude=27.18, longitude=31.18, radius_meters=1500,
    included_types=("restaurant", "cafe"),
)
```

Each `PlaceRecord` carries `query`, `fetched_at`, `source` ("google_places"),
the parsed fields (id, name, address, lat/lon, rating, review count, business
status, price level, types, maps link) and `raw`, the provider's own JSON
object, so a verifier can trace a number back to what Google returned.

The key travels only in the `X-Goog-Api-Key` header. It is never in a URL, a
record, a log line or an error message, and `redact()` strips it from any
provider body before that body reaches an exception.

### Google Trends

```python
from core.research.trends import GoogleTrendsConnector

trends = GoogleTrendsConnector()
series = trends.interest_over_time(["coffee", "tea"], geo="EG", timeframe="today 12-m")
```

Google has no official Trends API, so this calls the two public endpoints the
Trends site itself uses: `api/explore` for the widget token, then
`api/widgetdata/multiline` for the weekly values. Two requests per call, no
retry. `TrendsSeries` carries the keywords, `fetched_at`, `source`, the geo and
timeframe, the points, and both raw payloads.

### Errors

Every failure is its own type in `core/research/errors.py`, so a refusal can
never be mistaken for "nothing found":

| Error | When |
| --- | --- |
| `MissingApiKeyError` | `GOOGLE_PLACES_API_KEY` is unset or blank. Raised at construction, before any request. |
| `AccessDeniedError` | HTTP 401/403 without a quota reason (rejected key, blocked caller). |
| `QuotaExceededError` | HTTP 403 naming quota, `RESOURCE_EXHAUSTED` or a rate limit. |
| `RateLimitedError` | HTTP 429, with `retry_after_seconds` from the provider when it sends `Retry-After`. |
| `InvalidRequestError` | HTTP 400, or a local check (empty query, too many results or keywords, radius out of range). |
| `UpstreamError` | Any other status, including 5xx. |
| `MalformedResponseError` | HTTP 200 with a body that is not the JSON shape expected. |
| `TransportError` | No HTTP response at all (DNS, connection, timeout). |

There is no retry loop inside a connector, by design: a retry that sleeps is a
request that hangs. `RetryPolicy` in `core/contracts/tools.py` is where retry
decisions belong, and it has the typed error to act on.

## 2. Multi-currency

`core/engine/fx.py` holds the provider interface, `core/engine/currency.py`
converts results and requests.

```python
from datetime import date
from core.contracts.common import Currency
from core.engine.currency import convert_result
from core.engine.fx import JsonFileFXRateProvider

provider = JsonFileFXRateProvider("data/fx/rates.json")   # or any FXRateProvider
converted = convert_result(result, provider, Currency.EGP, date(2026, 12, 16))
```

### The provider interface

```python
class FXRateProvider(Protocol):
    name: str
    def rate(self, base: Currency, quote: Currency, on: date) -> FXRate: ...
```

Three implementations ship: `StaticFXRateProvider` (a table the caller fills
in), `JsonFileFXRateProvider` (rows of base, quote, `as_of`, rate) and
`CallbackFXRateProvider` (wraps any callable, for wiring a live source such as
the Central Bank of Egypt or a paid FX API without writing a class).

There is no built-in rate table, no nearest-date lookup, no interpolation and
no triangulation through a third currency. A pair that is not listed for that
exact date raises `MissingRateError`. Converting a currency to itself returns
exactly 1 without asking the provider.

### The rounding rule

The same rule as `core/engine/money.py`: money and counts to 2 decimal places,
ratios and multiples to 4, always `ROUND_HALF_UP`. Money is `Decimal` from the
moment it leaves the contract until it goes back in; only the contract boundary
is `float`.

Each money field gets one `Decimal` multiplication and one quantization, never
two roundings. So a conversion is exact whenever the amount lands on a whole
minor unit, and otherwise moves it by at most half a minor unit (0.005) in the
target currency. `conversion_rounding_error(result, provider, target, on)`
returns that difference per field, and a test asserts it stays inside the
bound, so the claim is checked rather than trusted.

Ratios, multiples and counts do not move with the currency: `breakeven_roas`,
`ltv_to_cac`, `cac_payback_orders`, `runway_months`, `capacity_utilisation`,
`delivered_orders`, `breakeven_orders`, `orders_to_target`. Every converted
money field records the rate it used in the result's `sources` map as
`fx:<field>`.

### One deliberate refusal

The converter walks the result's own fields. If the contract later gains a
numeric field that is not classified as money, a ratio or a count, the
conversion raises `UnknownResultFieldError` and names the field instead of
copying it across as if currency did not matter. Adding a field to the contract
means adding one line to `RESULT_MONEY_FIELDS` or `RESULT_UNCHANGED_FIELDS`.

## 3. Decisions to confirm

1. **Trends source.** No official API exists, so the connector calls the
   public endpoints the Trends site uses. They are undocumented and can change
   without notice. If that is unacceptable for the beta, the alternative is a
   paid provider (SerpAPI or similar) behind the same connector interface, and
   that needs a key and a budget decision.
2. **Places results per call.** Capped at 20, which is the provider's own
   limit, and the connector does not paginate. More competitors means more
   calls, which costs quota.
3. **Places field mask.** Limited to the fields the competitor module needs, to
   keep the billable SKU at the cheapest tier that still carries them.
4. **FX source.** The engine now refuses to invent a rate, but nothing in this
   package chooses where the rates come from. That is a product decision (CBE
   daily file, a paid API, or manual entry per business), and it decides which
   provider class gets wired into the API layer.
5. **Fixed static rates.** `StaticFXRateProvider` accepts a single `Decimal`
   per pair, read as valid for every date, because a caller may deliberately
   run at a fixed planning rate. If that is too loose, it is one line to make
   the per-date table mandatory.

## 4. Not in this package

- The saturation index and any competitor comparison (S3-05 proper).
- Manual competitor input and the combined competitor report (S3-06).
- Caching of Places or Trends responses. Nothing caches today, so every call
  is a billable request.
- Trends widgets other than interest over time (related queries, interest by
  region).
- A live FX source implementation.
