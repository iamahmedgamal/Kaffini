// Extracted seller prices (Ahmed 2026-12-27: pull prices indirectly from
// seller websites like trains/SuperJet, no manual ledger).
// Rows come from data/extracted-prices.json: public seller / comparison /
// flyer pages, factual name+price+pack+source+date only.
// A row is NEVER live truth: always show seller + observedAt.
// Stale rows (>30 days old, or past validTo) are demoted, not deleted,
// so the UI can label them «سعر قديم — اتأكد من المتجر / old price».
// A flyer whose validFrom is still in the future is 'unknown', never
// fresh: the offer has not started, so its price is not usable today.
// (Aligned with priceRowFreshness in src/price-api-core.mjs.)
export const STALE_DAYS = 30;

// Recorded extraction labels -> recipe-catalog canonical ids. Same
// deliberately small map as price-catalog/price-api-core; distinct
// products (sunflower_oil vs oil, chicken_breast vs chicken) never merge.
export const EXTRACTED_INGREDIENT_ALIASES = Object.freeze({
  cooking_oil: 'oil',
  vegetable_oil: 'oil',
  eggs: 'egg',
  fava_beans: 'fava',
  fava_bean: 'fava',
  ground_meat: 'minced_meat',
});

export function canonicalExtractedIngredient(raw) {
  if (typeof raw !== 'string') return '';
  const token = raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  return Object.hasOwn(EXTRACTED_INGREDIENT_ALIASES, token)
    ? EXTRACTED_INGREDIENT_ALIASES[token] : token;
}

// Strict YYYY-MM-DD calendar date -> UTC ms, or null. Date.parse alone
// would roll 2026-02-30 into March and accept loose formats.
function strictDayMs(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(ms);
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1
    && d.getUTCDate() === Number(m[3]) ? ms : null;
}

export function priceFreshness(row, todayIso) {
  const today = strictDayMs(todayIso);
  const observed = strictDayMs(row?.observedAt);
  if (today === null || observed === null) return 'unknown';
  const validTo = row.validTo == null ? null : strictDayMs(row.validTo);
  const validFrom = row.validFrom == null ? null : strictDayMs(row.validFrom);
  if ((row.validTo != null && validTo === null)
    || (row.validFrom != null && validFrom === null)) return 'unknown';
  if (validFrom !== null && validFrom > today) return 'unknown';
  if (validTo !== null && validTo < today) return 'stale';
  const ageDays = Math.floor((today - observed) / 86400000);
  if (ageDays < 0) return 'unknown';
  return ageDays > STALE_DAYS ? 'stale' : 'fresh';
}

export function usablePrices(prices, todayIso) {
  return (prices ?? []).filter(
    (r) => r && Number.isFinite(r.priceEgp) && r.priceEgp > 0
      && typeof r.seller === 'string' && r.seller.trim()
      && typeof r.sourceUrl === 'string' && /^https:\/\//i.test(r.sourceUrl)
      && priceFreshness(r, todayIso) === 'fresh',
  );
}

// Cheapest fresh *pack* price for a canonical ingredient. Pack sizes
// differ, so this is a label-grade lookup only; basket maths must go
// through src/price-catalog.mjs unit normalisation. Returns null when
// nothing fresh exists — caller keeps the labelled fictional price.
export function bestExtractedPrice(prices, ingredient, todayIso) {
  const wanted = canonicalExtractedIngredient(ingredient);
  if (!wanted) return null;
  const rows = usablePrices(prices, todayIso)
    .filter((r) => canonicalExtractedIngredient(r.ingredient) === wanted);
  if (!rows.length) return null;
  return rows.reduce((a, b) => (b.priceEgp < a.priceEgp ? b : a));
}

export function priceLabel(row, lang = 'ar') {
  if (!row) return lang === 'ar' ? 'سعر افتراضي' : 'Fictional price';
  return lang === 'ar'
    ? `${row.seller} · ${row.observedAt}`
    : `${row.seller} · ${row.observedAt}`;
}
