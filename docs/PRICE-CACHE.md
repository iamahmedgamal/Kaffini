# Kaffini price cache / refresh — lane H

Client logic: `src/price-refresh.mjs` (pure, injected fetch/clock/store).
Tests: `test/price-refresh.test.mjs` (21 tests, injected fakes, no network).
Companion to `docs/PRICE-EXTRACTION.md`: extraction produces dated seller
observations; this lane decides how long the client trusts them, when it
refreshes, and what it may claim in the meantime.

## Rules

1. **Manifest-only-on-open** (the Rafeeq pattern). The client checks a tiny
   manifest when the app opens or the user explicitly refreshes
   (`refresh('open' | 'manual')`). Timer/interval/background triggers are
   refused by the module itself — there is no polling path to wire up by
   accident. Repeated opens within 15 minutes reuse the last check;
   concurrent opens coalesce into one check.
2. **Per-seller TTL, then demotion.** Past TTL a price stops competing as
   current: it is shown only as dated last-known («آخر سعر معروف …
   اتأكد من المتجر») and never wins "best price" against a fresh row,
   however cheap it was. TTLs: app/mart sellers (Talabat, Breadfast,
   Rabbit, Noon Minutes, InstaShop) 2 days; Noon Egypt 3; supermarket web
   (Carrefour, Spinneys, Metro, Seoudi, Amazon.eg) 5; flyer sellers
   (Kheir Zaman, BIM, Kazyon) 7, still bounded by each row's `validTo`.
   Unknown sellers default to 5 days.
3. **Stale-while-revalidate.** `serve()` is synchronous: the UI renders
   cached rows immediately with per-seller freshness, then `refresh()`
   revalidates changed/stale sellers in the background and reports
   `revalidating` / `updated` / `failed`. Within 3× TTL rows are `stale`
   (demoted, served, revalidating); beyond that `expired` (demoted
   last-known only). Future-dated or unparseable rows are `unknown` and
   never trusted as fresh.
4. **Offline fallback = last-known with its date.** Offline opens make
   zero network attempts and serve `basis: 'cache-offline'`. A manifest
   failure serves cache and fetches nothing (no fetch-all storm). A seller
   failure or an empty/invalid pack never wipes last-known rows; it only
   sets exponential backoff (1h → 2h → … → 24h cap), which a manifest
   version change overrides for one try.
5. **No fake live claim.** `LIVE_CLAIM_ALLOWED` is `false` and labels
   always carry seller + observed date («سعر ملحوظ 2026-12-27» /
   «آخر سعر معروف 2026-12-17 — اتأكد من المتجر»). No "live / مباشر /
   الآن" wording exists in the module, fresh or not — an extraction is an
   observation on a date, not a shelf price. With no usable row the
   caller keeps the labelled fictional price, as today.

## Manifest shape

Published beside the per-seller price packs; versions are opaque and
compared for equality only:

```json
{ "version": "2026-12-27.1", "generatedAt": "2026-12-27T00:00:00Z",
  "sellers": { "Breadfast": { "version": "bf-1042",
               "updatedAt": "2026-12-27", "rowCount": 18 } } }
```

On open: fetch manifest → `diffManifest` → fetch only sellers whose
version changed, who have no cache entry, or whose entry is past TTL
(`planRefresh`). A seller removed from the manifest is reported in
`removed`; its cache is kept as dated last-known rather than silently
deleted — pruning policy is a product call, not a cache accident.

## Host wiring (not in this lane)

```js
const refresher = createPriceRefresher({
  fetchManifest: () => fetch(MANIFEST_URL).then(r => r.json()),
  fetchSeller: (s) => fetch(packUrl(s)).then(r => r.json()),
  clock: () => Date.now(),
  online: () => navigator.onLine,
  store: { load, save },          // localStorage / native equivalent
});
render(refresher.serve());        // instant, dated, demoted where stale
refresher.refresh('open').then(r => render(r.served));
```

Fetched rows are validated before caching (seller match, ingredient,
positive `priceEgp`, `sourceUrl`, sane `observedAt`); invalid rows are
dropped, and a pack with zero valid rows counts as a failure, not an
update. Pack publishing, URLs and the extraction schedule stay with the
extraction lane; this module only consumes them.
