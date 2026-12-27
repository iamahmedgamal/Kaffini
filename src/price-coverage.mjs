// Kaffini price-coverage audit — pure, no network.
//
// Answers, from the recorded dataset + ingredient taxonomy alone:
//   - which catalog ingredients have fresh extracted prices, from how
//     many sellers, and which are missing/thin (turmeric, bulgur, and
//     the single-seller long tail);
//   - which taxonomy expansion staples (tier 0/1) have no extracted
//     row yet, with the seller-search terms a reviewed extraction
//     would use — terms only, never invented prices or URLs;
//   - how big one refresh pass really is (unique recorded URLs,
//     social-host URLs that are never fetched, expired flyer-window
//     rows that must not be refreshed from their old page) and how
//     many budgeted cron slices it needs at the Workers Free
//     subrequest cap.
// Canonicalisation matches price-api-core/price-catalog: recorded
// labels ('fava beans', 'eggs', 'cooking_oil') group under catalog
// ids ('fava', 'egg', 'oil'); distinct products never merge.

import { canonicalPriceIngredient, priceRowFreshness } from './price-api-core.mjs';

export const COVERAGE_SKIPPED_HOSTS = new Set([
  'facebook.com', 'www.facebook.com', 'm.facebook.com',
  'instagram.com', 'www.instagram.com',
]);

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}

// buildPriceCoverage({prices, taxonomy, today, maxSubrequestsPerSlice})
// prices: recorded rows; taxonomy: data/ingredient-taxonomy.json doc.
export function buildPriceCoverage({
  prices = [],
  taxonomy = null,
  today,
  maxSubrequestsPerSlice = 40,
} = {}) {
  const rows = (prices ?? []).filter((r) => r && typeof r === 'object');
  const ingredients = taxonomy?.ingredients ?? [];
  const catalog = ingredients.filter((i) => i.status === 'catalog');
  const byCanonical = new Map();
  for (const row of rows) {
    const id = canonicalPriceIngredient(row.ingredient);
    if (!byCanonical.has(id)) byCanonical.set(id, []);
    byCanonical.get(id).push(row);
  }

  const catalogCoverage = catalog.map((ing) => {
    const mine = byCanonical.get(ing.id) ?? [];
    const fresh = mine.filter((r) => priceRowFreshness(r, today).freshness === 'fresh');
    return {
      id: ing.id,
      stapleTier: ing.stapleTier,
      rows: mine.length,
      freshRows: fresh.length,
      freshSellers: [...new Set(fresh.map((r) => r.seller))].sort(),
      latestObservedAt: mine.length
        ? mine.map((r) => r.observedAt).sort().at(-1) : null,
      rawLabels: [...new Set(mine.map((r) => r.ingredient))].sort(),
    };
  });
  const missingCatalog = catalogCoverage.filter((c) => c.rows === 0).map((c) => c.id);
  const noFreshCatalog = catalogCoverage
    .filter((c) => c.rows > 0 && c.freshRows === 0).map((c) => c.id);
  // Thin = a single fresh seller: one block/layout change and the
  // ingredient falls back to the fictional price.
  const thinCatalog = catalogCoverage
    .filter((c) => c.freshRows > 0 && c.freshSellers.length <= 1)
    .map((c) => c.id);

  // Expansion staples: taxonomy tier 0/1 not yet in the catalog.
  // `extracted_only` (tea) already has rows; candidates have none —
  // byCanonical proves it rather than trusting the taxonomy snapshot.
  const expansionStaples = ingredients
    .filter((i) => i.stapleTier <= 1 && i.status !== 'catalog')
    .map((ing) => ({
      id: ing.id,
      stapleTier: ing.stapleTier,
      status: ing.status,
      form: ing.form ?? null,
      rows: (byCanonical.get(ing.id) ?? []).length,
      sellerSearch: ing.sellerSearch ?? { ar: [], en: [] },
      exclude: ing.match?.exclude ?? { ar: [], en: [] },
    }))
    .sort((a, b) => a.stapleTier - b.stapleTier || (a.id < b.id ? -1 : 1));

  // Refresh-pass size. A page is one unique recorded sourceUrl;
  // social-host pages are never fetched, and a page whose rows are
  // all outside their flyer window is skipped without a fetch.
  const byUrl = new Map();
  for (const row of rows) {
    if (!byUrl.has(row.sourceUrl)) byUrl.set(row.sourceUrl, []);
    byUrl.get(row.sourceUrl).push(row);
  }
  let socialUrls = 0;
  let windowSkippedUrls = 0;
  const fetchHosts = new Set();
  for (const [url, urlRows] of byUrl) {
    const host = hostOf(url);
    if (COVERAGE_SKIPPED_HOSTS.has(host)) { socialUrls += 1; continue; }
    const allOutsideWindow = urlRows.every((r) =>
      (r.validTo && r.validTo < today) || (r.validFrom && r.validFrom > today));
    if (allOutsideWindow) { windowSkippedUrls += 1; continue; }
    if (host) fetchHosts.add(host);
  }
  const fetchableUrls = byUrl.size - socialUrls - windowSkippedUrls;
  // Lower bound: each slice re-fetches robots.txt per host it touches
  // (cache is per-invocation), and redirects/retries also count, so
  // a real pass costs more than pages + one robots per host.
  const estimatedSubrequests = fetchableUrls + fetchHosts.size;
  const slicesNeeded = maxSubrequestsPerSlice > 0
    ? Math.ceil(estimatedSubrequests / maxSubrequestsPerSlice) : null;

  const freshness = { fresh: 0, stale: 0, unknown: 0 };
  for (const row of rows) freshness[priceRowFreshness(row, today).freshness] += 1;

  return {
    today,
    totals: {
      rows: rows.length,
      ...freshness,
      sellers: new Set(rows.map((r) => r.seller)).size,
      canonicalIngredients: byCanonical.size,
      catalogIngredients: catalog.length,
      catalogWithRows: catalog.length - missingCatalog.length,
      catalogWithFresh: catalogCoverage.filter((c) => c.freshRows > 0).length,
    },
    missingCatalog,
    noFreshCatalog,
    thinCatalog,
    catalogCoverage,
    expansionStaples,
    refreshPlan: {
      uniqueUrls: byUrl.size,
      socialUrlsNeverFetched: socialUrls,
      windowSkippedUrls,
      fetchableUrls,
      fetchHosts: [...fetchHosts].sort(),
      estimatedSubrequests,
      maxSubrequestsPerSlice,
      slicesNeeded,
      // 8 slices/week on the Mon+Thu x4 cron: one full pass fits in
      // a week iff slicesNeeded <= 8, before retries/redirects.
      slicesPerWeek: 8,
      fullPassWithinWeek: slicesNeeded !== null && slicesNeeded <= 8,
    },
  };
}

export function coverageMarkdown(coverage) {
  const t = coverage.totals;
  const p = coverage.refreshPlan;
  const lines = [
    `## Kaffini price coverage — ${coverage.today}`,
    '',
    `Rows ${t.rows} (${t.fresh} fresh · ${t.stale} stale · ${t.unknown} unknown)`
      + ` · sellers ${t.sellers} · canonical ingredients ${t.canonicalIngredients}.`,
    `Catalog: ${t.catalogWithRows}/${t.catalogIngredients} with extracted rows,`
      + ` ${t.catalogWithFresh}/${t.catalogIngredients} with a fresh row.`,
    `Missing (no row, fictional price stands): ${coverage.missingCatalog.join(', ') || 'none'}.`,
    `No fresh row: ${coverage.noFreshCatalog.join(', ') || 'none'}.`,
    `Thin (one fresh seller): ${coverage.thinCatalog.join(', ') || 'none'}.`,
    '',
    `Refresh pass: ${p.fetchableUrls} fetchable URLs`
      + ` (${p.socialUrlsNeverFetched} social never fetched,`
      + ` ${p.windowSkippedUrls} expired-window skipped)`
      + ` + ${p.fetchHosts.length} robots = ≥${p.estimatedSubrequests} subrequests`
      + ` → ${p.slicesNeeded} slice(s) at ${p.maxSubrequestsPerSlice}/slice`
      + ` (${p.slicesPerWeek}/week scheduled; full pass within a week:`
      + ` ${p.fullPassWithinWeek ? 'yes' : 'NO'}).`,
    '',
    'Expansion staples (tier 0/1, no catalog slot yet):',
    ...coverage.expansionStaples.map((s) =>
      `- ${s.id} (tier ${s.stapleTier}, ${s.status}, rows ${s.rows})`
      + ` search ar: ${(s.sellerSearch.ar ?? []).join(' / ') || '-'}`
      + ` · en: ${(s.sellerSearch.en ?? []).join(' / ') || '-'}`),
    '',
    'No price is invented here: missing/thin ingredients keep the'
      + ' labelled fictional price until a reviewed public-page'
      + ' extraction records seller + sourceUrl + observedAt.',
  ];
  return `${lines.join('\n')}\n`;
}
