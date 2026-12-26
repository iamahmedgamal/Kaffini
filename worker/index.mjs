// Kaffini price API — Cloudflare Worker (free tier), lane J.
//
// Routes (read-only; there is deliberately no write endpoint):
//   GET /api/health            liveness + dataset summary, no-store
//   GET /api/prices            ?ingredient=&seller=&includeStale=&limit=&asOf=
//   GET /api/prices/manifest   counts/sellers/ingredients + datasetVersion
// HEAD mirrors GET headers; OPTIONS answers CORS preflight; anything
// else is a JSON 404, non-GET a JSON 405.
//
// Data precedence, highest first — first source that yields at least one
// valid row wins, and the winner is named in every response
// (dataSource + X-Kaffini-Data-Source), never silently swapped:
//   1. KV binding PRICES_KV, key 'extracted-prices.json'   (optional)
//   2. R2 binding PRICES_R2, key 'extracted-prices.json'   (optional)
//   3. Bundled data/extracted-prices.json, imported by worker/entry.mjs
//      and injected here as deps.bundledData. This is the deterministic
//      fallback: with no bindings at all the Worker still serves the
//      exact dataset that shipped in the repo, byte for byte.
// A bound-but-broken KV/R2 object (bad JSON, zero valid rows) falls back
// to the bundled dataset and says so (fallbackReason) instead of serving
// an empty or invented price list. No price is ever invented here.
//
// Caching, two layers, both free:
//   - HTTP: Cache-Control public + s-maxage + stale-while-revalidate /
//     stale-if-error (src/price-api-core.mjs PRICE_API_CACHE), strong
//     ETag over the body, If-None-Match -> 304, Last-Modified from the
//     dataset generatedAt.
//   - Edge: caches.default when the runtime provides it (guarded; Node
//     tests inject a fake or none). Health and errors are never cached.
//   - Isolate memory: the loaded dataset is memoised for
//     DATASET_MEMO_MS so a hot isolate does not re-read KV/R2 per hit.
//
// Cron (scheduled handler, see worker/wrangler.toml [triggers]):
//   The cron NEVER scrapes a seller and NEVER writes prices. Extraction
//   stays with the coordinator that regenerates extracted-prices.json
//   (docs/PRICE-EXTRACTION.md); the cron only (a) reloads + validates
//   the current dataset, (b) if KV is bound, writes 'manifest.json' and
//   'last-cron.json' bookkeeping, and (c) if env.SELF_URL is set, warms
//   the edge cache by fetching its own manifest. Refreshing prices =
//   deploy a new bundled JSON, or `wrangler kv key put` /
//   `wrangler r2 object put` a new extracted-prices.json (Ahmed /
//   coordinator, docs/PRICE-API-DEPLOY.md). No public write path exists.
//
// Secrets: none are required. If a future extraction source needs a key,
// it goes in `wrangler secret put` (server-side only) and is read from
// env here — never in the app client, never in the repo. The app only
// ever calls these public GET routes; CORS is read-only.
//
// This module is runtime-agnostic (standard Request/Response) so Node
// tests drive it with injected data/fetch/cache/clock. worker/entry.mjs
// is the thin Cloudflare entry that injects the bundled JSON.

import {
  PRICE_API_SCHEMA,
  PRICE_API_STALE_DAYS,
  PRICE_API_MAX_LIMIT,
  normalizePriceDataset,
  queryPrices,
  buildPriceManifest,
  priceCacheControl,
  priceEtag,
  priceApiDateMs,
  priceApiDateStr,
} from '../src/price-api-core.mjs';

export const PRICE_KV_KEY = 'extracted-prices.json';
export const PRICE_MANIFEST_KV_KEY = 'manifest.json';
export const PRICE_CRON_KV_KEY = 'last-cron.json';
export const DATASET_MEMO_MS = 300_000; // 5 min per isolate

const jsonResponse = (bodyText, status, headers) => new Response(
  status === 304 ? null : bodyText,
  {status, headers},
);

function corsHeaders(env) {
  const origin = typeof env?.ALLOWED_ORIGIN === 'string' && env.ALLOWED_ORIGIN.trim()
    ? env.ALLOWED_ORIGIN.trim() : '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Accept, If-None-Match',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function parseBoolParam(value, name) {
  if (value === null) return {ok: true, value: undefined};
  const v = value.trim().toLowerCase();
  if (['true', '1', 'yes'].includes(v)) return {ok: true, value: true};
  if (['false', '0', 'no'].includes(v)) return {ok: true, value: false};
  return {ok: false, error: `${name} must be true or false`};
}

function parsePricesQuery(searchParams) {
  const includeStale = parseBoolParam(searchParams.get('includeStale'), 'includeStale');
  if (!includeStale.ok) return includeStale;
  let limit;
  const rawLimit = searchParams.get('limit');
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit.trim())) return {ok: false, error: 'limit must be a positive integer'};
    limit = Number(rawLimit);
    if (limit < 1 || limit > PRICE_API_MAX_LIMIT) {
      return {ok: false, error: `limit must be between 1 and ${PRICE_API_MAX_LIMIT}`};
    }
  }
  const asOf = searchParams.get('asOf');
  if (asOf !== null && priceApiDateMs(asOf) === null) {
    return {ok: false, error: 'asOf must be a real YYYY-MM-DD date'};
  }
  const ingredient = searchParams.get('ingredient');
  const seller = searchParams.get('seller');
  if (ingredient !== null && ingredient.length > 100) return {ok: false, error: 'ingredient too long'};
  if (seller !== null && seller.length > 120) return {ok: false, error: 'seller too long'};
  return {
    ok: true,
    value: {
      ingredient: ingredient ?? undefined,
      seller: seller ?? undefined,
      includeStale: includeStale.value,
      limit,
      asOf: asOf ?? undefined,
    },
  };
}

// Create a Worker handler set with injected dependencies.
// deps: {bundledData, now?: () => Date, fetchImpl?, cacheImpl?, logger?}
// cacheImpl: {match(request), put(request, response)} — caches.default
// shape. Defaults to globalThis.caches?.default when present.
export function createPriceWorker(deps = {}) {
  const now = deps.now ?? (() => new Date());
  const fetchImpl = deps.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  const logger = deps.logger ?? console;
  const bundled = normalizePriceDataset(deps.bundledData ?? null);
  let memo = null; // {atMs, dataset, dataSource, fallbackReason}

  async function readBoundDataset(env) {
    // Returns {dataset, dataSource} or {fallbackReason} or null (no binding).
    if (env?.PRICES_KV?.get) {
      try {
        const raw = await env.PRICES_KV.get(PRICE_KV_KEY, 'json');
        if (raw == null) return {fallbackReason: 'kv_key_missing'};
        const dataset = normalizePriceDataset(raw);
        return dataset.prices.length
          ? {dataset, dataSource: 'kv'}
          : {fallbackReason: 'kv_dataset_empty_or_invalid'};
      } catch {
        return {fallbackReason: 'kv_read_failed'};
      }
    }
    if (env?.PRICES_R2?.get) {
      try {
        const object = await env.PRICES_R2.get(PRICE_KV_KEY);
        if (!object) return {fallbackReason: 'r2_key_missing'};
        const dataset = normalizePriceDataset(JSON.parse(await object.text()));
        return dataset.prices.length
          ? {dataset, dataSource: 'r2'}
          : {fallbackReason: 'r2_dataset_empty_or_invalid'};
      } catch {
        return {fallbackReason: 'r2_read_failed'};
      }
    }
    return null;
  }

  async function loadDataset(env, {force = false} = {}) {
    const atMs = now().getTime();
    if (!force && memo && atMs - memo.atMs < DATASET_MEMO_MS) return memo;
    const bound = await readBoundDataset(env);
    memo = bound?.dataset
      ? {atMs, dataset: bound.dataset, dataSource: bound.dataSource, fallbackReason: null}
      : {
        atMs,
        dataset: bundled,
        dataSource: 'bundled',
        fallbackReason: bound?.fallbackReason ?? null,
      };
    return memo;
  }

  function baseHeaders(env, loaded, kind) {
    const ttlOverride = Number(env?.PRICE_CACHE_TTL_SECONDS);
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': priceCacheControl(kind, Number.isSafeInteger(ttlOverride) ? ttlOverride : undefined),
      'X-Kaffini-Data-Source': loaded.dataSource,
      'X-Kaffini-Dataset-Version': loaded.dataset.datasetVersion,
      ...corsHeaders(env),
    };
    if (loaded.dataset.generatedAt) {
      headers['Last-Modified'] = new Date(`${loaded.dataset.generatedAt}T00:00:00Z`).toUTCString();
    }
    return headers;
  }

  // Serve a JSON body with ETag/304 + HEAD handling. Returns the
  // response plus a cloneable body for the edge cache.
  function serveJson(request, body, headers) {
    const bodyText = JSON.stringify(body);
    const etag = priceEtag(bodyText);
    const all = {...headers, ETag: etag};
    const ifNoneMatch = request.headers.get('if-none-match');
    if (ifNoneMatch && ifNoneMatch.split(',').map((t) => t.trim()).includes(etag)) {
      return {response: jsonResponse('', 304, all), bodyText, etag, cacheable: false};
    }
    if (request.method === 'HEAD') {
      return {
        response: new Response(null, {status: 200, headers: {...all, 'Content-Length': String(new TextEncoder().encode(bodyText).length)}}),
        bodyText, etag, cacheable: false,
      };
    }
    return {response: jsonResponse(bodyText, 200, all), bodyText, etag, cacheable: true};
  }

  function errorResponse(request, env, status, code, message) {
    const body = {schema: PRICE_API_SCHEMA, ok: false, error: {code, message}};
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...(status === 405 ? {Allow: 'GET, HEAD, OPTIONS'} : {}),
        ...corsHeaders(env),
      },
    });
  }

  async function handleFetch(request, env = {}, ctx = {}) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS') {
      return new Response(null, {status: 204, headers: corsHeaders(env)});
    }
    const routes = ['/api/health', '/api/prices', '/api/prices/manifest'];
    if (!routes.includes(path)) {
      return errorResponse(request, env, 404, 'not_found',
        `No such route. Available: ${routes.join(', ')}`);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return errorResponse(request, env, 405, 'method_not_allowed',
        'This API is read-only: use GET.');
    }

    const asOfParam = url.searchParams.get('asOf');
    if (asOfParam !== null && priceApiDateMs(asOfParam) === null) {
      return errorResponse(request, env, 400, 'bad_request', 'asOf must be a real YYYY-MM-DD date');
    }
    const asOf = asOfParam ?? priceApiDateStr(now().getTime());
    const loaded = await loadDataset(env);
    const {dataset, dataSource, fallbackReason} = loaded;

    if (path === '/api/health') {
      const manifest = buildPriceManifest(dataset, {asOf});
      const {response} = serveJson(request, {
        schema: PRICE_API_SCHEMA,
        ok: true,
        service: 'kaffini-prices',
        asOf,
        dataSource,
        ...(fallbackReason ? {fallbackReason} : {}),
        generatedAt: dataset.generatedAt,
        datasetVersion: dataset.datasetVersion,
        staleAfterDays: PRICE_API_STALE_DAYS,
        counts: manifest.counts,
      }, baseHeaders(env, loaded, 'health'));
      return response;
    }

    // Edge cache: only plain GETs of the two cacheable routes, keyed by
    // the canonicalised URL (sorted params) so ?a=1&b=2 and ?b=2&a=1
    // share one entry. Guarded: absent/broken cache is never fatal.
    const cache = deps.cacheImpl ?? globalThis.caches?.default ?? null;
    let cacheKey = null;
    // Skip the edge cache when the answer depends on request headers
    // the cache key does not carry: a specific ALLOWED_ORIGIN (the
    // stored CORS header would be wrong for other origins) or an
    // If-None-Match revalidation (serveJson must get to answer 304).
    const originSpecific = typeof env?.ALLOWED_ORIGIN === 'string'
      && env.ALLOWED_ORIGIN.trim() && env.ALLOWED_ORIGIN.trim() !== '*';
    if (cache && request.method === 'GET' && !originSpecific
        && !request.headers.get('if-none-match')) {
      const canonical = new URL(url);
      canonical.search = [...url.searchParams.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
      cacheKey = new Request(canonical.toString(), {method: 'GET'});
      try {
        const hit = await cache.match(cacheKey);
        if (hit) return hit;
      } catch { /* cache is an optimisation, not a dependency */ }
    }

    let served;
    if (path === '/api/prices/manifest') {
      served = serveJson(request, {
        ...buildPriceManifest(dataset, {asOf}),
        dataSource,
        ...(fallbackReason ? {fallbackReason} : {}),
      }, baseHeaders(env, loaded, 'manifest'));
    } else {
      const parsed = parsePricesQuery(url.searchParams);
      if (!parsed.ok) return errorResponse(request, env, 400, 'bad_request', parsed.error);
      const result = queryPrices(dataset, {...parsed.value, asOf});
      served = serveJson(request, {
        schema: PRICE_API_SCHEMA,
        ok: true,
        asOf: result.asOf,
        generatedAt: dataset.generatedAt,
        datasetVersion: dataset.datasetVersion,
        dataSource,
        ...(fallbackReason ? {fallbackReason} : {}),
        staleAfterDays: PRICE_API_STALE_DAYS,
        filters: result.filters,
        totalMatched: result.totalMatched,
        count: result.prices.length,
        prices: result.prices,
        note: 'Extracted snapshots with seller + sourceUrl + observedAt on every row; '
          + 'stale rows are demoted below fresh ones and labelled. Not live shelf prices.',
      }, baseHeaders(env, loaded, 'prices'));
    }

    if (cache && cacheKey && served.cacheable) {
      const toCache = new Response(served.bodyText, {
        status: 200,
        headers: served.response.headers,
      });
      const put = Promise.resolve(cache.put(cacheKey, toCache)).catch(() => {});
      if (ctx?.waitUntil) ctx.waitUntil(put); else await put;
    }
    return served.response;
  }

  // Cron entry. Design contract (see header): validate + bookkeep +
  // warm; never scrape, never write prices, never invent a row.
  async function handleScheduled(event = {}, env = {}, ctx = {}) {
    const loaded = await loadDataset(env, {force: true});
    const asOf = priceApiDateStr(now().getTime());
    const manifest = buildPriceManifest(loaded.dataset, {asOf});
    const summary = {
      ok: loaded.dataset.prices.length > 0,
      ranAt: now().toISOString(),
      cron: event.cron ?? null,
      dataSource: loaded.dataSource,
      ...(loaded.fallbackReason ? {fallbackReason: loaded.fallbackReason} : {}),
      datasetVersion: loaded.dataset.datasetVersion,
      generatedAt: loaded.dataset.generatedAt,
      counts: manifest.counts,
      kvBookkeeping: false,
      cacheWarmed: false,
    };
    if (typeof env?.SELF_URL === 'string' && env.SELF_URL.trim()) {
      try {
        const warm = await fetchImpl(
          `${env.SELF_URL.replace(/\/+$/, '')}/api/prices/manifest`,
          {headers: {Accept: 'application/json'}},
        );
        summary.cacheWarmed = warm.ok === true;
      } catch (err) {
        logger.warn?.('kaffini-prices cron: cache warm failed', String(err));
      }
    }
    if (env?.PRICES_KV?.put) {
      try {
        await env.PRICES_KV.put(PRICE_MANIFEST_KV_KEY, JSON.stringify({
          ...manifest, dataSource: loaded.dataSource,
        }));
        summary.kvBookkeeping = true;
        await env.PRICES_KV.put(PRICE_CRON_KV_KEY, JSON.stringify(summary));
      } catch (err) {
        summary.kvBookkeeping = false;
        logger.warn?.('kaffini-prices cron: KV bookkeeping failed', String(err));
      }
    }
    logger.log?.('kaffini-prices cron', JSON.stringify(summary));
    return summary;
  }

  return {fetch: handleFetch, scheduled: handleScheduled};
}

// Default export for a bare deploy of this file alone: no bundled data
// injected, so KV/R2 must be bound or the API honestly serves zero rows
// (health counts.total = 0) rather than inventing any. The normal deploy
// uses worker/entry.mjs, which injects data/extracted-prices.json.
export default createPriceWorker();
