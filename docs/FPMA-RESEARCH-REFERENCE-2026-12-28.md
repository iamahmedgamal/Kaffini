# Egypt FPMA research adapter — review only, no deployment

## 28 December 2026 source checks
The Ministry of Agriculture public daily crop form (`https://agri.gov.eg/databases/83`) publicly returned separate Obour wholesale and representative national retail EGP/kg rows for the default September 2020–May 2021 tomato range, but an equivalent public date query for 21–28 December 2026 returned no rows. No current observations are imported from this source. The Cairo government links the Obour daily **wholesale** bulletin; direct requests were not available from the tested execution path, and wholesale is not retail in any event. The Agriprice portal was likewise not accessible on the checked paths. No workaround or login attempted.

The official Open Prices API (ODbL) was accessible, but Egypt's coverage endpoint returned only 7 price observations across 5 locations (Giza, Farouqia, Cairo, Mansoura). The data is not broad enough to compute an Egyptian household's grocery basket. [Provider coverage endpoint](https://prices.openfoodfacts.org/api/v1/locations/osm/countries/eg/cities); [license and exports](https://openfoodfacts.github.io/open-prices/guides/data/).

The official [FAO FPMA Egypt series list](https://fpma.fao.org/giews/v4/global/price_module/api/v1/FpmaSerieDomestic/?iso3_country_code=EGY&limit=30) responded HTTP 200 and returned 16 Egypt CAPMAS source series; 13 had actual monthly records in October 2026. These are nationwide **urban-market averages**, not a seller's shelf price, inventory, geographic quote, package match, or daily updated price. The original publisher is CAPMAS; the public FPMA metadata confirms monthly dates and literal EGP units.

The 13 October commodities are sugar (kg), wheat grain (kg), packaged rice (kg), onions (kg), fresh milk (litre), unpackaged rice (kg), slaughtered chicken (**one unit, NOT kg**), wheat flour (kg), potatoes (kg), tomatoes (kg), beef (kg), small bananas (kg), and medium eggs (one unit). Older series: cottonseed oil October 2022, oranges (navel) April 2025, tilapia April 2022. These older series are not fetched by the current probe.

October 2026 is 58 days after the month end at 28 Dec; all 13 observations are stale against the existing 30-day freshness window and may not be described as recent or live.

## Rights and release gate
[FAO statistical database terms](https://www.fao.org/contact-us/terms/db-terms-of-use/en/) list FPMA under the corporate database policy, default CC BY 4.0 with attribution and use restrictions. They also explicitly require determining third-party provider restrictions and prohibit promotional or endorsement-related usage. Here CAPMAS is the original provider. Its series-specific reuse rights have not been independently confirmed. Keep this **research-only**, do not redistribute real price values or enable consumer features while that remains unresolved. No API credential, billing, outreach, or source data dump added to this public repository. Synthetic tests use fictional values solely to verify behavior.

## Code and tests
`src/fpma-reference.mjs` isolates the strict metadata/reference parser. Unknown geography, source, currency, unit or product variants, malformed/partial catalog, invalid/duplicate/future dates/prices, mismatched metadata latest point and changed conversion factors cause fail-closed outcomes. It records the observation month and month-end, not a fabricated daily date. Both dated and stale output always carry `referenceOnly: true`, `checkoutEligible: false`, `plannerEligible: false`, and `rightsStatus: third_party_rights_pending`. No matching by commodity similarity, no whole chicken→kg, no litre→kg, no national→particular-store conversion.

Optional one-off private metadata/sample review, no scheduling, cache, deploy or persistence:
```sh
node scripts/fpma_research_check.mjs --research-only
node --test test/fpma-reference.test.mjs
```
Only if needed for private research, `--include-private-values` adds literal piasters to stdout, not to app files. Never commit such output. The standard probe prints only coverage/date/unit/freshness and rejects non-JSON. Do not configure it in deployed Workers/cron or connect to price-book or meal solver. No production change or new price rows.

No store prices from this source count toward verified fresh seller coverage. A sustainable free solution remains opt-in user-entered receipts/local observations with consent, exact product/pack, date, city and confidence, plus compliant public sources when verified.
