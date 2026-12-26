// Extracted seller prices (Ahmed 2026-12-27: pull prices indirectly from
// seller websites like trains/SuperJet, no manual ledger).
// Rows come from data/extracted-prices.json: public seller / comparison /
// flyer pages, factual name+price+pack+source+date only.
// A row is NEVER live truth: always show seller + observedAt.
// Stale rows (>30 days old, or past validTo) are demoted, not deleted,
// so the UI can label them «سعر قديم — اتأكد من المتجر / old price».
export const STALE_DAYS = 30;

export function priceFreshness(row, todayIso) {
  const today = Date.parse(todayIso);
  const observed = Date.parse(row?.observedAt);
  if (!Number.isFinite(today) || !Number.isFinite(observed)) return 'unknown';
  if (row.validTo && Date.parse(row.validTo) < today) return 'stale';
  const ageDays = Math.floor((today - observed) / 86400000);
  if (ageDays < 0) return 'unknown';
  return ageDays > STALE_DAYS ? 'stale' : 'fresh';
}

export function usablePrices(prices, todayIso) {
  return (prices ?? []).filter(
    (r) => r && Number.isFinite(r.priceEgp) && r.priceEgp > 0 && r.sourceUrl
      && priceFreshness(r, todayIso) === 'fresh',
  );
}

export function bestExtractedPrice(prices, ingredient, todayIso) {
  const rows = usablePrices(prices, todayIso)
    .filter((r) => r.ingredient === ingredient);
  if (!rows.length) return null; // caller keeps labelled fictional price
  return rows.reduce((a, b) => (b.priceEgp < a.priceEgp ? b : a));
}

export function priceLabel(row, lang = 'ar') {
  if (!row) return lang === 'ar' ? 'سعر افتراضي' : 'Fictional price';
  return lang === 'ar'
    ? `${row.seller} · ${row.observedAt}`
    : `${row.seller} · ${row.observedAt}`;
}
