# WFP Egyptian market reference refresh (source-only)
 
This is an independently runnable **reference** importer, not retail scraping or a
replacement for current store price/checkout data. It has no credentials, third-party
packages, scheduler, UI wiring, API routes or deployment. The existing market-reference
module and extracted retailer prices are untouched.

Run Python 3.12+ from the repo:
 
    python3 scripts/wfp_refresh.py
    python3 -B -m unittest discover -s test -p test_wfp_refresh.py -v

The default output is `data/wfp-market-reference.json`, created atomically only if a
valid observation no more than 30 days old exists. Nothing is written on stale,
empty, malformed, incomplete, future, changed-license, hash mismatch,
regression, unapproved URL or failed HTTP. Nonzero exit reports failure; do not
interpret it as successful refresh. A separate scheduler may run once daily
after review; do not automatically retry or overwrite on failure. Dashboard/web/native
should compute age from observationDate on each read, NOT persist a claim of fresh
data forever. Current static reference remains available as explicitly dated/stale.

## Source, licensing and verification
- WFP, Egypt - Food Prices, published by HDX: https://data.humdata.org/dataset/wfp-food-prices-for-egypt
- Public CKAN package_show: https://data.humdata.org/api/3/action/package_show?id=wfp-food-prices-for-egypt
- CKAN documented Action API: https://docs.ckan.org/en/latest/api/
- Metadata confirmed 2026-12-27: organization `wfp`, dataset ID
  `230e991f-3438-4763-8044-e424b5a67bec`, license ID `cc-by-igo`,
  Creative Commons Attribution for Intergovernmental Organisations (CC BY-IGO):
  https://creativecommons.org/licenses/by/3.0/igo/
- Exact resource:
  https://data.humdata.org/dataset/230e991f-3438-4763-8044-e424b5a67bec/resource/561cea27-29af-40b8-bf3f-633c734cecb2/download/wfp_food_prices_egy.csv
- Confirmed resource last_modified 2026-12-06T08:41:37.438078 (metadata time, NOT
  observation date; exact reported seconds fraction may vary). Download 420481 bytes;
  advertised MD5 `c8f13179e7c01bd1800deec7eff3f2c1` matched; calculated SHA256
  `547fabeee30ddd37ae6f6b2ccbb817f00b712c05a2aeaf025a667c4f5bdd9e1a`.
  The file is not bundled. HDX resource uses an ordinary HTTPS 302 to the exact
  AWS Filestore bucket/path, bound to resource ID; permit a single matching redirect
  and never persist the signed URL. Any other host/path/redirect fails.
- Tested actual source: 1112 eligible historical records for literal
  Cairo (national average), latest observation 2026-10-15, 17 exact mapped rows,
  age 73 days on 2026-12-27. **STALE**. No new source output should replace
  the existing reference. 12 tests passed including the actual fetched CSV
  via `WFP_TEST_CSV=/path/to/verified/wfp_food_prices_egy.csv`.
- Attribution in consumer presentation: World Food Programme (WFP), Price Database,
  via Humanitarian Data Exchange (HDX), CC BY 3.0 IGO. Changes: selected literal
  Cairo (national average) EGP actual retail series, latest single date,
  normalized money to piasters; Arabic translation and catalogue navigation hints
  added. No prices invented or extrapolated.

## Coverage and semantics
This country-specific dataset contains multiple historic labels; only the exact
Cairo (national average) market and expected Cairo/Abdin location metadata are
accepted, preserving existing series semantics. National Average historical rows,
forecast, non-EGP and wholesale are not mixed in. The latest date is selected
before mapping; older rows may not silently fill missing current commodities.
Minimum 12 mapped rows, no conflicting latest duplicates, no regression in date or
mapped count; unknown unit for a known commodity fails; novel unknown commodities
are listed as unmapped (not guessed). MD5 from CKAN is checked, SHA256 logged.
 
Actual coverage is 17 commodity observations, not 17 sellers. Rice, eggs,
wheat flour, lentils, onions, tomatoes have catalogue navigation hints only.
No exact current potato quote in latest source. Milk KG is not litres; cotton oil
800 G is not generic oil or litres; dry fava is not cooked drained fava; whole/farm
chicken is not boneless chicken. Do not consume these rows in recipe budgeting,
retailer arithmetic-average estimates, stock or delivery pricing. No retailer
names/stock/basket checkout claims. If the feed is stale, UI must continue to say
market reference and its literal observation date; stale data is never live.

CAPMAS catalogues describe the consumer-price bulletin as monthly; third-party
machine-readable copies have source-specific/other licensing and no verified fresh
daily observations. The official government open-data policy announces a framework,
not an automatic license to every webpage. No CAPMAS ingestion in this branch.

## Optional daily metadata-only probe

For a single sequential daily job, keep private persistent paths (outside Git):
`python3 -B scripts/wfp_daily_check.py --cache /private/wfp-probe-state.json --output /private/wfp-reference.json`.
This is an opt-in executable, not an installed cron or deployment. One UTC-day
attempt is recorded atomically before fetching metadata; failures may retry on
the next UTC day, not in a loop. Use one writer, not concurrent invocations.
Unchanged digest skips the CSV entirely, even when dataset metadata timestamps
change. The initial digest/observation date above were independently verified.
Only a changed well-formed hash triggers the existing validated CSV parser;
a stale observation updates private probe state only, never output. A failed
digest/schema/license/regression leaves the previous output and verified digest
unchanged. A valid newer dated reference uses the existing atomic publication
gate; stale age is recomputed when reporting, not rolled forward from fetch time.
No retailer/planner/market-average integration or production scheduling.
Do not publish the private probe cache. Run deterministic tests with
`python3 -B -m unittest discover -s test -p 'test_wfp*.py' -v`.

### Automated source vs. retained output health

The daily command returns JSON with the latest verified source digest and its
observation date/age, and a separate `publishedReference` object:
`dated_reference`, `stale`, `missing_reference`, or `invalid_reference`.
This is important if the retained file disappears, is damaged, or has older
coverage than the current source. Source age alone never means a reference file
is available. Invalid or missing output is not ranked, priced, or marked live.
A failed source check exits 1 with a machine-readable `source_check_failed`
status and the independently evaluated retained-reference health. No second
network attempt that UTC day. If the already-known digest's output has been lost,
restore the previously verified file or invoke the documented explicit
`wfp_refresh.py` importer after reviewing the source; the daily probe does not
automatically re-download an unchanged digest.

Output must contain the exact supported national-average EGP retail
commodity/unit rows, with unique keys, matching observation date, valid source
provenance shape and a positive integer piaster value. Stored age is never
trusted. Replacing a reference requires keeping every previously published
commodity/unit pair, not merely equal row count. Source-level metadata can
advance while the previous published reference remains unchanged on stale or
failed checks. No other pricing sources, planner logic, cron or deployment
settings are modified. Known official observations remain 2026-10-15
(73 days old on 2026-12-27); no new live request was made in this integration.
