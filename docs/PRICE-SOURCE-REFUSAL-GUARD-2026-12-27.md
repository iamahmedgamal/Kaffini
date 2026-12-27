# Kaffini automatic price refresh: persistent refusal guard (review-only)

Base fd994c1e: existing refresh cron used a per-invocation `blockedHosts` set. A blocked seller/host could therefore be touched again on the next 6-hour cron slice; prior KV health was written but never read for refusal eligibility. This adds a fail-closed, persisted `blockGuard` to the existing `price-refresh-health.json` key: no new provider, request, cron trigger, dataset, secret, paid resource, or public write path. Hard HTTP 401/403 and interactive challenge pages require explicit owner/source review before controlled clearance; HTTP 429 without a challenge defers at least 24 hours and never shortens a valid Retry-After. Exact seller and host held before network, including redirected host and same-slice shared host. A prior host hold stops the seller instead of walking alternate URLs. A still-active hold is not reclassified as a new refusal or used to prolong an ordinary rate-limit. Legacy health blocked seller entries are conservatively migrated. Missing KV binding, failed or malformed guard read stops seller refresh, preserves previous health and prices; bundled prices remain dated, no fake current data. Health is written before the result dataset. If KV persistence fails, no new dataset write is attempted. KV is eventually consistent, so this is a defense for the existing sequential six-hour cron, not a cross-isolate atomic lock or permission to retry a source that explicitly refused. Do not enable new crawling or clear a hard hold without separate source permission/review.

Public health gives policy mode; actual internal cron health/last-cron has held/blocked and degraded counters, actual latest observation dates remain unchanged. No new public health scans, no change to client estimate/checkout eligibility. Existing WFP market reference remains dated/non-checkout.

## Actual source discovery (2026-12-27)
- Egyptian Ministry of Agriculture Economic Affairs Sector [daily crop prices](https://agri.gov.eg/databases/83): HTTP 200; [robots](https://agri.gov.eg/robots.txt) HTTP 200, empty Disallow. Normal browser interaction: public group vegetables, crop tomato, table explicitly separates Obour wholesale and national retail sample. But current default dates Sep 19, 2020 – May 27, 2021; date picker opened to historical months (no quick current-date control); initial table contained no observations. No verified current quote, permission/license or documented public data API. Do not invent values, call private endpoints, or schedule harvesting based on this discovery. It is a link for manual reference only.
- [Cairo Governorate describes daily Obour wholesale prices](https://www.cairo.gov.eg/ar/governorate-entities/projects/obour-market/services/); wholesale is not named retailer checkout or consumer package stock. [Official IDSC Price Radar app](https://play.google.com/store/apps/details?id=commodities.idsc.gov.eg) crowdsources location-specific prices; no public reusable feed confirmed. WFP existing importer independently verified latest October 15, 2026, stale. Prior blocked Kaffini live endpoint was not retried.

All tests use synthetic injected HTTP/KV; no live retailer request in test/build, no release/deployment. Existing scripts, prices and worker bindings unchanged except refusal safety and explicit health policy. For a real current price, prefer dated authorized local receipt or named seller's explicit lawful feed, verify area/unit/stated currency/date, keep aggregate references distinct. Do not treat empty/stale observations as zero or fabricate price.

## Strict pack-equivalence follow-up (review only)

The previous structured-price matcher allowed missing quantity, mass vs volume,
a 2% difference (e.g. 990 g vs 1 kg), promotional multi-packs and mixed
denominators through the name-token gate. These can refresh the recorded
price/date even when the page's price is for a different pack. Automatic
refresh now requires explicit matching dimensions and exact normalized base
quantities on both sides: 1 kg = 1000 g, not 990 g or 1 L. Distinct ranges,
multi-packs, bonuses, slash denominations, malformed numeric quantities and
ambiguous same-dimension sizes are rejected for automatic replacement.
Catalog display still supports historical complex packs; this is a conservative
refresh-only gate and leaves their last verified observation dates unchanged.
A metadata-only simulation using the current 291 recorded product names as
candidate structured titles passes 129 and rejects 162 pending explicit
quantity evidence. This is not live coverage and no sources were fetched.
Existing refusal/rate-limit controls and planner eligibility are unchanged.

A newly checked openly licensed source, Open Food Facts Open Prices
([data and ODbL terms](https://openfoodfacts.github.io/open-prices/guides/data/)),
does have documented public API endpoints. On 2026-12-27 the public
country-count endpoint returned Egypt 5 locations, 7 observations; the
documented country+EGP filter returned 5 observations, none both current
and matching core cooking staples. The only December observation was
a non-food item. No ingestion or automatic fetching enabled. If coverage
improves later, keep the ODbL-attributed derivative separate from other
price data and validate exact pack, locality, source date and category;
a receipt observation is not stock or checkout availability.
