// Shared pure core for the Kaffini price API (lane J).
//
// One implementation, three consumers: the Cloudflare Worker
// (worker/index.mjs), the app client (src/price-api-client.mjs) and the
// tests (test/price-api.test.mjs). No I/O, no fetch, no clock of its own:
// every function takes its data and its "as of" date as arguments, so the
// same input always produces byte-identical output (deterministic
// fallback, stable ETags, reproducible tests).
//
// Provenance rules (same as src/price-extract.mjs and
// docs/PRICE-EXTRACTION.md, never weakened here):
//   - A price is NEVER invented. Rows without a seller, a positive price,
//     an http(s) source URL and an observed date are rejected, not fixed.
//   - Every row that leaves this module still carries seller + sourceUrl
//     + observedAt, plus a freshness verdict. There is no code path that
//     strips source/date or presents a snapshot as live truth.
//   - Stale demotion: a row older than STALE_DAYS (30, aligned with
//     price-extract.mjs), or past its flyer validTo, is demoted below
//     every fresh row and labelled stale. It is not deleted (the UI may
//     show it as «سعر قديم — اتأكد من المتجر») unless the caller passes
//     includeStale:false. Future-dated rows are 'unknown' and demoted
//     the same way: an impossible date is not fresh evidence.

export const PRICE_API_SCHEMA = 'kaffini-price-api-1';
export const PRICE_API_STALE_DAYS = 30;

// Cache policy (seconds). Prices change when the extraction coordinator
// regenerates data/extracted-prices.json, not minute-to-minute, so a
// 1-hour shared-cache TTL with a day of stale-while-revalidate is honest
// and keeps the Worker well inside the Cloudflare free tier. The
// manifest is the cheap "did anything change?" probe, so it revalidates
// faster. Health is never cached: it must reflect the isolate answering.
export const PRICE_API_CACHE = Object.freeze({
  prices: Object.freeze({maxAge: 300, sMaxAge: 3600, staleWhileRevalidate: 86400, staleIfError: 86400}),
  manifest: Object.freeze({maxAge: 60, sMaxAge: 300, staleWhileRevalidate: 3600, staleIfError: 3600}),
  health: Object.freeze({maxAge: 0, sMaxAge: 0, staleWhileRevalidate: 0, staleIfError: 0}),
});

export const PRICE_API_DEFAULT_LIMIT = 500;
export const PRICE_API_MAX_LIMIT = 1000;

const DAY_MS = 86_400_000;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v, max = 300) => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim();
  return t && t.length <= max ? t : null;
};

// Strict calendar date 'YYYY-MM-DD' (2026-02-30 is rejected, not rolled
// over). Returns UTC ms of that day, or null.
export function priceApiDateMs(v) {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d
    ? ms : null;
}

export const priceApiDateStr = (ms) => new Date(ms).toISOString().slice(0, 10);

// Evidence URL: http(s) only, no embedded credentials, bounded length.
function evidenceUrl(v) {
  if (typeof v !== 'string' || v.length > 2000) return null;
  let u;
  try { u = new URL(v.trim()); } catch { return null; }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return null;
  return u.href;
}

// cyrb53: small deterministic string hash. Used for datasetVersion and
// ETags only (change detection), never for security.
export function priceApiHash(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

// Validate + normalize one extracted-price row. Returns the row with only
// known fields (unknown fields, __proto__ & friends, are dropped) or
// null. Nothing is repaired or invented: a bad row is a rejected row.
export function normalizePriceRow(raw) {
  if (!isObj(raw)) return null;
  const seller = text(raw.seller, 120);
  const ingredient = text(raw.ingredient, 100);
  // Bounded money: an unbounded finite price (1e308) would poison sorting
  // (subtraction -> Infinity) and every downstream piasters conversion.
  // 1,000,000 EGP/pack is far above any grocery pack; sub-piaster
  // precision is extraction noise, not a price.
  const priceEgp = typeof raw.priceEgp === 'number' && Number.isFinite(raw.priceEgp)
    && raw.priceEgp > 0 && raw.priceEgp <= 1_000_000
    && Math.abs(raw.priceEgp * 100 - Math.round(raw.priceEgp * 100)) < 1e-6
    ? raw.priceEgp : null;
  const sourceUrl = evidenceUrl(raw.sourceUrl);
  const observedAt = priceApiDateMs(raw.observedAt) === null ? null : raw.observedAt.trim();
  if (!seller || !ingredient || priceEgp === null || !sourceUrl || !observedAt) return null;
  const optDate = (v) => (v == null ? null : (priceApiDateMs(v) === null ? undefined : v.trim()));
  const validFrom = optDate(raw.validFrom);
  const validTo = optDate(raw.validTo);
  const extractedAt = optDate(raw.extractedAt);
  if (validFrom === undefined || validTo === undefined || extractedAt === undefined) return null;
  if (validFrom && validTo && validFrom > validTo) return null;
  return Object.freeze({
    seller,
    ingredient,
    productName: text(raw.productName, 300) ?? '',
    priceEgp,
    pack: text(raw.pack, 60) ?? '',
    sourceUrl,
    sourceType: text(raw.sourceType, 60) ?? 'unknown',
    observedAt,
    validFrom,
    validTo,
    note: text(raw.note, 300) ?? '',
    extractedAt,
  });
}

const rowKey = (r) => [r.ingredient, r.seller, r.productName, r.priceEgp, r.pack,
  r.sourceUrl, r.observedAt].join('\u0000');

// Canonical row order for storage/hashing: ingredient, seller, newest
// observation first, then price, then name/URL. Total order, so two runs
// over the same dataset agree exactly.
function canonicalCmp(a, b) {
  if (a.ingredient !== b.ingredient) return a.ingredient < b.ingredient ? -1 : 1;
  if (a.seller !== b.seller) return a.seller < b.seller ? -1 : 1;
  if (a.observedAt !== b.observedAt) return a.observedAt > b.observedAt ? -1 : 1;
  if (a.priceEgp !== b.priceEgp) return a.priceEgp - b.priceEgp;
  const ka = a.productName + '\u0000' + a.sourceUrl;
  const kb = b.productName + '\u0000' + b.sourceUrl;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

// Normalize a whole dataset: the bundled data/extracted-prices.json shape
// ({generatedAt, method, counts, prices:[...]}) or a bare row array (the
// KV/R2 override may store either). Invalid rows are counted in
// `rejected`, exact duplicates removed, the rest canonically sorted.
// datasetVersion hashes the canonical rows only, so it changes iff a
// served price changes.
export function normalizePriceDataset(raw) {
  const list = Array.isArray(raw) ? raw : (isObj(raw) && Array.isArray(raw.prices) ? raw.prices : null);
  if (list === null) {
    return Object.freeze({
      ok: false, generatedAt: null, method: null,
      prices: Object.freeze([]), rejected: 0, datasetVersion: priceApiHash('[]'),
    });
  }
  const seen = new Set();
  const prices = [];
  let rejected = 0;
  for (const rawRow of list) {
    const row = normalizePriceRow(rawRow);
    if (!row) { rejected += 1; continue; }
    const key = rowKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    prices.push(row);
  }
  prices.sort(canonicalCmp);
  const generatedAt = isObj(raw) && priceApiDateMs(raw.generatedAt) !== null
    ? raw.generatedAt.trim() : null;
  return Object.freeze({
    ok: true,
    generatedAt,
    method: isObj(raw) ? text(raw.method, 1000) : null,
    prices: Object.freeze(prices),
    rejected,
    datasetVersion: priceApiHash(JSON.stringify(prices)),
  });
}

// Freshness verdict for one row as of a date ('YYYY-MM-DD').
// fresh: observed within STALE_DAYS and inside any flyer window.
// stale: older than that, or past validTo. unknown: future-dated or a
// bad as-of date. stale + unknown are both demoted.
export function priceRowFreshness(row, asOf) {
  const asOfMs = priceApiDateMs(asOf);
  const observedMs = priceApiDateMs(row?.observedAt);
  if (asOfMs === null || observedMs === null) return {freshness: 'unknown', ageDays: null, demoted: true};
  const ageDays = Math.round((asOfMs - observedMs) / DAY_MS);
  if (ageDays < 0) return {freshness: 'unknown', ageDays, demoted: true};
  if (row.validTo && priceApiDateMs(row.validTo) < asOfMs) {
    return {freshness: 'stale', ageDays, demoted: true};
  }
  if (row.validFrom && priceApiDateMs(row.validFrom) > asOfMs) {
    return {freshness: 'unknown', ageDays, demoted: true};
  }
  const stale = ageDays > PRICE_API_STALE_DAYS;
  return {freshness: stale ? 'stale' : 'fresh', ageDays, demoted: stale};
}

// Row as served: original provenance fields untouched, plus the verdict
// and a ready-to-render source+date label in both languages. The label
// always names the seller and the observed date; stale rows say so.
export function annotatePriceRow(row, asOf) {
  const {freshness, ageDays, demoted} = priceRowFreshness(row, asOf);
  const staleAr = freshness === 'stale' ? ` · سعر قديم (${ageDays} يوم) — اتأكد من المتجر`
    : freshness === 'unknown' ? ' · تاريخه مش مؤكد — اتأكد من المتجر' : '';
  const staleEn = freshness === 'stale' ? ` · old price (${ageDays} days) — check with the store`
    : freshness === 'unknown' ? ' · date unconfirmed — check with the store' : '';
  return {
    ...row,
    canonicalIngredient: canonicalPriceIngredient(row.ingredient),
    freshness,
    ageDays,
    demoted,
    sourceLabel: {
      ar: `${row.seller} · ${row.observedAt}${staleAr}`,
      en: `${row.seller} · ${row.observedAt}${staleEn}`,
    },
  };
}

// Ingredient ids are snake_case in the recipe catalog ('fava', 'egg',
// 'oil', 'minced_meat'), but extraction rows carry the label each seller
// lane recorded ('fava beans', 'eggs', 'cooking_oil', 'minced meat').
// Both sides of a query are canonicalised through this deliberately
// small alias map (same map as src/price-catalog.mjs) so
// ?ingredient=fava finds every fava row instead of none. Distinct
// products are NEVER merged: sunflower_oil/corn_oil stay distinct from
// generic oil, chicken_breast from chicken. The row's own recorded
// `ingredient` label is still served verbatim; the canonical id rides
// alongside as `canonicalIngredient`.
export const PRICE_INGREDIENT_ALIASES = Object.freeze({
  cooking_oil: 'oil',
  vegetable_oil: 'oil',
  eggs: 'egg',
  fava_beans: 'fava',
  fava_bean: 'fava',
  ground_meat: 'minced_meat',
});

export function canonicalPriceIngredient(v) {
  if (typeof v !== 'string') return '';
  const token = v.trim().toLowerCase().replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  return Object.hasOwn(PRICE_INGREDIENT_ALIASES, token)
    ? PRICE_INGREDIENT_ALIASES[token] : token;
}

// Backwards-compatible name: a query is canonicalised, not just
// snake_cased, so 'Fava Beans', 'fava-beans' and 'fava' all agree.
export const normalizeIngredientQuery = canonicalPriceIngredient;

// Seller filter is a case-insensitive substring match, so 'carrefour'
// matches 'Carrefour Egypt' and 'talabat' matches every Talabat variant
// seller string in the dataset. It never widens beyond a substring.
const sellerMatches = (seller, query) => !query
  || seller.toLowerCase().includes(query.trim().toLowerCase());

// Query a normalized dataset. Result order is the demotion contract:
// fresh rows first, then stale/unknown; inside a tier, cheapest pack
// price first (pack sizes differ — the pack field travels with the row
// and the API never claims a unit-normalized "best"), then seller,
// newest observation, name, URL. Fully deterministic.
export function queryPrices(dataset, opts = {}) {
  const asOf = priceApiDateMs(opts.asOf) !== null ? opts.asOf : priceApiDateStr(Date.now());
  const ingredient = normalizeIngredientQuery(opts.ingredient ?? '');
  const seller = typeof opts.seller === 'string' ? opts.seller.trim() : '';
  const includeStale = opts.includeStale !== false;
  const limit = Number.isSafeInteger(opts.limit) && opts.limit > 0
    ? Math.min(opts.limit, PRICE_API_MAX_LIMIT) : PRICE_API_DEFAULT_LIMIT;
  const matched = (dataset?.prices ?? [])
    .filter((r) => (!ingredient || canonicalPriceIngredient(r.ingredient) === ingredient)
      && sellerMatches(r.seller, seller))
    .map((r) => annotatePriceRow(r, asOf))
    .filter((r) => includeStale || r.freshness === 'fresh');
  matched.sort((a, b) => {
    const tier = (r) => (r.freshness === 'fresh' ? 0 : 1);
    if (tier(a) !== tier(b)) return tier(a) - tier(b);
    if (a.canonicalIngredient !== b.canonicalIngredient) {
      return a.canonicalIngredient < b.canonicalIngredient ? -1 : 1;
    }
    if (a.priceEgp !== b.priceEgp) return a.priceEgp - b.priceEgp;
    if (a.seller !== b.seller) return a.seller < b.seller ? -1 : 1;
    if (a.observedAt !== b.observedAt) return a.observedAt > b.observedAt ? -1 : 1;
    const ka = a.productName + '\u0000' + a.sourceUrl;
    const kb = b.productName + '\u0000' + b.sourceUrl;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  return {
    asOf,
    filters: {ingredient: ingredient || null, seller: seller || null, includeStale, limit},
    totalMatched: matched.length,
    prices: matched.slice(0, limit),
  };
}

// Manifest: what the dataset is, without the rows. The app polls this
// (cheap, short TTL) and only refetches /api/prices when
// datasetVersion changes. Counts are computed as of the given date, so
// fresh/stale split moves with time even when the dataset does not.
export function buildPriceManifest(dataset, opts = {}) {
  const asOf = priceApiDateMs(opts.asOf) !== null ? opts.asOf : priceApiDateStr(Date.now());
  const counts = {total: 0, fresh: 0, stale: 0, unknown: 0, rejected: dataset?.rejected ?? 0};
  const bySeller = new Map();
  const byIngredient = new Map();
  for (const row of dataset?.prices ?? []) {
    const {freshness} = priceRowFreshness(row, asOf);
    counts.total += 1;
    counts[freshness] += 1;
    // Ingredients group by canonical id (fava, not 'fava beans' +
    // fava_beans as two phantom ingredients); the raw recorded labels
    // stay visible on the entry so nothing is silently renamed.
    for (const [map, key] of [[bySeller, row.seller],
      [byIngredient, canonicalPriceIngredient(row.ingredient)]]) {
      const entry = map.get(key) ?? {
        name: key, rows: 0, fresh: 0, stale: 0, unknown: 0,
        latestObservedAt: row.observedAt, oldestObservedAt: row.observedAt,
        ...(map === byIngredient ? {rawLabels: []} : {}),
      };
      entry.rows += 1;
      entry[freshness] += 1;
      if (row.observedAt > entry.latestObservedAt) entry.latestObservedAt = row.observedAt;
      if (row.observedAt < entry.oldestObservedAt) entry.oldestObservedAt = row.observedAt;
      if (entry.rawLabels && !entry.rawLabels.includes(row.ingredient)) {
        entry.rawLabels.push(row.ingredient);
        entry.rawLabels.sort();
      }
      map.set(key, entry);
    }
  }
  const sorted = (map) => [...map.values()]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {
    schema: PRICE_API_SCHEMA,
    asOf,
    generatedAt: dataset?.generatedAt ?? null,
    datasetVersion: dataset?.datasetVersion ?? priceApiHash('[]'),
    staleAfterDays: PRICE_API_STALE_DAYS,
    counts,
    sellers: sorted(bySeller),
    ingredients: sorted(byIngredient),
    cache: PRICE_API_CACHE,
    endpoints: ['/api/health', '/api/prices', '/api/prices/manifest', 'POST /api/ai'],
    note: 'Extracted snapshots, not live shelf prices. Always show seller + observedAt; '
      + 'stale rows are demoted, never presented as current. No price is invented: '
      + 'where no extracted row exists the app keeps its labelled fictional price.',
  };
}

// Cache-Control header value for a route kind, with an optional bounded
// s-maxage override (env PRICE_CACHE_TTL_SECONDS on the Worker).
export function priceCacheControl(kind, sMaxAgeOverride) {
  const policy = PRICE_API_CACHE[kind] ?? PRICE_API_CACHE.prices;
  if (kind === 'health') return 'no-store';
  const sMaxAge = Number.isSafeInteger(sMaxAgeOverride) && sMaxAgeOverride >= 0
    && sMaxAgeOverride <= 86400 ? sMaxAgeOverride : policy.sMaxAge;
  return `public, max-age=${policy.maxAge}, s-maxage=${sMaxAge}, `
    + `stale-while-revalidate=${policy.staleWhileRevalidate}, `
    + `stale-if-error=${policy.staleIfError}`;
}

// Strong ETag over the exact response body bytes: same body, same tag,
// across isolates and across the bundled fallback.
export const priceEtag = (bodyText) => `"${priceApiHash(bodyText)}"`;
