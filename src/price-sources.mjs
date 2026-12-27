// Kaffini live-price pipeline — seller registry + pure scheduling/merge logic.
//
// Ground rules (Ahmed 2026-12-27, docs/PRICE-EXTRACTION.md):
// - Public pages only. No login, no captcha/paywall bypass, no private app
//   APIs, no browser impersonation, no proxy rotation.
// - Fail-closed: a price row exists only if a public page actually stated
//   name + EGP price and we recorded seller + sourceUrl + observedAt.
//   Nothing here invents, averages, or carries a price forward as "live".
// - Ordinary rate: one request at a time per seller, seconds apart, capped
//   per run. 401/403/429 or a captcha/login wall stops that seller for the
//   run and starts a cooldown — never retry around a block.
// This module does no network and no filesystem work; scripts/extract-prices.mjs
// is the only fetcher, and only against explicit, reviewed target URLs.

const HOUR = 3600000;
const DAY = 86400000;

// cadenceHours: how often a seller is due for a refresh attempt.
// ttlDays: how long a row from this seller may be presented as current by the
//   pipeline (the UI keeps its own 30-day stale demotion in price-extract.mjs;
//   a shorter seller TTL here only makes refresh/freshness stricter).
// directHosts/indirectHosts: fetch allowlist. Empty = fetch is disabled for
//   that seller until a public host is verified and added in a reviewed
//   change. Hosts below are only ones already present as sourceUrl hosts in
//   data/extracted-prices.json (plus kazyon.com, named in PRICE-EXTRACTION.md).
export const SELLERS = Object.freeze([
  {
    id: 'amazon-eg', name: 'Amazon.eg', aliases: ['Amazon Egypt'],
    channel: 'marketplace', adapter: 'structured-data', status: 'active',
    cadenceHours: 72, ttlDays: 14,
    directHosts: ['amazon.eg'], indirectHosts: [],
    rateLimit: { minIntervalMs: 5000, maxRequestsPerRun: 20, concurrency: 1 },
    note: 'Existing rows are old crawl and stale-demoted; refresh only from explicit public product targets.',
  },
  {
    id: 'noon', name: 'Noon Egypt', aliases: ['Noon', 'Noon Minutes Egypt'],
    channel: 'marketplace', adapter: 'structured-data', status: 'active',
    cadenceHours: 24, ttlDays: 7,
    directHosts: ['noon.com'], indirectHosts: [],
    rateLimit: { minIntervalMs: 4000, maxRequestsPerRun: 24, concurrency: 1 },
    note: 'Includes Noon Minutes (minutes.noon.com) via the noon.com allowlist.',
  },
  {
    id: 'carrefour', name: 'Carrefour Egypt', aliases: ['Carrefour'],
    channel: 'supermarket-web', adapter: 'structured-data', status: 'active',
    cadenceHours: 48, ttlDays: 14,
    directHosts: ['carrefouregypt.com'], indirectHosts: [],
    rateLimit: { minIntervalMs: 3000, maxRequestsPerRun: 24, concurrency: 1 },
    note: 'Full 18-staple coverage in the 2026-12-27 extraction.',
  },
  {
    id: 'kheir-zaman', name: 'Kheir Zaman', aliases: [],
    channel: 'flyer', adapter: 'flyer-window', status: 'needs-host-verification',
    cadenceHours: 168, ttlDays: 14,
    directHosts: [], indirectHosts: [],
    rateLimit: { minIntervalMs: 5000, maxRequestsPerRun: 12, concurrency: 1 },
    note: 'Existing rows came via flyer aggregators with validity windows; no verified public host yet, so fetch stays off.',
  },
  {
    id: 'bim', name: 'BIM Egypt', aliases: ['BIM'],
    channel: 'flyer', adapter: 'flyer-window', status: 'needs-host-verification',
    cadenceHours: 168, ttlDays: 14,
    directHosts: [], indirectHosts: [],
    rateLimit: { minIntervalMs: 5000, maxRequestsPerRun: 12, concurrency: 1 },
    note: 'Official site has no price catalogue (PRICE-EXTRACTION.md); flyer rows only, fetch off until a public flyer host is verified.',
  },
  {
    id: 'breadfast', name: 'Breadfast', aliases: [],
    channel: 'app-only-indirect', adapter: 'indirect-comparison', status: 'active-indirect',
    cadenceHours: 168, ttlDays: 14,
    directHosts: [], indirectHosts: ['fattuta.com'],
    rateLimit: { minIntervalMs: 5000, maxRequestsPerRun: 20, concurrency: 1 },
    note: 'App-only seller: public comparison pages only, never the app API or a logged-in session.',
  },
  {
    id: 'talabat', name: 'Talabat Egypt', aliases: ['Talabat'],
    aliasPrefixes: ['Talabat Egypt ('],
    channel: 'marketplace', adapter: 'structured-data', status: 'active',
    cadenceHours: 48, ttlDays: 7,
    directHosts: ['talabat.com'], indirectHosts: [],
    rateLimit: { minIntervalMs: 4000, maxRequestsPerRun: 30, concurrency: 1 },
    note: 'Rows keep their exact grocer name (e.g. "Talabat Egypt (talabat mart)"); the registry id is only for scheduling.',
  },
  {
    id: 'rabbit', name: 'Rabbit', aliases: [],
    channel: 'app-only-indirect', adapter: 'indirect-comparison', status: 'active-indirect',
    cadenceHours: 168, ttlDays: 14,
    directHosts: [], indirectHosts: ['fattuta.com'],
    rateLimit: { minIntervalMs: 5000, maxRequestsPerRun: 20, concurrency: 1 },
    note: 'App-only seller: public comparison pages only, never the app API or a logged-in session.',
  },
  {
    id: 'instashop', name: 'InstaShop Egypt', aliases: ['InstaShop'],
    channel: 'app-only-indirect', adapter: 'indirect-comparison', status: 'blocked-no-current-source',
    cadenceHours: 168, ttlDays: 7,
    directHosts: [], indirectHosts: [],
    rateLimit: { minIntervalMs: 5000, maxRequestsPerRun: 12, concurrency: 1 },
    note: 'No current public prices found 2026-12-27 (only ~262d-old, currency-unverified rows, excluded). Fetch off.',
  },
  {
    id: 'spinneys', name: 'Spinneys Egypt', aliases: ['Spinneys'],
    channel: 'supermarket-web', adapter: 'structured-data', status: 'active',
    cadenceHours: 48, ttlDays: 14,
    directHosts: ['spinneys-egypt.com'], indirectHosts: [],
    rateLimit: { minIntervalMs: 3000, maxRequestsPerRun: 24, concurrency: 1 },
    note: 'Full 18-staple coverage in the 2026-12-27 extraction.',
  },
  {
    id: 'seoudi', name: 'Seoudi Market', aliases: ['Seoudi'],
    channel: 'supermarket-web', adapter: 'structured-data', status: 'active',
    cadenceHours: 72, ttlDays: 14,
    directHosts: ['seoudisupermarket.com'], indirectHosts: [],
    rateLimit: { minIntervalMs: 3000, maxRequestsPerRun: 20, concurrency: 1 },
    note: 'Existing rows via mcprod.seoudisupermarket.com, covered by the parent-domain allowlist.',
  },
  {
    id: 'metro', name: 'Metro Market Egypt', aliases: ['Metro Market', 'Metro'],
    channel: 'supermarket-web', adapter: 'structured-data', status: 'needs-host-verification',
    cadenceHours: 72, ttlDays: 14,
    directHosts: [], indirectHosts: [],
    rateLimit: { minIntervalMs: 3000, maxRequestsPerRun: 20, concurrency: 1 },
    note: 'Existing rows are official + indirect, but no storefront host appears in the data; verify one before enabling fetch.',
  },
  {
    id: 'kazyon', name: 'Kazyon', aliases: [],
    channel: 'flyer', adapter: 'flyer-window', status: 'active',
    cadenceHours: 168, ttlDays: 14,
    directHosts: ['kazyon.com'], indirectHosts: [],
    rateLimit: { minIntervalMs: 5000, maxRequestsPerRun: 12, concurrency: 1 },
    note: 'kazyon.com was not search-indexed 2026-12-27; fetch only explicit reviewed flyer/product targets, validity window required.',
  },
].map((s) => Object.freeze({
  publicOnly: true,
  requiresLogin: false,
  stopOnStatus: Object.freeze([401, 403, 429]),
  ...s,
  aliases: Object.freeze(s.aliases ?? []),
  aliasPrefixes: Object.freeze(s.aliasPrefixes ?? []),
  directHosts: Object.freeze(s.directHosts),
  indirectHosts: Object.freeze(s.indirectHosts),
  rateLimit: Object.freeze(s.rateLimit),
})));

export function listSellers() {
  return [...SELLERS];
}

export function getSeller(idOrName) {
  if (!idOrName || typeof idOrName !== 'string') return null;
  const needle = idOrName.trim().toLowerCase();
  return SELLERS.find((s) => s.id === needle
    || s.name.toLowerCase() === needle
    || s.aliases.some((a) => a.toLowerCase() === needle)
    || s.aliasPrefixes.some((p) => idOrName.trim().startsWith(p))) ?? null;
}

// Fetch is possible only with a non-empty reviewed host allowlist. Flipping a
// status string alone can never enable a seller.
export function fetchEnabled(seller) {
  return Boolean(seller)
    && seller.status !== 'blocked-no-current-source'
    && (seller.directHosts.length + seller.indirectHosts.length) > 0;
}

export function hostAllowed(seller, urlString) {
  let url;
  try { url = new URL(urlString); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  const allowed = [...seller.directHosts, ...seller.indirectHosts];
  return allowed.some((h) => host === h || host.endsWith(`.${h}`));
}

export function sourceTypeFor(seller, urlString) {
  let host = '';
  try { host = new URL(urlString).hostname.toLowerCase(); } catch { return null; }
  if (seller.directHosts.some((h) => host === h || host.endsWith(`.${h}`))) return 'public_seller_page';
  if (seller.indirectHosts.some((h) => host === h || host.endsWith(`.${h}`))) return 'public_comparison_page';
  return null;
}

// ---- scheduling -----------------------------------------------------------
// State shape (persisted by the script, never hand-edited prices):
// { sellers: { [id]: { lastRunAt, lastSuccessAt, lastBlockedAt, blockedUntil,
//                       lastOutcome, consecutiveBlocks } } }

export function nextDueAt(seller, sellerState) {
  const blockedUntil = Date.parse(sellerState?.blockedUntil ?? '');
  const lastRun = Date.parse(sellerState?.lastRunAt ?? '');
  const cadenceDue = Number.isFinite(lastRun) ? lastRun + seller.cadenceHours * HOUR : null;
  if (Number.isFinite(blockedUntil) && (cadenceDue === null || blockedUntil > cadenceDue)) {
    return new Date(blockedUntil).toISOString();
  }
  return cadenceDue === null ? null : new Date(cadenceDue).toISOString();
}

export function sellerDue(seller, sellerState, nowIso) {
  const now = Date.parse(nowIso);
  if (!Number.isFinite(now)) return { due: false, reason: 'invalid-now', nextDueAt: null };
  if (!fetchEnabled(seller)) {
    return { due: false, reason: `fetch-disabled:${seller.status}`, nextDueAt: nextDueAt(seller, sellerState) };
  }
  const blockedUntil = Date.parse(sellerState?.blockedUntil ?? '');
  if (Number.isFinite(blockedUntil) && blockedUntil > now) {
    return { due: false, reason: 'blocked-cooldown', nextDueAt: new Date(blockedUntil).toISOString() };
  }
  const lastRun = Date.parse(sellerState?.lastRunAt ?? '');
  if (!Number.isFinite(lastRun)) return { due: true, reason: 'never-run', nextDueAt: null };
  const dueAt = lastRun + seller.cadenceHours * HOUR;
  return now >= dueAt
    ? { due: true, reason: 'cadence-elapsed', nextDueAt: new Date(dueAt).toISOString() }
    : { due: false, reason: 'within-cadence', nextDueAt: new Date(dueAt).toISOString() };
}

export function dueSellers(state, nowIso) {
  return SELLERS.map((seller) => ({
    seller,
    ...sellerDue(seller, state?.sellers?.[seller.id], nowIso),
  }));
}

// A block is respected, not worked around: cooldown is at least a day or one
// full cadence (whichever is longer), doubling on consecutive blocks, capped
// at a week. Retry-After may only lengthen it, never shorten it.
export function blockedUntil(seller, nowIso, consecutiveBlocks = 1, retryAfterMs = null) {
  const now = Date.parse(nowIso);
  const base = Math.max(24 * HOUR, seller.cadenceHours * HOUR);
  const escalated = Math.min(base * 2 ** Math.max(0, consecutiveBlocks - 1), 7 * DAY);
  const wait = Math.max(escalated, Number.isFinite(retryAfterMs) ? retryAfterMs : 0);
  return new Date(now + wait).toISOString();
}

const BLOCK_MARKERS = [
  'captcha', 'are you a robot', 'verify you are human', 'unusual traffic',
  'access denied', 'sign in to continue', 'login to continue',
  'تسجيل الدخول للمتابعة',
];

// Classify one HTTP outcome. 'stop-seller' ends that seller's run at once;
// there is deliberately no 'retry-now' action anywhere in this pipeline.
export function classifyHttpOutcome(status, { headers = {}, bodyText = '' } = {}) {
  const retryAfter = headers['retry-after'] ?? headers['Retry-After'];
  let retryAfterMs = null;
  if (retryAfter != null) {
    const secs = Number(retryAfter);
    retryAfterMs = Number.isFinite(secs) ? secs * 1000
      : Math.max(0, Date.parse(retryAfter) - Date.now()) || null;
  }
  if (status === 401 || status === 403 || status === 429) {
    return { action: 'stop-seller', reason: `http-${status}`, retryAfterMs };
  }
  if (status >= 500) return { action: 'stop-seller', reason: `http-${status}-defer`, retryAfterMs };
  if (status === 404 || status === 410) return { action: 'skip-target', reason: `http-${status}`, retryAfterMs };
  if (status >= 200 && status < 300) {
    const body = String(bodyText).slice(0, 200000).toLowerCase();
    const marker = BLOCK_MARKERS.find((m) => body.includes(m));
    if (marker) return { action: 'stop-seller', reason: `block-marker:${marker}`, retryAfterMs };
    return { action: 'ok', reason: 'http-ok', retryAfterMs };
  }
  return { action: 'skip-target', reason: `http-${status}`, retryAfterMs };
}

// Pure request plan: sequential, spaced by minIntervalMs, capped per run.
// Excess targets are returned as deferred, never squeezed in.
export function planRequests(seller, targets) {
  const cap = seller.rateLimit.maxRequestsPerRun;
  const planned = (targets ?? []).slice(0, cap).map((target, i) => ({
    target,
    offsetMs: i * seller.rateLimit.minIntervalMs,
  }));
  return { planned, deferred: (targets ?? []).slice(cap) };
}

// ---- row validation / merge ----------------------------------------------

const SOURCE_TYPES = new Set([
  'public_seller_page', 'public_comparison_page', 'public_flyer_page',
  'public_search_index',
]);

function isoDay(value) {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
}

// Fail-closed validation. Any doubt => the row is rejected with reasons; the
// caller keeps whatever it already had (ultimately the labelled fictional
// price), never a guessed replacement.
export function validateRow(row, { nowIso } = {}) {
  const errors = [];
  if (!row || typeof row !== 'object') return { ok: false, errors: ['row-not-object'] };
  const seller = getSeller(row.sellerId ?? row.seller);
  if (!seller) errors.push('unknown-seller');
  if (!row.ingredient || typeof row.ingredient !== 'string') errors.push('missing-ingredient');
  if (!row.productName || typeof row.productName !== 'string') errors.push('missing-product-name');
  if (!row.pack || typeof row.pack !== 'string') errors.push('missing-pack');
  if (!Number.isFinite(row.priceEgp) || row.priceEgp <= 0) errors.push('invalid-price');
  if (row.currency != null && row.currency !== 'EGP') errors.push('non-egp-currency');
  let sourceOk = false;
  try {
    const u = new URL(row.sourceUrl);
    sourceOk = u.protocol === 'https:' && !u.username && !u.password;
  } catch { sourceOk = false; }
  if (!sourceOk) errors.push('invalid-source-url');
  if (row.sourceType != null && !SOURCE_TYPES.has(row.sourceType)) errors.push('unknown-source-type');
  const observed = isoDay(row.observedAt);
  if (!observed) errors.push('invalid-observed-at');
  const now = Date.parse(nowIso ?? new Date().toISOString());
  if (observed && Number.isFinite(now) && Date.parse(observed) > now + DAY) {
    errors.push('observed-in-future');
  }
  if (row.validFrom && row.validTo && Date.parse(row.validTo) < Date.parse(row.validFrom)) {
    errors.push('validity-window-inverted');
  }
  return { ok: errors.length === 0, errors, seller };
}

export function normalizeRow(row) {
  const seller = getSeller(row.sellerId ?? row.seller);
  return {
    seller: row.seller?.trim() || seller.name,
    sellerId: seller.id,
    ingredient: row.ingredient.trim(),
    productName: row.productName.trim().replace(/\s+/g, ' '),
    priceEgp: Math.round(row.priceEgp * 100) / 100,
    pack: row.pack.trim(),
    sourceUrl: row.sourceUrl,
    sourceType: row.sourceType ?? 'public_seller_page',
    observedAt: isoDay(row.observedAt),
    validFrom: row.validFrom ? isoDay(row.validFrom) : null,
    validTo: row.validTo ? isoDay(row.validTo) : null,
    note: row.note ?? '',
    extractedAt: row.extractedAt ? isoDay(row.extractedAt) : isoDay(row.observedAt),
  };
}

// Identity of a priced offer. Price and date are deliberately NOT in the key:
// a newer observation of the same offer updates it, an older one never
// downgrades it, and a same-day different price is kept as a visible
// conflict instead of being averaged or silently overwritten.
export function rowKey(row) {
  const seller = getSeller(row.sellerId ?? row.seller);
  return [
    seller ? seller.id : String(row.seller ?? '').toLowerCase(),
    String(row.seller ?? '').trim().toLowerCase(),
    String(row.ingredient ?? '').trim().toLowerCase(),
    String(row.productName ?? '').trim().toLowerCase().replace(/\s+/g, ' '),
    String(row.pack ?? '').trim().toLowerCase(),
    String(row.sourceUrl ?? ''),
  ].join('|');
}

export function mergePrices(existing, incoming, { nowIso } = {}) {
  const byKey = new Map();
  const preservedInvalid = [];
  const report = { added: 0, updated: 0, duplicates: 0, staleIgnored: 0, conflicts: [], rejected: [] };
  for (const row of existing ?? []) {
    // Existing rows are evidence: keep them verbatim (no field churn, no
    // silent deletion). Invalid ones are reported and preserved untouched;
    // cleaning the book is a separate reviewed change, not a merge side effect.
    const v = validateRow(row, { nowIso });
    if (!v.ok) {
      report.rejected.push({ row, errors: v.errors, from: 'existing' });
      preservedInvalid.push(row);
      continue;
    }
    const key = rowKey(row);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }
  for (const row of incoming ?? []) {
    const v = validateRow(row, { nowIso });
    if (!v.ok) { report.rejected.push({ row, errors: v.errors, from: 'incoming' }); continue; }
    const next = normalizeRow(row);
    const key = rowKey(next);
    const current = byKey.get(key);
    if (!current) { byKey.set(key, [next]); report.added += 1; continue; }
    const newest = current.reduce((a, b) => (b.observedAt > a.observedAt ? b : a));
    if (next.observedAt > newest.observedAt) {
      // Newer observation of the same offer replaces it, carrying its own
      // sourceUrl/observedAt verbatim — dates are never rewritten to "today"
      // for a row that was not observed today.
      byKey.set(key, [next]);
      report.updated += 1;
    } else if (next.observedAt < newest.observedAt) {
      report.staleIgnored += 1;
    } else if (current.some((r) => r.priceEgp === next.priceEgp)) {
      report.duplicates += 1;
    } else {
      current.push(next);
      report.conflicts.push({ key, observedAt: next.observedAt, prices: current.map((r) => r.priceEgp) });
    }
  }
  const sortKey = (r) => [
    String(r.seller ?? ''), String(r.ingredient ?? ''),
    String(r.productName ?? ''), String(r.observedAt ?? ''),
  ].join('|');
  const prices = [...byKey.values()].flat().concat(preservedInvalid)
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  return { prices, report };
}

export function rowFreshness(row, nowIso) {
  const seller = getSeller(row?.sellerId ?? row?.seller);
  if (!seller) return 'unknown'; // fail-closed: unknown seller is never "fresh"
  const now = Date.parse(nowIso);
  const observed = Date.parse(row.observedAt ?? '');
  if (!Number.isFinite(now) || !Number.isFinite(observed) || observed > now + DAY) return 'unknown';
  if (row.validTo && Date.parse(row.validTo) < now) return 'stale';
  return (now - observed) / DAY > seller.ttlDays ? 'stale' : 'fresh';
}

// ---- public-page adapters --------------------------------------------------
// Generic, conservative parsers. They only read structured data a public page
// itself publishes (JSON-LD Product/Offer, OpenGraph price meta). Ingredient
// and pack come from the explicit reviewed target, never guessed from the
// product name. Missing EGP currency, name, or price => no row.

function jsonLdBlocks(html) {
  const blocks = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    try { blocks.push(JSON.parse(m[1].trim())); } catch { /* unparsable block: ignore, fail-closed */ }
  }
  return blocks;
}

function flattenLd(node, out = []) {
  if (Array.isArray(node)) { for (const n of node) flattenLd(n, out); return out; }
  if (node && typeof node === 'object') {
    out.push(node);
    if (node['@graph']) flattenLd(node['@graph'], out);
  }
  return out;
}

function metaContent(html, property) {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]+content=["']([^"']*)["']`,
    'i',
  );
  const m = html.match(re);
  return m ? m[1].trim() : null;
}

export function parseStructuredPrices(html, ctx) {
  const seller = getSeller(ctx?.sellerId ?? ctx?.seller);
  if (!seller || !ctx?.ingredient || !ctx?.sourceUrl || !ctx?.observedAt) return [];
  const rows = [];
  const push = (productName, price, currency) => {
    const priceEgp = Number(price);
    if (!productName || currency !== 'EGP' || !Number.isFinite(priceEgp) || priceEgp <= 0) return;
    rows.push({
      seller: ctx.sellerName ?? seller.name,
      sellerId: seller.id,
      ingredient: ctx.ingredient,
      productName: String(productName),
      priceEgp,
      pack: ctx.pack ?? null,
      sourceUrl: ctx.sourceUrl,
      sourceType: ctx.sourceType ?? sourceTypeFor(seller, ctx.sourceUrl) ?? 'public_seller_page',
      observedAt: ctx.observedAt,
      validFrom: ctx.validFrom ?? null,
      validTo: ctx.validTo ?? null,
      note: ctx.note ?? '',
      extractedAt: ctx.extractedAt ?? ctx.observedAt,
    });
  };
  for (const block of jsonLdBlocks(String(html ?? ''))) {
    for (const node of flattenLd(block)) {
      const type = node['@type'];
      if (type !== 'Product' && !(Array.isArray(type) && type.includes('Product'))) continue;
      const offers = Array.isArray(node.offers) ? node.offers : [node.offers].filter(Boolean);
      for (const offer of offers) {
        // AggregateOffer lowPrice is the cheapest variant, not this
        // product's price; unavailable offers are not a price either.
        const offerTypes = Array.isArray(offer?.['@type'])
          ? offer['@type'] : [offer?.['@type']];
        if (offerTypes.includes('AggregateOffer')) continue;
        if (typeof offer?.availability === 'string'
          && /outofstock|soldout|discontinued|preorder/i.test(offer.availability)) continue;
        push(node.name, offer?.price, offer?.priceCurrency);
      }
    }
  }
  if (!rows.length) {
    push(
      metaContent(String(html ?? ''), 'og:title'),
      metaContent(String(html ?? ''), 'og:price:amount'),
      metaContent(String(html ?? ''), 'og:price:currency'),
    );
  }
  return rows.filter((r) => validateRow(r, { nowIso: ctx.nowIso ?? ctx.observedAt }).ok);
}

export const ADAPTERS = Object.freeze({
  'structured-data': Object.freeze({
    kind: 'structured-data',
    parse: (html, ctx) => parseStructuredPrices(html, ctx),
  }),
  'flyer-window': Object.freeze({
    kind: 'flyer-window',
    // A flyer price without its validity window is not usable evidence.
    parse: (html, ctx) => (ctx?.validFrom && ctx?.validTo
      ? parseStructuredPrices(html, { ...ctx, sourceType: ctx.sourceType ?? 'public_flyer_page' })
      : []),
  }),
  'indirect-comparison': Object.freeze({
    kind: 'indirect-comparison',
    parse: (html, ctx) => parseStructuredPrices(html, {
      ...ctx, sourceType: ctx.sourceType ?? 'public_comparison_page',
    }),
  }),
});

export function getAdapter(seller) {
  return seller ? ADAPTERS[seller.adapter] ?? null : null;
}
