// Kaffini app client for the price API (lane J).
//
// Talks to the Cloudflare Worker (worker/index.mjs) when a baseUrl is
// configured, and falls back — deterministically — to the bundled
// data/extracted-prices.json the app already ships. "Deterministically"
// means: same bundled dataset + same filters + same date => identical
// rows in identical order, computed by the same pure core the Worker
// uses (src/price-api-core.mjs). The fallback is labelled
// source:'bundled-fallback' with a fallbackReason, so the UI can say
// prices may be older; it is never dressed up as a live answer.
//
// Fallback triggers (only these): no baseUrl, network error, timeout,
// non-2xx, invalid JSON, schema mismatch, or a payload whose rows all
// fail provenance validation. An honest empty result (count 0 for an
// ingredient with no extracted rows) is NOT a failure and is returned
// as-is — masking it with bundled data would hide the truth, and where
// no extracted price exists the app keeps its labelled fictional price.
//
// No secrets live here, ever: the API is public read-only GET, so the
// client sends no keys/tokens. Anything secret stays server-side
// (`wrangler secret`), per docs/PRICE-API-DEPLOY.md.
//
// In-memory cache: per client instance, TTL-bounded, with ETag
// revalidation (If-None-Match; a 304 reuses the cached body). This is
// a courtesy to the free tier and to the user's data plan, not a
// correctness mechanism — stale demotion is computed from observedAt
// on every answer, cached or not.

import {
  PRICE_API_SCHEMA,
  normalizePriceDataset,
  normalizePriceRow,
  queryPrices,
  buildPriceManifest,
  priceApiDateStr,
} from './price-api-core.mjs';

export class PriceApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PriceApiError';
    this.code = code;
  }
}

const DEFAULT_TIMEOUT_MS = 5000;
// Hard cap on an API answer body: 1000 price rows are ~0.5 MB; anything
// far beyond that is a broken/hostile endpoint, not data to buffer.
export const PRICE_API_MAX_BODY_BYTES = 2 * 1024 * 1024;
const DEFAULT_CACHE_TTL_MS = 300_000; // 5 min, matches Worker max-age

// Pure offline query over the bundled dataset — exported for the app's
// no-network path and for tests. Returns the same shape the Worker
// serves, minus transport fields.
export function queryBundledPrices(bundledData, filters = {}, opts = {}) {
  const dataset = normalizePriceDataset(bundledData ?? null);
  const asOf = opts.asOf ?? priceApiDateStr((opts.now?.() ?? new Date()).getTime());
  const result = queryPrices(dataset, {...filters, asOf});
  return {
    schema: PRICE_API_SCHEMA,
    ok: true,
    source: opts.source ?? 'bundled',
    ...(opts.fallbackReason ? {fallbackReason: opts.fallbackReason} : {}),
    asOf: result.asOf,
    generatedAt: dataset.generatedAt,
    datasetVersion: dataset.datasetVersion,
    filters: result.filters,
    totalMatched: result.totalMatched,
    count: result.prices.length,
    prices: result.prices,
  };
}

export function bundledManifest(bundledData, opts = {}) {
  const dataset = normalizePriceDataset(bundledData ?? null);
  const asOf = opts.asOf ?? priceApiDateStr((opts.now?.() ?? new Date()).getTime());
  return {
    ...buildPriceManifest(dataset, {asOf}),
    source: opts.source ?? 'bundled',
    ...(opts.fallbackReason ? {fallbackReason: opts.fallbackReason} : {}),
  };
}

// Validate a Worker /api/prices payload before trusting it. Rows are
// re-run through the same provenance validation as bundled rows; a row
// without seller/source/date is dropped, never repaired. Returns the
// payload with only valid rows, or null if the payload itself is not
// a price-API answer.
function validatePricesPayload(payload) {
  if (!payload || typeof payload !== 'object' || payload.schema !== PRICE_API_SCHEMA
      || payload.ok !== true || !Array.isArray(payload.prices)) return null;
  const prices = [];
  for (const raw of payload.prices) {
    const row = normalizePriceRow(raw);
    if (!row) continue;
    prices.push({
      ...row,
      freshness: ['fresh', 'stale', 'unknown'].includes(raw.freshness) ? raw.freshness : 'unknown',
      ageDays: Number.isSafeInteger(raw.ageDays) ? raw.ageDays : null,
      demoted: raw.demoted === true,
      sourceLabel: raw.sourceLabel && typeof raw.sourceLabel.ar === 'string'
        && typeof raw.sourceLabel.en === 'string'
        ? raw.sourceLabel
        : {ar: `${row.seller} · ${row.observedAt}`, en: `${row.seller} · ${row.observedAt}`},
    });
  }
  // Rows arrived but none survived validation: the payload is broken,
  // not empty. Signal fallback instead of serving a silent zero.
  if (payload.prices.length > 0 && prices.length === 0) return null;
  return {...payload, prices, count: prices.length};
}

function validateManifestPayload(payload) {
  if (!payload || typeof payload !== 'object' || payload.schema !== PRICE_API_SCHEMA
      || typeof payload.datasetVersion !== 'string' || !payload.counts) return null;
  return payload;
}

async function readJsonCapped(response) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > PRICE_API_MAX_BODY_BYTES) {
    throw new PriceApiError('payload_too_large', 'Price API answer too large');
  }
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > PRICE_API_MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new PriceApiError('payload_too_large', 'Price API answer too large');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  return response.json();
}

// createPriceApiClient({baseUrl, bundledData, fetchImpl, now,
//                       timeoutMs, cacheTtlMs})
// baseUrl: e.g. 'https://kaffini-prices.<subdomain>.workers.dev'
//          (omit/empty => bundled-only mode, still fully functional).
// bundledData: the parsed data/extracted-prices.json object.
// fetchImpl/now are injectable for tests; production uses globals.
export function createPriceApiClient(opts = {}) {
  const baseUrl = typeof opts.baseUrl === 'string' && opts.baseUrl.trim()
    ? opts.baseUrl.trim().replace(/\/+$/, '') : null;
  const bundledData = opts.bundledData ?? null;
  const fetchImpl = opts.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  const now = opts.now ?? (() => new Date());
  const timeoutMs = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
    ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
  const cacheTtlMs = Number.isFinite(opts.cacheTtlMs) && opts.cacheTtlMs >= 0
    ? opts.cacheTtlMs : DEFAULT_CACHE_TTL_MS;
  const cache = new Map(); // url -> {atMs, etag, body}

  async function fetchJson(url) {
    const cached = cache.get(url);
    if (cached && now().getTime() - cached.atMs < cacheTtlMs) {
      return {body: cached.body, fromCache: true};
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...(cached?.etag ? {'If-None-Match': cached.etag} : {}),
        },
        ...(controller ? {signal: controller.signal} : {}),
      });
    } catch (err) {
      if (timer) clearTimeout(timer);
      throw new PriceApiError(
        err?.name === 'AbortError' ? 'timeout' : 'network_error',
        `Price API request failed: ${err?.message ?? err}`,
      );
    }
    // The timeout stays armed while the body is read: clearing it at
    // headers would let a slow-drip body hang the caller forever.
    try {
      if (response.status === 304 && cached) {
        cached.atMs = now().getTime();
        return {body: cached.body, fromCache: true};
      }
      if (!response.ok) {
        throw new PriceApiError(`http_${response.status}`,
          `Price API answered HTTP ${response.status}`);
      }
      let body;
      try {
        body = await readJsonCapped(response);
      } catch (err) {
        if (err instanceof PriceApiError) throw err;
        if (err?.name === 'AbortError') {
          throw new PriceApiError('timeout', 'Price API body timed out');
        }
        throw new PriceApiError('invalid_json', 'Price API did not return JSON');
      }
      const etag = response.headers?.get?.('etag') ?? null;
      cache.set(url, {atMs: now().getTime(), etag, body});
      return {body, fromCache: false};
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function fallbackOrThrow(err, makeBundled) {
    if (bundledData == null) throw err;
    return makeBundled(err.code ?? 'fetch_failed');
  }

  return {
    // GET /api/prices with deterministic bundled fallback.
    async getPrices(filters = {}) {
      if (!baseUrl) {
        return queryBundledPrices(bundledData, filters, {now, source: 'bundled'});
      }
      const params = new URLSearchParams();
      if (filters.ingredient) params.set('ingredient', filters.ingredient);
      if (filters.seller) params.set('seller', filters.seller);
      if (filters.includeStale === false) params.set('includeStale', 'false');
      if (filters.limit) params.set('limit', String(filters.limit));
      const qs = params.toString();
      try {
        const {body, fromCache} = await fetchJson(`${baseUrl}/api/prices${qs ? `?${qs}` : ''}`);
        const valid = validatePricesPayload(body);
        if (!valid) throw new PriceApiError('schema_mismatch', 'Price API payload failed validation');
        return {...valid, source: 'api', ...(fromCache ? {fromCache: true} : {})};
      } catch (err) {
        return fallbackOrThrow(err, (reason) => queryBundledPrices(
          bundledData, filters, {now, source: 'bundled-fallback', fallbackReason: reason},
        ));
      }
    },

    // GET /api/prices/manifest — poll this; refetch prices only when
    // datasetVersion changes.
    async getManifest() {
      if (!baseUrl) return bundledManifest(bundledData, {now, source: 'bundled'});
      try {
        const {body, fromCache} = await fetchJson(`${baseUrl}/api/prices/manifest`);
        const valid = validateManifestPayload(body);
        if (!valid) throw new PriceApiError('schema_mismatch', 'Manifest payload failed validation');
        return {...valid, source: 'api', ...(fromCache ? {fromCache: true} : {})};
      } catch (err) {
        return fallbackOrThrow(err, (reason) => bundledManifest(
          bundledData, {now, source: 'bundled-fallback', fallbackReason: reason},
        ));
      }
    },

    // GET /api/health — no bundled substitute for liveness: if the API
    // is unreachable this reports ok:false instead of pretending.
    async getHealth() {
      if (!baseUrl) return {ok: false, source: 'bundled', error: {code: 'no_base_url'}};
      try {
        const {body} = await fetchJson(`${baseUrl}/api/health`);
        return {...body, source: 'api'};
      } catch (err) {
        return {ok: false, source: 'api', error: {code: err.code ?? 'fetch_failed'}};
      }
    },

    clearCache() { cache.clear(); },
  };
}
