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
// Policy (unchanged from the runner, Ahmed 2026-12-27): re-check only
// the public sourceUrls already recorded in the dataset, sequentially
// at an ordinary rate, robots.txt respected, honest User-Agent,
// stop-on-block per seller/host (401/403/429/captcha: no retry, no
// workaround), and refresh a row ONLY from structured price data
// (JSON-LD Product offers / og:price meta / microdata) in EGP whose
// product name confidently matches the recorded product. A price is
// never invented, estimated, or scraped from loose text; rows nobody
// refreshed keep their recorded date and stale-demote in the app.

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
  constructor(message, { status = null, host = null } = {}) {
    super(message);
    this.name = 'BlockedError';
    this.status = status;
    this.host = host;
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

function priceFromOffer(offer) {
  if (!offer || typeof offer !== 'object') return null;
  const currency = offer.priceCurrency
    ?? offer.priceSpecification?.priceCurrency ?? null;
  if (currency && String(currency).toUpperCase() !== 'EGP') return null;
  const raw = offer.price ?? offer.lowPrice ?? offer.priceSpecification?.price;
  const price = Number(String(raw ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(price) && price > 0 && price <= MAX_PRICE_EGP ? price : null;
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
  for (const key of ['@graph', 'itemListElement', 'item', 'mainEntity']) {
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
  const metaPrice = Number(meta('product:price:amount') || meta('og:price:amount'));
  const metaCurrency = meta('product:price:currency') || meta('og:price:currency');
  const ogTitle = meta('og:title');
  if (Number.isFinite(metaPrice) && metaPrice > 0 && metaPrice <= MAX_PRICE_EGP
    && (!metaCurrency || metaCurrency.toUpperCase() === 'EGP') && ogTitle) {
    out.push({ name: ogTitle, priceEgp: metaPrice });
  }
  const micro = text.match(/itemprop=["']price["'][^>]*content=["']([0-9.]+)["']/i)
    ?? text.match(/content=["']([0-9.]+)["'][^>]*itemprop=["']price["']/i);
  const microCurrency = text.match(/itemprop=["']priceCurrency["'][^>]*content=["']([^"']+)["']/i)?.[1];
  if (micro && ogTitle && (!microCurrency || microCurrency.toUpperCase() === 'EGP')) {
    const price = Number(micro[1]);
    if (Number.isFinite(price) && price > 0 && price <= MAX_PRICE_EGP) {
      out.push({ name: ogTitle, priceEgp: price });
    }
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

// Confident match only: most of the recorded product's significant tokens
// must appear in the page product's name (and at least two, unless the
// recorded name has just one). Ambiguous listings refresh nothing.
export function matchStructuredPrice(candidates, productName) {
  const wanted = nameTokens(productName);
  if (!wanted.size || !candidates?.length) return null;
  let best = null;
  for (const c of candidates) {
    const have = nameTokens(c.name);
    const hits = [...wanted].filter((t) => have.has(t)).length;
    const ratio = hits / wanted.size;
    if (hits >= Math.min(2, wanted.size) && ratio >= 0.6
      && (!best || ratio > best.ratio)) {
      best = { ...c, ratio };
    }
  }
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
} = {}) {
  const robotsCache = new Map(); // origin -> groups | null (unavailable => disallow)
  const pageCache = new Map(); // url -> { status, body, finalUrl }
  const blockedHosts = new Set();
  const seenHosts = new Set();

  async function rawFetch(url) {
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
      const body = typeof res.text === 'function'
        ? (await res.text()).slice(0, MAX_BODY_BYTES) : '';
      return { status: res.status, headers: res.headers, body };
    } finally {
      clearTimeout(timer);
    }
  }

  async function robotsFor(origin) {
    if (robotsCache.has(origin)) return robotsCache.get(origin);
    let groups = null;
    try {
      const res = await rawFetch(`${origin}/robots.txt`);
      if (res.status === 200) groups = parseRobots(res.body);
      else if (res.status >= 400 && res.status < 500) groups = []; // no robots => allowed
      // 5xx / other: groups stays null => treat as disallow-all this run (RFC 9309)
    } catch {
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
    if (SKIPPED_HOSTS.has(host)) throw new PolicySkipError(`skipped host ${host}`);
    if (blockedHosts.has(host)) {
      throw new BlockedError(`host ${host} already blocked this run`, { host });
    }
    if (pageCache.has(url)) return pageCache.get(url);
    const groups = await robotsFor(parsed.origin);
    if (groups === null || !robotsAllows(groups, parsed.pathname)) {
      throw new PolicySkipError(`robots.txt disallows ${parsed.pathname} on ${host}`);
    }
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (attempt > 0) {
        const retryAfter = Number(lastError?.retryAfterSeconds);
        const backoff = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter, 60) * 1000
          : backoffBaseMs * 2 ** (attempt - 1) + Math.floor(random() * 250);
        await sleep(backoff);
      }
      let res;
      try {
        res = await rawFetch(url);
      } catch (err) {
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
        throw new BlockedError(
          `blocked by ${host} (HTTP ${res.status}${isCaptchaPage(res.body) ? ', challenge page' : ''})`,
          { status: res.status, host },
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

  return { fetchPage, blockedHosts };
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
  const urls = [...byUrl.keys()];
  const capped = urls.slice(0, ctx.maxPagesPerSeller);
  if (urls.length > capped.length) {
    entry.errors.push({ kind: 'capped', message: `${urls.length - capped.length} pages over per-seller cap, not fetched` });
  }
  const refreshed = [];
  let fetchedAny = false;
  let skippedPages = 0;
  for (const url of capped) {
    let page;
    try {
      page = await ctx.policy.fetchPage(url);
    } catch (err) {
      if (err instanceof PolicySkipError) {
        skippedPages += 1;
        entry.errors.push({ kind: 'skipped-page', url, message: err.message });
        continue;
      }
      if (err instanceof BlockedError) {
        entry.status = 'blocked';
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
      const match = matchStructuredPrice(candidates, row.productName);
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
  if (entry.status !== 'blocked') {
    entry.status = fetchedAny ? 'ok'
      : (capped.length && skippedPages === capped.length ? 'skipped' : 'error');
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
    entry.status = err instanceof BlockedError ? 'blocked' : 'error';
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
} = {}) {
  if (!doc || !Array.isArray(doc.prices)) throw new Error('data doc has no prices array');
  if (!isValidDateString(today)) throw new Error(`invalid today: ${today}`);
  const wanted = only?.length ? new Set(only) : null;
  const ctx = {
    today, policy, maxPagesPerSeller, sellerTimeoutMs, log,
    newEntry: (seller) => ({
      seller, status: 'error', pagesFetched: 0, rowsRefreshed: 0,
      rowsRejected: 0, durationMs: 0, errors: [],
    }),
  };
  const jobs = [];
  if (builtin) {
    const bySeller = new Map();
    for (const row of doc.prices) {
      if (!bySeller.has(row.seller)) bySeller.set(row.seller, []);
      bySeller.get(row.seller).push(row);
    }
    for (const [seller, rows] of bySeller) {
      if (!wanted || wanted.has(seller)) jobs.push(() => runBuiltinSeller(seller, rows, ctx));
    }
  }
  for (const mod of extractorModules) {
    if (!wanted || wanted.has(mod.seller)) jobs.push(() => runModuleSeller(mod, ctx));
  }

  const sellers = [];
  const allRefreshed = [];
  for (const job of jobs) { // sequential: ordinary rate, per-seller isolation
    const started = Date.now();
    let result;
    try {
      result = await job();
    } catch (err) { // a job must never take the run down with it
      result = {
        entry: {
          ...ctx.newEntry('unknown'), status: 'error',
          errors: [{ kind: 'crash', message: String(err?.message ?? err) }],
        },
        refreshed: [],
      };
    }
    result.entry.durationMs = Date.now() - started;
    result.entry.errors = result.entry.errors.slice(0, 5);
    sellers.push(result.entry);
    allRefreshed.push(...result.refreshed);
    log(`${result.entry.seller}: ${result.entry.status}`
      + ` refreshed=${result.entry.rowsRefreshed} rejected=${result.entry.rowsRejected}`);
  }

  const merged = mergePrices(doc, allRefreshed, { today });
  const totals = {
    sellers: sellers.length,
    ok: sellers.filter((s) => s.status === 'ok').length,
    blocked: sellers.filter((s) => s.status === 'blocked').length,
    error: sellers.filter((s) => s.status === 'error').length,
    skipped: sellers.filter((s) => s.status === 'skipped').length,
    pagesFetched: sellers.reduce((n, s) => n + s.pagesFetched, 0),
    rowsRefreshed: allRefreshed.length,
    rowsRejected: sellers.reduce((n, s) => n + s.rowsRejected, 0),
    pricesChanged: merged.changed ? merged.applied : 0,
  };
  const health = {
    generatedAt: new Date().toISOString(),
    today,
    dryRun,
    degraded: totals.blocked > 0 || totals.error > 0 || totals.rowsRefreshed === 0,
    dataChanged: merged.changed,
    totals,
    sellers,
  };
  return { doc: merged.doc, changed: merged.changed, health };
}

