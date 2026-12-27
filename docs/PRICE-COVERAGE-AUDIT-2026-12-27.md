# Kaffini prices/automation audit — 2026-12-27 (lane: prices)

Base: `main ea32738`. Live checks were read-only GETs at an ordinary
rate against the deployed Worker; no seller page was fetched for this
audit, no price was invented, nothing was pushed or deployed from
this lane. Reproduce the local half any time:

```sh
node scripts/price-coverage.mjs --today 2026-12-27
node scripts/price-coverage.mjs --today 2026-12-27 --json
```

## Live API evidence (2026-12-27 ~01:38 UTC)

`https://kaffini-prices.ahmedgamalhq.workers.dev`

- `GET /api/health` → 200, `ok:true`, `dataSource:"kv"`,
  `generatedAt:"2026-12-27"`, `datasetVersion:"7c515bb0c3f2ef93"`,
  counts **total 291 · fresh 213 · stale 78 · unknown 0 · rejected 0**,
  `priceRefresh:{enabled:true, cron:"17 4 * * 1,4", kvBound:true}`
  (the pre-audit schedule; see cron finding below).
- `GET /api/prices/manifest` → 200, same version/counts, 23 sellers,
  **48 ingredient labels** for 45 canonical ingredients (label drift,
  below). Sellers with zero fresh rows: Amazon.eg and seven Talabat
  grocers (Ahl El Karm, El Rifai Madinaty, Golden Koko, Kassed Karim,
  Khatwa Aziza Market, Mafaza Foods, Makka Markets).
- `GET /api/prices?ingredient=rice&limit=3` → 21 matched, fresh rows
  carry seller + pack + `observedAt` + `sourceUrl` (e.g. Metro Market
  Egypt 25 EGP/1 Kg, 2026-12-22; Carrefour Egypt 26.5/1kg, 2026-12-26).
- **Alias bug (fixed in this lane, not yet deployed):**
  `ingredient=fava` → **0** while `fava_beans` → 3 of the 10 fava
  rows (7 more recorded as `fava beans`); `egg` → **0** vs `eggs` →
  12; `oil` → 22 vs `cooking_oil` → 2; `minced_meat` → 3 vs
  `minced meat` → 8. Catalog ids returned nothing for three staples.
  Fix: both sides canonicalise through the small alias map in
  `src/price-api-core.mjs`; rows keep their recorded label and gain
  `canonicalIngredient`; the manifest groups canonically with
  `rawLabels` visible. Distinct products never merge
  (`sunflower_oil` ≠ `oil`, `chicken_breast` ≠ `chicken`).
- `ingredient=turmeric` → 0, `bulgur` → 0, `banana` → 0: honest
  empties. `tea` → 12 (extracted-only, no catalog slot).

## Coverage (recorded dataset, as of 2026-12-27)

- Catalog **44/46** ingredients have extracted rows and a fresh row.
  Missing: **bulgur, turmeric** — fictional price stands, no price
  invented. Next reviewed extraction targets (taxonomy seller-search
  terms; form traps in `data/ingredient-taxonomy.json`):
  turmeric = plain ground turmeric (not curry mix), bulgur = dry
  wheat bulgur (not freekeh/couscous).
- **27 catalog ingredients are thin** (exactly one fresh seller):
  red_lentils, chickpeas, carrot, garlic, cumin, lemon, cucumber,
  pepper, eggplant, zucchini, molokhia, okra, white_beans, yogurt,
  tahini, parsley, tuna, spinach, cauliflower, green_beans, peas,
  sweet_potato, cilantro, vinegar, tomato_paste, black_pepper,
  coriander_ground. One block/layout change each and they fall back
  to fictional. Most arrived via Carrefour/Spinneys lane-C rows, so
  a second seller per ingredient is the highest-value extraction.
- Expansion staples (taxonomy tier 0/1, no catalog slot): tea
  (12 rows already), banana, orange, fino_bread, chicken_breast,
  chicken_thigh, whole_chicken, butter, ghee, sunflower_oil,
  corn_oil — all 0 rows. `scripts/price-coverage.mjs` prints their
  AR/EN seller-search terms and exclusions; adding prices still
  needs a reviewed public-page extraction with seller + sourceUrl +
  observedAt per row. Chicken cuts and named oils must stay distinct
  from generic `chicken`/`oil` rows.

## Cron readiness — the blocking finding

The deployed schedule (`17 4 * * 1,4`, max 10 pages/seller) plans
**114 page fetches + ~20 robots.txt = ~134 subrequests** in one
invocation (152 unique recorded URLs; 7 social never fetched).
Cloudflare Workers Free allows **50 subrequests per invocation**
(and 10 ms CPU). The first real cron run would therefore die
mid-pass, and the old fetch policy would retry the platform's
"too many subrequests" error as a transient network failure,
burning what budget remained. Sellers late in dataset order
(Talabat grocers) and pages past each seller's first 10 URLs
(Carrefour has 33) would starve every run.

Fixes in this lane (code + config, **not deployed**):

1. **Fetch budget** in `createFetchPolicy`: every raw fetch
   (robots, pages, redirects, retries) counts against
   `maxSubrequests`; exhaustion stops cleanly with
   `BudgetExhaustedError`, remaining sellers are recorded
   `skipped`, health reports `budgetExhausted/subrequestsUsed`.
   Worker default 40/slice (env `PRICE_REFRESH_MAX_SUBREQUESTS`,
   bounded 1..45), leaving headroom for the cache-warm fetch.
2. **Sliced schedule**: one trigger, Mon+Thu
   `17 4,10,16,22 * * 1,4` (4 slices/day, 8/week, still 1 of the
   account's 5 free triggers), max 6 pages/seller/slice.
3. **Oldest-first ordering** of sellers and pages, so each slice
   spends its budget on the stalest rows and refreshed rows rotate
   to the back — no permanent tail starvation.
4. Refresh-pass estimate (`price-coverage`): 139 fetchable URLs
   + 18 robots = ≥157 subrequests → ≥4 slices at 40/slice; the
   8 scheduled slices/week cover a full pass with room for
   retries/redirects and per-slice robots re-fetches. Ordinary
   rate is preserved: sequential, 1.5 s per-host delay, ≤6
   pages/seller/slice, 6 h between slices, stop-on-block.

Still unproven until deploy + first runs: actual structured-match
rate per seller (aggregator/flyer pages mostly carry no JSON-LD, so
many rows will no-match and stale-demote — health now counts
`sellersNoMatch` instead of calling that `ok`), Workers CPU per
slice, and KV health after a real slice.

## Extractor honesty fixes

- **Explicit EGP only.** JSON-LD/meta/microdata prices without a
  currency were accepted as EGP by assumption; now rejected
  (missing currency = unknown money).
- **No AggregateOffer `lowPrice`** (cheapest variant ≠ this
  product), no out-of-stock/sold-out/discontinued/preorder offers,
  strict amount parsing (`45 - 60`, `-45` rejected, never mangled).
- **Pack-aware matching**: stated sizes (incl. Arabic جم/مل/كيلو)
  must not conflict — "Rice 5 kg" no longer refreshes the 1 kg row
  just because the words match; equally-good candidates at
  different prices are ambiguous and refresh nothing.
- **Stop-on-block includes robots.txt**: 401/403/429/captcha there
  stops the host instead of being read as "no robots file, proceed".
- **Expired flyer rows are never refreshed** from their old flyer
  page (that resurrected an expired offer as fresh with the window
  cleared); pages whose rows are all outside their window are not
  fetched at all (`rowsSkippedWindow` in health).
- **Freshness alignment**: future `validFrom` and impossible dates
  are `unknown` in `price-extract.mjs`, matching the API core;
  `bestExtractedPrice` canonicalises aliases.
- Body reads are streaming-capped at 2 MB instead of buffering the
  whole page before slicing (Worker memory/CPU).

## Blockers / next steps (coordinator/Ahmed)

1. Deploy is required for every fix above to reach the live API and
   cron — this lane deliberately did not push/deploy. After deploy,
   verify `GET /api/health` shows the sliced cron + budget fields,
   `ingredient=fava|egg` return rows, and watch the first slice's
   KV health (`price-refresh-health.json`, `last-cron.json`).
2. First real cron match rate is unknown; if `sellersNoMatch`
   dominates, the honest outcome is stale demotion + coordinator
   re-extraction, not looser matching.
3. Turmeric/bulgur + second sellers for the 27 thin ingredients +
   tier-1 staples need a reviewed public-page extraction round
   (public pages only, ordinary rate, stop-on-block) — search terms
   are in the coverage report; no target URL is guessed here.
4. GitHub workflow remains absent (integration 403); the Cloudflare
   cron is the one scheduler, now sliced to fit the free plan.
