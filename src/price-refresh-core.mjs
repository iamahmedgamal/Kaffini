// Kaffini price-refresh core — runtime-agnostic (Workers + Node).
//
// Extracted verbatim from scripts/price-refresh-runner.mjs, which keeps
// only the Node-only shell (filesystem, extractor-module loading, CLI)
// and re-exports everything here so existing imports keep working. This
// module imports nothing and uses no Node globals. That is what
// lets worker/index.mjs run the exact same refresh logic on the
// Cloudflare cron that the GitHub-workflow runner runs on Node — one
// implementation, two schedulers, no drift.
//
// Policy (Ahmed 2026-12-27): re-check only the public sourceUrls
// already recorded in the dataset, sequentially at an ordinary rate,
// robots.txt respected, honest User-Agent, stop-on-block per
// seller/host (401/403/429/captcha — including on robots.txt itself:
// no retry, no workaround), and refresh a row ONLY from structured
// price data (JSON-LD Product offers / og:price meta / microdata)
// with an explicit EGP currency whose product name AND stated pack
// size confidently match the recorded product. A price is never
// invented, estimated, or scraped from loose text; rows nobody
// refreshed keep their recorded date and stale-demote in the app.
// Expired/not-yet-started flyer-window rows are never refreshed from
// their old flyer page (that would resurrect an expired offer as
// fresh); they need a new flyer extraction with a new window.
//
// Fetch budget: Cloudflare Workers Free allows 50 subrequests per
// invocation, and the recorded dataset plans ~134 (114 capped pages
// + 20 robots.txt) — an unbudgeted cron dies mid-run and retries the
// platform error as if it were transient. createFetchPolicy therefore
// counts EVERY raw fetch (robots, pages, redirects, retries) against
// maxSubrequests and stops cleanly with BudgetExhaustedError; pages
// are ordered oldest-observation-first so each budgeted slice covers
// the stalest rows instead of re-checking the same first pages.

export const USER_AGENT =
  'KaffiniPriceRefresh/1.0 (+https://github.com/iamahmedgamal/Kaffini)';
export const BLOCK_STATUSES = new Set([401, 403, 429]);
export const RETRY_STATUSES = new Set([408, 425, 500, 502, 503, 504]);
// Social/login-walled hosts are never fetched: rows sourced from them keep
// their recorded date and stale-demote like everything else.
export const SKIPPED_HOSTS = new Set([
  'facebook.com', 'www.facebook.com', 'm.facebook.com',
  'instagram.com', 'www.instagram.com',
]);
const CAPTCHA_MARKERS = [
  /cf-challenge/i, /checking your browser/i, /are you a robot/i,
  /verify you are human/i, /unusual traffic/i, /<title>[^<]*captcha/i,
  /just a moment\.\.\./i, /attention required! \| cloudflare/i,
];
const MAX_BODY_BYTES = 2_000_000;
const MAX_PRICE_EGP = 100_000;
const PRICE_JUMP_FACTOR = 5; // beyond this vs recorded price => suspect, reject
const CONFIRM_REFRESH_DAYS = 7; // same price re-confirmed: bump date at most weekly

// A page we must not fetch (robots.txt disallow, social/login host): skip
// that page only, keep going with the seller's other pages. Distinct from
// BlockedError, which stops the seller and its host for the whole run.
export class PolicySkipError extends Error {
  constructor(message) { super(message); this.name = 'PolicySkipError'; }
}

export class BlockedError extends Error {
  constructor(message, { status = null, host = null, retryAfter = null, guarded = false, challenge = false } = {}) {
    super(message);
    this.name = 'BlockedError';
    this.status = status;
    this.host = host;
    this.retryAfter = retryAfter;
    this.guarded = guarded;
    this.challenge = challenge;
  }
}

// The per-invocation fetch budget is spent. Not a seller failure and
// never retried: the run stops fetching, records what it did, and the
// next scheduled slice continues with the then-oldest rows.
export class BudgetExhaustedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BudgetExhaustedError';
  }
}

// ---------------------------------------------------------------- validation
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isValidDateString(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isPublicHttpsUrl(value) {
  let u;
  try { u = new URL(value); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 169 && b === 254)) return false;
  }
  if (host.includes(':')) return false; // no bare IPv6 literals
  return host.includes('.');
}

// Returns a cleaned row or null. Unknown fields are stripped; nothing is
// filled in or guessed — a missing/invalid field rejects the row.
export function validateRow(row, { today, seller = null } = {}) {
  if (!row || typeof row !== 'object') return null;
  const str = (v, max = 200) =>
    (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
  const cleanSeller = str(row.seller);
  const ingredient = str(row.ingredient, 80);
  const productName = str(row.productName);
  if (!cleanSeller || !ingredient || !productName) return null;
  if (seller && cleanSeller !== seller) return null;
  const priceEgp = Number(row.priceEgp);
  if (!Number.isFinite(priceEgp) || priceEgp <= 0 || priceEgp > MAX_PRICE_EGP) return null;
  if (!isPublicHttpsUrl(row.sourceUrl)) return null;
  if (!isValidDateString(row.observedAt)) return null;
  if (today && row.observedAt > today) return null; // no future-dated prices
  const validFrom = row.validFrom ?? null;
  const validTo = row.validTo ?? null;
  if (validFrom !== null && !isValidDateString(validFrom)) return null;
  if (validTo !== null && !isValidDateString(validTo)) return null;
  if (validFrom && validTo && validTo < validFrom) return null;
  return {
    seller: cleanSeller,
    ingredient,
    productName,
    priceEgp: Math.round(priceEgp * 100) / 100,
    pack: str(row.pack, 80),
    sourceUrl: row.sourceUrl,
    sourceType: str(row.sourceType, 60) ?? 'public_page',
    observedAt: row.observedAt,
    validFrom,
    validTo,
    note: typeof row.note === 'string' ? row.note.slice(0, 300) : '',
    extractedAt: isValidDateString(row.extractedAt) ? row.extractedAt : row.observedAt,
  };
}

// ------------------------------------------------------------------- robots
// Minimal RFC 9309 parser: groups for our agent token or '*', Allow/Disallow
// path prefixes, longest match wins, Allow wins ties. No group => allowed.
export function parseRobots(text) {
  const groups = [];
  let current = null;
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === 'user-agent') {
      if (!current || current.rules.length) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if ((field === 'allow' || field === 'disallow') && current) {
      if (value) current.rules.push({ type: field, path: value });
    }
  }
  return groups;
}

export function robotsAllows(groups, urlPath, agentToken = 'kaffinipricerefresh') {
  const applicable = groups.filter(
    (g) => g.agents.includes(agentToken) || g.agents.includes('*'),
  );
  // A group naming our agent specifically overrides the '*' group.
  const specific = applicable.filter((g) => g.agents.includes(agentToken));
  const rules = (specific.length ? specific : applicable).flatMap((g) => g.rules);
  let best = null;
  for (const rule of rules) {
    // RFC 9309 patterns: '*' matches any sequence, trailing '$' anchors.
    const anchored = rule.path.endsWith('$');
    const pattern = anchored ? rule.path.slice(0, -1) : rule.path;
    const regex = new RegExp('^' + pattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
      + (anchored ? '$' : ''));
    if (regex.test(urlPath)) {
      const specificity = pattern.replace(/\*/g, '').length;
      if (!best || specificity > best.len
        || (specificity === best.len && rule.type === 'allow')) {
        best = { len: specificity, type: rule.type };
      }
    }
  }
  return !best || best.type === 'allow';
}

// ------------------------------------------------------- structured prices
function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}

// Strict money parse: a plain number, or a string that is exactly one
// amount (optional thousands separators / EGP label). Ranges
// ("45 - 60"), negatives and concatenated junk are rejected, never
// mangled into a price the page did not state.
export function parseStructuredPrice(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 && raw <= MAX_PRICE_EGP ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const m = /^\s*(?:EGP|LE|ج\.?م\.?)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:EGP|LE|ج\.?م\.?)?\s*$/i
    .exec(raw);
  if (!m) return null;
  const price = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(price) && price > 0 && price <= MAX_PRICE_EGP ? price : null;
}

const UNAVAILABLE = /outofstock|soldout|discontinued|preorder/i;

function priceFromOffer(offer) {
  if (!offer || typeof offer !== 'object') return null;
  // AggregateOffer lowPrice is the cheapest variant, not this
  // product's price; only a concrete Offer price counts.
  const type = offer['@type'];
  const types = Array.isArray(type) ? type : [type];
  if (types.includes('AggregateOffer')) return null;
  if (typeof offer.availability === 'string' && UNAVAILABLE.test(offer.availability)) {
    return null;
  }
  // Explicit EGP only. A missing currency is unknown money, not EGP
  // by assumption (docs/PRICE-PIPELINE.md ground rule 2).
  const currency = offer.priceCurrency
    ?? offer.priceSpecification?.priceCurrency ?? null;
  if (!currency || String(currency).trim().toUpperCase() !== 'EGP') return null;
  return parseStructuredPrice(offer.price ?? offer.priceSpecification?.price);
}

function collectProducts(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const n of node) collectProducts(n, out); return; }
  const type = node['@type'];
  const types = Array.isArray(type) ? type : [type];
  if (types.includes('Product') && node.name) {
    const offers = Array.isArray(node.offers) ? node.offers : [node.offers];
    for (const offer of offers) {
      const price = priceFromOffer(offer);
      if (price !== null) out.push({ name: decodeEntities(node.name), priceEgp: price });
    }
  }
  for (const key of ['@graph', 'itemListElement', 'item', 'mainEntity',
    'hasVariant', 'isVariantOf', 'itemOffered']) {
    if (node[key]) collectProducts(node[key], out);
  }
}

// Only structured data counts: JSON-LD Product offers, og/product price meta,
// microdata itemprop="price". Loose numbers in page text are never a price.
export function extractStructuredPrices(html) {
  const out = [];
  const text = String(html ?? '');
  for (const m of text.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { collectProducts(JSON.parse(m[1].trim()), out); } catch { /* malformed JSON-LD: ignore */ }
  }
  const meta = (prop) => {
    const re = new RegExp(
      `<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, 'i');
    const re2 = new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, 'i');
    return decodeEntities((text.match(re) ?? text.match(re2))?.[1] ?? '');
  };
  const metaPrice = parseStructuredPrice(
    meta('product:price:amount') || meta('og:price:amount'));
  const metaCurrency = meta('product:price:currency') || meta('og:price:currency');
  const ogTitle = meta('og:title');
  if (metaPrice !== null && metaCurrency.trim().toUpperCase() === 'EGP' && ogTitle) {
    out.push({ name: ogTitle, priceEgp: metaPrice });
  }
  const micro = text.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i)
    ?? text.match(/content=["']([^"']+)["'][^>]*itemprop=["']price["']/i);
  const microCurrency = text.match(/itemprop=["']priceCurrency["'][^>]*content=["']([^"']+)["']/i)?.[1];
  if (micro && ogTitle && microCurrency?.trim().toUpperCase() === 'EGP') {
    const price = parseStructuredPrice(micro[1]);
    if (price !== null) out.push({ name: ogTitle, priceEgp: price });
  }
  return out;
}

const STOP_TOKENS = new Set(['the', 'and', 'for', 'with', 'kg', 'g', 'gm', 'ml', 'l',
  'liter', 'litre', 'pack', 'pcs', 'piece', 'pieces', 'egypt', 'egyptian']);
export function nameTokens(name) {
  return new Set(decodeEntities(name).toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_TOKENS.has(t) && !/^\d+$/.test(t)));
}

// Stated pack sizes in a product name/pack string, normalised to
// base units (g / ml / piece). "Rice 5 kg" vs recorded "Rice 1 kg"
// must not match just because the words agree — the old token match
// stripped digits and units, so a different pack's price could
// overwrite the recorded row whenever it was within the 5x jump cap.
const SIZE_UNITS = [
  [/(\d+(?:\.\d+)?)\s*(?:kg|كيلوجرام|كيلو|كجم)(?![a-z\u0600-\u06FF])/gi, 'mass', 1000],
  [/(\d+(?:\.\d+)?)\s*(?:g|gm|grams?|جرام|غرام|جم)(?![a-z\u0600-\u06FF])/gi, 'mass', 1],
  [/(\d+(?:\.\d+)?)\s*(?:l|liters?|litres?|لتر|ليتر)(?![a-z\u0600-\u06FF])/gi, 'volume', 1000],
  [/(\d+(?:\.\d+)?)\s*(?:ml|milliliters?|millilitres?|ملليلتر|مليلتر|مل)(?![a-z\u0600-\u06FF])/gi, 'volume', 1],
  [/(\d+(?:\.\d+)?)\s*(?:pcs|pieces?|units?|قطعة|قطع|حبة|بيضات|بيضة)(?![a-z\u0600-\u06FF])/gi, 'count', 1],
];
function normalizeSizeText(text) {
  return String(text ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    // Only the unambiguous decimal-comma form, never a thousands guess.
    .replace(/(\d),(\d{1,2})(?=\s*(?:kg|g|l|ml|كجم|كيلو|جرام|جم|لتر|مل)(?![a-z\p{L}]))/giu, '$1.$2')
    .replace(/[×✕]/g, 'x').replace(/[–—−]/g, '-');
}
export function statedPackSizes(text) {
  const sizes = [];
  const normalised = normalizeSizeText(text);
  for (const [re, dimension, factor] of SIZE_UNITS) {
    for (const m of normalised.matchAll(re)) {
      // Never reinterpret a tail of malformed, negatively signed, or
      // grouped numbers as a standalone valid quantity.
      const before = normalised[m.index-1] ?? '';
      if (/[\d.,٬-]/.test(before)) continue;
      const base = Number(m[1]) * factor;
      if (Number.isFinite(base) && base > 0) sizes.push({ dimension, base });
    }
  }
  return sizes;
}

// The refresh path handles only simple explicitly equivalent quantities.
// Catalog display can retain complex packs, but automated price replacement
// must not assume which promotional bundle, range or pricing denominator
// a source means. Never use a tolerance to equate distinct retail packs.
function verifiedSimpleSizes(text) {
  const normalised = normalizeSizeText(text);
  if (/\d\s*(?:to|إلى|الى|حتى)\s*\d|[\d]\s*[,٬+\/-]\s*\d|\d\s*x\s*\d|\d[^\d]{0,18}x\s*\d|\d[^\d]{0,18}\+|\d[^\d]{0,18}\/\s*\d/i.test(normalised)) return null;
  const values = new Map();
  for (const {dimension,base} of statedPackSizes(normalised)) {
    if (values.has(dimension) && Math.abs(values.get(dimension)-base)>1e-8) return null;
    values.set(dimension,base);
  }
  return values.size ? values : null;
}
function packSizesConflict(recordedText, candidateName) {
  const recorded = verifiedSimpleSizes(recordedText);
  const candidate = verifiedSimpleSizes(candidateName);
  return !recorded || !candidate || recorded.size !== candidate.size
    || [...recorded].some(([dimension,base]) => !candidate.has(dimension)
      || Math.abs(base-candidate.get(dimension)) > 1e-8);
}

// Confident match only: most of the recorded product's significant tokens
// must appear in the page product's name (and at least two, unless the
// recorded name has just one), the simple explicit pack dimensions and quantity must match exactly,
// and the winner must be unambiguous — two equally-good candidates at
// different prices refresh nothing. `pack` is the recorded row's pack.
export function matchStructuredPrice(candidates, productName, pack = '') {
  const wanted = nameTokens(productName);
  if (!wanted.size || !candidates?.length) return null;
  const scored = [];
  for (const c of candidates) {
    if (packSizesConflict(`${productName} ${pack ?? ''}`, c.name)) continue;
    const have = nameTokens(c.name);
    const hits = [...wanted].filter((t) => have.has(t)).length;
    const ratio = hits / wanted.size;
    if (hits >= Math.min(2, wanted.size) && ratio >= 0.6) {
      scored.push({ ...c, ratio });
    }
  }
  if (!scored.length) return null;
  scored.sort((a, b) => b.ratio - a.ratio);
  const [best, runnerUp] = scored;
  if (runnerUp && runnerUp.ratio === best.ratio
    && runnerUp.priceEgp !== best.priceEgp) return null;
  return best;
}

// --------------------------------------------------------------------- merge
const rowKey = (r) => `${r.seller}|${r.ingredient}|${r.sourceUrl}`;
const productKey = (r) => `${r.seller}|${r.ingredient}|${r.productName.toLowerCase()}`;
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

// Pure: returns { doc, changed, applied, ignored }. Existing rows nobody
// refreshed are preserved byte-for-byte in content; generatedAt moves only
// when something actually changed.
export function mergePrices(doc, refreshedRows, { today }) {
  const prices = (doc.prices ?? []).map((r) => ({ ...r }));
  const byKey = new Map(prices.map((r, i) => [rowKey(r), i]));
  const byProduct = new Map(prices.map((r, i) => [productKey(r), i]));
  let changed = false;
  let applied = 0;
  let ignored = 0;
  const seen = new Set();
  for (const row of refreshedRows) {
    if (seen.has(rowKey(row))) { ignored += 1; continue; }
    seen.add(rowKey(row));
    const idx = byKey.get(rowKey(row)) ?? byProduct.get(productKey(row));
    if (idx === undefined) {
      byKey.set(rowKey(row), prices.length);
      byProduct.set(productKey(row), prices.length);
      prices.push(row);
      changed = true;
      applied += 1;
      continue;
    }
    const existing = prices[idx];
    if (row.observedAt < existing.observedAt) { ignored += 1; continue; }
    const priceChanged = row.priceEgp !== existing.priceEgp;
    const confirmDue = daysBetween(existing.observedAt, row.observedAt) >= CONFIRM_REFRESH_DAYS;
    if (!priceChanged && !confirmDue && row.sourceUrl === existing.sourceUrl) {
      ignored += 1;
      continue;
    }
    prices[idx] = { ...existing, ...row };
    changed = true;
    applied += 1;
  }
  if (!changed) return { doc, changed: false, applied, ignored };
  const counts = {};
  for (const r of prices) counts[r.seller] = (counts[r.seller] ?? 0) + 1;
  return {
    doc: { ...doc, generatedAt: today, counts, prices },
    changed: true,
    applied,
    ignored,
  };
}

// -------------------------------------------------------------------- health
export function healthSignature(health) {
  return health.sellers.map((s) => `${s.seller}:${s.status}`).sort().join(';');
}

export function computeExitCode(health) {
  if (!health.sellers.length) return 1;
  return health.sellers.some((s) => s.status === 'ok') ? 0 : 1;
}

export function healthMarkdown(health) {
  const t = health.totals;
  const lines = [
    `## Kaffini price refresh — ${health.today}${health.dryRun ? ' (dry run)' : ''}`,
    '',
    `Sellers: ${t.ok} ok · ${t.blocked} blocked · ${t.error} error · ${t.skipped} skipped`
      + ` — rows refreshed ${t.rowsRefreshed}, rejected ${t.rowsRejected},`
      + ` prices changed ${t.pricesChanged}. Degraded: ${health.degraded ? 'yes' : 'no'}.`,
    ...(t.pagesCapped || t.budgetExhausted || t.sellersNoMatch
      ? [`Deferred: ${t.pagesCapped ?? 0} pages over cap`
        + `${t.budgetExhausted ? ', fetch budget exhausted (next slice continues oldest-first)' : ''}`
        + `${t.sellersNoMatch ? `, ${t.sellersNoMatch} seller(s) fetched but matched no structured price` : ''}.`]
      : []),
    '',
    '| Seller | Status | Pages | Rows refreshed | Rejected |',
    '|---|---|---|---|---|',
    ...health.sellers.map((s) =>
      `| ${s.seller} | ${s.status} | ${s.pagesFetched} | ${s.rowsRefreshed} | ${s.rowsRejected} |`),
    '',
    'Blocked sellers are stopped, never retried around. Rows nobody refreshed'
      + ' keep their recorded date and are stale-demoted in the app.',
  ];
  return `${lines.join('\n')}\n`;
}

// ------------------------------------------------------------------ fetching
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isCaptchaPage(body) {
  return CAPTCHA_MARKERS.some((re) => re.test(body.slice(0, 20000)));
}

export function createFetchPolicy({
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  random = Math.random,
  delayMs = 1500,
  timeoutMs = 15000,
  retries = 2,
  backoffBaseMs = 1000,
  // Hard cap on raw fetches this run (robots + pages + redirects +
  // retries). Workers Free allows 50 subrequests/invocation; the
  // Worker passes a bounded budget, Node defaults to unbounded.
  maxSubrequests = Infinity,
  heldHosts = new Set(),
} = {}) {
  const robotsCache = new Map(); // origin -> groups | null (unavailable => disallow)
  const pageCache = new Map(); // url -> { status, body, finalUrl }
  const blockedHosts = new Set();
  const blockEvidence = new Map();
  const seenHosts = new Set();
  let subrequestsUsed = 0;
  let budgetExhausted = false;

  // Read at most MAX_BODY_BYTES, streaming when possible so a huge
  // page cannot balloon Worker memory before the slice.
  async function readBodyCapped(res) {
    const reader = res.body?.getReader?.();
    if (!reader) {
      return typeof res.text === 'function'
        ? (await res.text()).slice(0, MAX_BODY_BYTES) : '';
    }
    const chunks = [];
    let total = 0;
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      chunks.push(value);
      if (total >= MAX_BODY_BYTES) {
        try { await reader.cancel(); } catch { /* already closed */ }
        break;
      }
    }
    for (const chunk of chunks) text += decoder.decode(chunk, { stream: true });
    return (text + decoder.decode()).slice(0, MAX_BODY_BYTES);
  }

  async function rawFetch(url) {
    if (subrequestsUsed >= maxSubrequests) {
      budgetExhausted = true;
      throw new BudgetExhaustedError(
        `fetch budget exhausted (${subrequestsUsed}/${maxSubrequests} subrequests)`);
    }
    subrequestsUsed += 1;
    const host = new URL(url).hostname.toLowerCase();
    if (seenHosts.has(host) && delayMs > 0) await sleep(delayMs);
    seenHosts.add(host);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml',
          'accept-language': 'ar-EG,ar;q=0.9,en;q=0.8',
        },
      });
      const body = await readBodyCapped(res);
      return { status: res.status, headers: res.headers, body };
    } finally {
      clearTimeout(timer);
    }
  }

  async function robotsFor(origin) {
    if (robotsCache.has(origin)) return robotsCache.get(origin);
    const host = new URL(origin).hostname.toLowerCase();
    let groups = null;
    try {
      const res = await rawFetch(`${origin}/robots.txt`);
      // Stop-on-block applies to robots.txt too: a 401/403/429 or a
      // challenge page there is the host refusing us, not "no robots
      // file, proceed to fetch the pages anyway".
      if (BLOCK_STATUSES.has(res.status) || isCaptchaPage(res.body)) {
        blockedHosts.add(host);
        blockEvidence.set(host,{status:res.status,host,retryAfter:res.headers?.get?.('retry-after') ?? null,challenge:isCaptchaPage(res.body)});
        throw new BlockedError(
          `blocked by ${host} on robots.txt (HTTP ${res.status})`,
          { status: res.status, host, retryAfter: res.headers?.get?.('retry-after') ?? null, challenge: isCaptchaPage(res.body) });
      }
      if (res.status === 200) groups = parseRobots(res.body);
      else if (res.status >= 400 && res.status < 500) groups = []; // no robots => allowed
      // 5xx / other: groups stays null => treat as disallow-all this run (RFC 9309)
    } catch (err) {
      if (err instanceof BlockedError || err instanceof BudgetExhaustedError) throw err;
      groups = null;
    }
    robotsCache.set(origin, groups);
    return groups;
  }

  // Throws BlockedError on block/captcha (caller stops the seller),
  // PolicySkipError on robots-disallow/social host (skip that page only),
  // Error after retries are exhausted; returns
  // { status, body, finalUrl } otherwise (including 404).
  async function fetchPage(url, { redirectDepth = 0 } = {}) {
    if (!isPublicHttpsUrl(url)) throw new Error(`refusing non-public URL: ${url}`);
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (heldHosts.has(host)) throw new BlockedError(`source host held for review/cooldown: ${host}`,{host,guarded:true});
    if (SKIPPED_HOSTS.has(host)) throw new PolicySkipError(`skipped host ${host}`);
    if (blockedHosts.has(host)) {
      throw new BlockedError(`host ${host} already blocked this run`, blockEvidence.get(host)??{host});
    }
    if (pageCache.has(url)) return pageCache.get(url);
    const groups = await robotsFor(parsed.origin);
    if (groups === null || !robotsAllows(groups, parsed.pathname)) {
      throw new PolicySkipError(`robots.txt disallows ${parsed.pathname} on ${host}`);
    }
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (attempt > 0) {
        const rawRetryAfter = lastError?.retryAfterSeconds;
        let retryAfter = Number(rawRetryAfter);
        if (!Number.isFinite(retryAfter) && rawRetryAfter) {
          const at = Date.parse(rawRetryAfter); // HTTP-date form
          if (Number.isFinite(at)) retryAfter = Math.max(0, (at - Date.now()) / 1000);
        }
        const backoff = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter, 60) * 1000
          : backoffBaseMs * 2 ** (attempt - 1) + Math.floor(random() * 250);
        await sleep(backoff);
      }
      let res;
      try {
        res = await rawFetch(url);
      } catch (err) {
        if (err instanceof BudgetExhaustedError) throw err;
        // Platform subrequest cap (if our own budget was mis-set):
        // retrying only burns the remaining budget. Stop cleanly.
        if (/too many subrequests/i.test(String(err?.message ?? err))) {
          budgetExhausted = true;
          throw new BudgetExhaustedError(String(err.message ?? err));
        }
        lastError = err; // network / timeout: transient
        continue;
      }
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers?.get?.('location');
        if (!location || redirectDepth >= 3) throw new Error(`redirect loop at ${url}`);
        const next = new URL(location, url).href;
        const result = await fetchPage(next, { redirectDepth: redirectDepth + 1 });
        pageCache.set(url, result);
        return result;
      }
      if (BLOCK_STATUSES.has(res.status) || isCaptchaPage(res.body)) {
        blockedHosts.add(host);
        blockEvidence.set(host,{status:res.status,host,retryAfter:res.headers?.get?.('retry-after') ?? null,challenge:isCaptchaPage(res.body)});
        throw new BlockedError(
          `blocked by ${host} (HTTP ${res.status}${isCaptchaPage(res.body) ? ', challenge page' : ''})`,
          { status: res.status, host, retryAfter: res.headers?.get?.('retry-after') ?? null, challenge: isCaptchaPage(res.body) },
        );
      }
      if (RETRY_STATUSES.has(res.status)) {
        lastError = new Error(`HTTP ${res.status} from ${host}`);
        lastError.retryAfterSeconds = res.headers?.get?.('retry-after');
        continue;
      }
      const result = { status: res.status, body: res.body, finalUrl: url };
      pageCache.set(url, result);
      return result;
    }
    throw lastError ?? new Error(`fetch failed: ${url}`);
  }

  return {
    fetchPage,
    blockedHosts,
    stats: () => ({
      subrequestsUsed,
      maxSubrequests: Number.isFinite(maxSubrequests) ? maxSubrequests : null,
      budgetExhausted,
    }),
  };
}


function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function runBuiltinSeller(seller, rows, ctx) {
  const entry = ctx.newEntry(seller);
  const byUrl = new Map();
  for (const row of rows) {
    if (!byUrl.has(row.sourceUrl)) byUrl.set(row.sourceUrl, []);
    byUrl.get(row.sourceUrl).push(row);
  }
  // Oldest observation first (URL tie-break for determinism): with a
  // per-seller cap and a per-run fetch budget, dataset order would
  // re-check the same first pages every run and starve the tail
  // (Carrefour has 33 recorded URLs vs a cap of 6-10). Oldest-first
  // makes every slice cover the stalest rows; refreshed rows move to
  // the back of the queue by their new observedAt.
  const oldestAt = (url) => byUrl.get(url)
    .reduce((min, r) => (r.observedAt < min ? r.observedAt : min), '9999-12-31');
  const urls = [...byUrl.keys()]
    .sort((a, b) => (oldestAt(a) < oldestAt(b) ? -1
      : oldestAt(a) > oldestAt(b) ? 1 : (a < b ? -1 : a > b ? 1 : 0)));
  const capped = urls.slice(0, ctx.maxPagesPerSeller);
  entry.pagesCapped = urls.length - capped.length;
  if (entry.pagesCapped > 0) {
    entry.errors.push({ kind: 'capped', message: `${entry.pagesCapped} pages over per-seller cap, deferred to a later slice (oldest first)` });
  }
  const refreshed = [];
  let fetchedAny = false;
  let skippedPages = 0;
  for (const url of capped) {
    // A page whose rows are ALL outside their flyer window today is
    // not fetched at all: refreshing from the old flyer would
    // resurrect an expired offer as a fresh price.
    const windowRows = byUrl.get(url).filter((row) =>
      (row.validTo && row.validTo < ctx.today)
      || (row.validFrom && row.validFrom > ctx.today));
    if (windowRows.length === byUrl.get(url).length) {
      entry.rowsSkippedWindow += windowRows.length;
      skippedPages += 1;
      continue;
    }
    let page;
    try {
      page = await ctx.policy.fetchPage(url);
    } catch (err) {
      if (err instanceof BudgetExhaustedError) {
        entry.budgetExhausted = true;
        entry.errors.push({ kind: 'budget', url, message: err.message });
        break;
      }
      if (err instanceof PolicySkipError) {
        skippedPages += 1;
        entry.errors.push({ kind: 'skipped-page', url, message: err.message });
        continue;
      }
      if (err instanceof BlockedError) {
        entry.status = err.guarded?'skipped':'blocked';
        entry.sourceHeld=Boolean(err.guarded);
        if (err.status!==null) entry.actualBlock={host:err.host,status:err.status,retryAfter:err.retryAfter,challenge:err.challenge};
        entry.errors.push({ kind: 'blocked', url, message: err.message });
        break; // stop-on-block: no more pages for this seller/host
      }
      entry.errors.push({ kind: 'fetch', url, message: String(err?.message ?? err) });
      continue;
    }
    if (page.status === 404 || page.status === 410) {
      entry.errors.push({ kind: 'gone', url, message: `HTTP ${page.status}` });
      continue;
    }
    if (page.status !== 200) {
      entry.errors.push({ kind: 'http', url, message: `HTTP ${page.status}` });
      continue;
    }
    fetchedAny = true;
    entry.pagesFetched += 1;
    const candidates = extractStructuredPrices(page.body);
    for (const row of byUrl.get(url)) {
      if ((row.validTo && row.validTo < ctx.today)
        || (row.validFrom && row.validFrom > ctx.today)) {
        entry.rowsSkippedWindow += 1;
        continue;
      }
      const match = matchStructuredPrice(candidates, row.productName, row.pack);
      if (!match) { entry.rowsRejected += 1; continue; }
      const ratio = match.priceEgp / row.priceEgp;
      if (ratio > PRICE_JUMP_FACTOR || ratio < 1 / PRICE_JUMP_FACTOR) {
        entry.rowsRejected += 1;
        entry.errors.push({
          kind: 'suspect-price', url,
          message: `${row.productName}: page ${match.priceEgp} vs recorded ${row.priceEgp} EGP, rejected`,
        });
        continue;
      }
      const clean = validateRow({
        ...row,
        priceEgp: match.priceEgp,
        sourceType: 'public_page_structured_data',
        observedAt: ctx.today,
        extractedAt: ctx.today,
        note: row.note ?? '',
      }, { today: ctx.today, seller });
      if (clean) refreshed.push(clean);
      else entry.rowsRejected += 1;
    }
  }
  if (entry.status !== 'blocked' && !entry.sourceHeld) {
    entry.status = fetchedAny ? 'ok'
      : (entry.budgetExhausted
        || (capped.length && skippedPages === capped.length) ? 'skipped' : 'error');
  }
  entry.rowsRefreshed = refreshed.length;
  return { entry, refreshed };
}

async function runModuleSeller(mod, ctx) {
  const entry = ctx.newEntry(mod.seller);
  if (mod.loadError) {
    entry.status = 'error';
    entry.errors.push({ kind: 'load', message: mod.loadError });
    return { entry, refreshed: [] };
  }
  let rows;
  try {
    rows = await withTimeout(
      Promise.resolve().then(() => mod.extract({
        today: ctx.today,
        fetchPage: ctx.policy.fetchPage,
        log: ctx.log,
      })),
      ctx.sellerTimeoutMs,
      `extractor ${mod.seller}`,
    );
  } catch (err) {
    entry.status = err instanceof BlockedError ? (err.guarded?'skipped':'blocked')
      : err instanceof BudgetExhaustedError ? 'skipped' : 'error';
    if (err instanceof BudgetExhaustedError) entry.budgetExhausted = true;
    if (err instanceof BlockedError && err.guarded) entry.sourceHeld=true;
    if (err instanceof BlockedError && err.status!==null) entry.actualBlock={host:err.host,status:err.status,retryAfter:err.retryAfter,challenge:err.challenge};
    entry.errors.push({ kind: entry.status, message: String(err?.message ?? err) });
    return { entry, refreshed: [] };
  }
  const refreshed = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const clean = validateRow(row, { today: ctx.today, seller: mod.seller });
    if (clean) refreshed.push(clean);
    else entry.rowsRejected += 1;
  }
  entry.status = 'ok';
  entry.rowsRefreshed = refreshed.length;
  return { entry, refreshed };
}

// Orchestrator. Pure apart from the injected fetch/sleep: takes the parsed
// data doc, returns { doc, changed, health }. CLI below owns file I/O.
export async function runPriceRefresh({
  doc,
  today = new Date().toISOString().slice(0, 10),
  dryRun = false,
  only = null,
  builtin = true,
  extractorModules = [],
  maxPagesPerSeller = 20,
  sellerTimeoutMs = 10 * 60 * 1000,
  log = () => {},
  policy = createFetchPolicy(),
  heldSellers = new Set(),
} = {}) {
  if (!doc || !Array.isArray(doc.prices)) throw new Error('data doc has no prices array');
  if (!isValidDateString(today)) throw new Error(`invalid today: ${today}`);
  const wanted = only?.length ? new Set(only) : null;
  const ctx = {
    today, policy, maxPagesPerSeller, sellerTimeoutMs, log,
    newEntry: (seller) => ({
      seller, status: 'error', pagesFetched: 0, pagesCapped: 0,
      rowsRefreshed: 0, rowsRejected: 0, rowsSkippedWindow: 0,
      budgetExhausted: false, durationMs: 0, errors: [],
    }),
  };
  const jobs = [];
  if (builtin) {
    const bySeller = new Map();
    for (const row of doc.prices) {
      if (!bySeller.has(row.seller)) bySeller.set(row.seller, []);
      bySeller.get(row.seller).push(row);
    }
    // Sellers with the oldest rows first, so a budgeted slice spends
    // its subrequests where staleness is worst instead of always
    // starting at the dataset's first seller (Amazon.eg, all stale,
    // used to eat the head of every run).
    const sellerOldest = ([, rows]) => rows
      .reduce((min, r) => (r.observedAt < min ? r.observedAt : min), '9999-12-31');
    const ordered = [...bySeller.entries()]
      .filter(([seller]) => !wanted || wanted.has(seller))
      .sort((a, b) => (sellerOldest(a) < sellerOldest(b) ? -1
        : sellerOldest(a) > sellerOldest(b) ? 1
          : (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
    for (const [seller, rows] of ordered) {
      jobs.push({ seller, run: () => runBuiltinSeller(seller, rows, ctx) });
    }
  }
  for (const mod of extractorModules) {
    if (!wanted || wanted.has(mod.seller)) {
      jobs.push({ seller: mod.seller, run: () => runModuleSeller(mod, ctx) });
    }
  }

  const sellers = [];
  const allRefreshed = [];
  let budgetSpent = false;
  for (const job of jobs) { // sequential: ordinary rate, per-seller isolation
    const started = Date.now();
    let result;
    if (heldSellers.has(job.seller)) {
      result={entry:{...ctx.newEntry(job.seller),status:'skipped',sourceHeld:true,errors:[{kind:'source-hold',message:'prior source refusal: held for review or cooldown'}]},refreshed:[]};
    } else if (budgetSpent) {
      // Budget gone: record the seller as skipped without touching
      // the network. The next slice re-orders by oldest row anyway.
      result = {
        entry: {
          ...ctx.newEntry(job.seller), status: 'skipped', budgetExhausted: true,
          errors: [{ kind: 'budget', message: 'fetch budget exhausted before this seller; deferred to next slice' }],
        },
        refreshed: [],
      };
    } else try {
      result = await job.run();
    } catch (err) { // a job must never take the run down with it
      result = {
        entry: {
          ...ctx.newEntry(job.seller), status: 'error',
          errors: [{ kind: 'crash', message: String(err?.message ?? err) }],
        },
        refreshed: [],
      };
    }
    if (result.entry.budgetExhausted) budgetSpent = true;
    result.entry.durationMs = Date.now() - started;
    result.entry.errors = result.entry.errors.slice(0, 5);
    sellers.push(result.entry);
    allRefreshed.push(...result.refreshed);
    log(`${result.entry.seller}: ${result.entry.status}`
      + ` refreshed=${result.entry.rowsRefreshed} rejected=${result.entry.rowsRejected}`);
  }

  const merged = mergePrices(doc, allRefreshed, { today });
  const fetchStats = typeof policy.stats === 'function'
    ? policy.stats() : { subrequestsUsed: null, maxSubrequests: null, budgetExhausted: budgetSpent };
  const totals = {
    sellers: sellers.length,
    ok: sellers.filter((s) => s.status === 'ok').length,
    blocked: sellers.filter((s) => s.status === 'blocked').length,
    held: sellers.filter((s) => s.sourceHeld).length,
    error: sellers.filter((s) => s.status === 'error').length,
    skipped: sellers.filter((s) => s.status === 'skipped').length,
    // Fetched pages but matched nothing: the seller is rotting
    // (layout change / aggregator page) even though status is 'ok'.
    sellersNoMatch: sellers.filter((s) => s.pagesFetched > 0 && s.rowsRefreshed === 0).length,
    pagesFetched: sellers.reduce((n, s) => n + s.pagesFetched, 0),
    pagesCapped: sellers.reduce((n, s) => n + (s.pagesCapped ?? 0), 0),
    rowsRefreshed: allRefreshed.length,
    rowsRejected: sellers.reduce((n, s) => n + s.rowsRejected, 0),
    rowsSkippedWindow: sellers.reduce((n, s) => n + (s.rowsSkippedWindow ?? 0), 0),
    subrequestsUsed: fetchStats.subrequestsUsed,
    maxSubrequests: fetchStats.maxSubrequests,
    budgetExhausted: Boolean(fetchStats.budgetExhausted || budgetSpent),
    pricesChanged: merged.changed ? merged.applied : 0,
  };
  const health = {
    generatedAt: new Date().toISOString(),
    today,
    dryRun,
    // Degraded is honest, not alarmist: blocked/error/no-match
    // sellers, a spent budget with sellers deferred, or zero rows
    // refreshed all mean coverage is not self-sustaining yet.
    degraded: totals.blocked > 0 || totals.held > 0 || totals.error > 0
      || totals.sellersNoMatch > 0 || totals.rowsRefreshed === 0
      || (totals.budgetExhausted && totals.skipped > 0),
    dataChanged: merged.changed,
    totals,
    sellers,
  };
  return { doc: merged.doc, changed: merged.changed, health };
}

