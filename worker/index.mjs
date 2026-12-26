// Kaffini worker — price API + in-app AI + price-refresh cron.
// Cloudflare Workers free tier, zero cost (Ahmed 2026-12-27).
//
// Routes:
//   GET  /api/health            liveness + dataset/AI/refresh summary
//   GET  /api/prices            ?ingredient=&seller=&includeStale=&limit=&asOf=
//   GET  /api/prices/manifest   counts/sellers/ingredients + datasetVersion
//   POST /api/ai                {schemaVersion, task, payload} -> {ok, result}
// HEAD mirrors GET headers; OPTIONS answers CORS preflight; anything
// else is a JSON 404, wrong method a JSON 405. There is no public
// write route for prices: only the cron (below) writes, to KV only.
//
// Price data precedence, highest first — first source that yields at
// least one valid row wins, and the winner is named in every response
// (dataSource + X-Kaffini-Data-Source), never silently swapped:
//   1. KV binding PRICES_KV, key 'extracted-prices.json'
//   2. R2 binding PRICES_R2, key 'extracted-prices.json' (optional)
//   3. Bundled data/extracted-prices.json, imported by worker/entry.mjs
//      and injected here as deps.bundledData (deterministic fallback).
// A bound-but-broken KV/R2 object falls back to the bundled dataset
// and says so (fallbackReason). No price is ever invented here.
//
// POST /api/ai (Workers AI binding env.AI, no key anywhere):
//   Task allowlist = AI_TASKS from src/ai-layer.mjs; the prompt is
//   rebuilt server-side with buildAiRequest (a client prompt is never
//   trusted) and the model output must pass validateAiResult —
//   canonical ids only, no price claim, no allergy-safety claim — or
//   it is discarded wholesale. Model: env.AI_MODEL, default
//   DEFAULT_AI_MODEL (small, free-tier). Payload capped at
//   AI_MAX_BODY_BYTES. Kill switch: AI_ENABLED=0.
//   AI disabled / binding missing / model error / timeout / invalid
//   output all answer HTTP 200 with the deterministic fallback result
//   (source:'fallback' + fallbackReason): the app keeps working and
//   can always tell which path answered. Malformed requests (bad
//   JSON, unknown task/fields, oversized) are 4xx, never a guess.
//
// Cron (Mon+Thu 04:17 UTC, worker/wrangler.toml [triggers]) — the
// Cloudflare alternative to the GitHub price-refresh workflow, same
// code: src/price-refresh-core.mjs (extracted from
// scripts/price-refresh-runner.mjs; that script is now the Node shell
// around the same core). The scheduled handler re-checks the public
// sourceUrls already recorded in the dataset, sequentially at an
// ordinary rate, robots.txt respected, stop-on-block per seller/host,
// and merges ONLY validated structured EGP prices whose product name
// confidently matches. It never invents a price; rows nobody
// refreshed keep their recorded date and stale-demote. When PRICES_KV
// is bound it writes the merged dataset + health + manifest +
// last-cron summary to KV; without KV it still refreshes in-memory
// for the summary/log but nothing persists (bundled data keeps
// serving). Kill switch: PRICE_REFRESH_ENABLED=0 (bookkeeping only).
//
// Secrets: none. Workers AI needs no key; KV needs no key. Nothing
// secret lives in this file, wrangler.toml, the repo, or the client.
//
// This module is runtime-agnostic (standard Request/Response) so Node
// tests drive it with injected data/fetch/cache/clock/sleep. The thin
// Cloudflare entry is worker/entry.mjs (injects the bundled JSON).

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
import {
  AI_SCHEMA_VERSION,
  AI_TASKS,
  buildAiRequest,
  validateAiResult,
  deterministicMatchProduct,
  fallbackNormalizeArabic,
  fallbackExplainSuggestion,
} from '../src/ai-layer.mjs';
import {
  createFetchPolicy,
  runPriceRefresh,
} from '../src/price-refresh-core.mjs';

export const PRICE_KV_KEY = 'extracted-prices.json';
export const PRICE_MANIFEST_KV_KEY = 'manifest.json';
export const PRICE_CRON_KV_KEY = 'last-cron.json';
export const DATASET_MEMO_MS = 300_000; // 5 min per isolate
export const PRICE_HEALTH_KV_KEY = 'price-refresh-health.json';
export const AI_MAX_BODY_BYTES = 32_768;
// Small current Workers AI text model (free tier: 10,000 Neurons/day,
// requests fail past the cap on Workers Free — no overage bill).
// Override with env.AI_MODEL when Cloudflare retires/renames it;
// docs/AI-LAYER.md has the checking steps. Arabic quality of small
// models must be spot-checked; invalid output falls back anyway.
export const DEFAULT_AI_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
export const PRICE_REFRESH_CRON = '17 4 * * 1,4'; // Mon+Thu 04:17 UTC

const jsonResponse = (bodyText, status, headers) => new Response(
  status === 304 ? null : bodyText,
  {status, headers},
);

function corsHeaders(env) {
  const origin = typeof env?.ALLOWED_ORIGIN === 'string' && env.ALLOWED_ORIGIN.trim()
    ? env.ALLOWED_ORIGIN.trim() : '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Accept, Content-Type, If-None-Match',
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


// ------------------------------------------------------------------ env
// Boolean env vars: only an explicit off value disables. Anything else
// (unset, '1', 'true') leaves the feature on, so a typo cannot silently
// kill AI/refresh — the kill switch must be deliberate.
const envEnabled = (value) => !['0', 'false', 'off', 'no']
  .includes(String(value ?? '').trim().toLowerCase());

function envBoundedInt(value, fallback, min, max) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : fallback;
}

// ------------------------------------------------------------------- AI
const aiModelPattern = /^@cf\/[a-z0-9][a-z0-9._/-]*$/i;

function aiFallbackResult(task, payload) {
  if (task === 'match_product') return deterministicMatchProduct(payload);
  if (task === 'normalize_arabic') return fallbackNormalizeArabic(payload);
  return fallbackExplainSuggestion(payload);
}

function aiContextFor(task, payload) {
  if (task === 'match_product') {
    return {canonicalIds: payload.canonicalIngredients.map((c) => c.id)};
  }
  if (task === 'normalize_arabic') return {inputText: payload.text};
  return {allowedNumbers: [payload.people, ...(payload.cookMinutes ? [payload.cookMinutes] : [])]};
}

// Workers AI answers {response: string|object}; be liberal in what we
// accept structurally, strict in what we then validate. A fenced or
// prose-wrapped JSON object is salvaged by brace extraction, then
// validateAiResult decides — salvage never bypasses validation.
function parseAiModelOutput(output) {
  let raw = output;
  if (raw && typeof raw === 'object') {
    raw = raw.response ?? raw.result?.response
      ?? raw.choices?.[0]?.message?.content ?? raw;
  }
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(text); } catch { /* try brace extraction */ }
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first < 0 || last <= first) return null;
  try { return JSON.parse(text.slice(first, last + 1)); } catch { return null; }
}

// Create a Worker handler set with injected dependencies.
// deps: {bundledData, now?: () => Date, fetchImpl?, cacheImpl?, logger?,
//        sleep?, random?} — sleep/random feed the refresh fetch policy
//        (per-host delay/backoff) so tests run instantly.
// cacheImpl: {match(request), put(request, response)} — caches.default
// shape. Defaults to globalThis.caches?.default when present.
export function createPriceWorker(deps = {}) {
  const now = deps.now ?? (() => new Date());
  const fetchImpl = deps.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  const logger = deps.logger ?? console;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const random = deps.random ?? Math.random;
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
          ? {dataset, dataSource: 'kv', raw}
          : {fallbackReason: 'kv_dataset_empty_or_invalid'};
      } catch {
        return {fallbackReason: 'kv_read_failed'};
      }
    }
    if (env?.PRICES_R2?.get) {
      try {
        const object = await env.PRICES_R2.get(PRICE_KV_KEY);
        if (!object) return {fallbackReason: 'r2_key_missing'};
        const raw = JSON.parse(await object.text());
        const dataset = normalizePriceDataset(raw);
        return dataset.prices.length
          ? {dataset, dataSource: 'r2', raw}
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
      ? {
        atMs, dataset: bound.dataset, dataSource: bound.dataSource,
        fallbackReason: null, raw: bound.raw ?? null,
      }
      : {
        atMs,
        dataset: bundled,
        dataSource: 'bundled',
        fallbackReason: bound?.fallbackReason ?? null,
        raw: deps.bundledData ?? null,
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

  function errorResponse(request, env, status, code, message, allow = 'GET, HEAD, OPTIONS') {
    const body = {schema: PRICE_API_SCHEMA, ok: false, error: {code, message}};
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...(status === 405 ? {Allow: allow} : {}),
        ...corsHeaders(env),
      },
    });
  }

  // POST /api/ai — see header. Always answers a validated result:
  // the model's (source:'ai') or the deterministic fallback
  // (source:'fallback'). Never a price, never an allergy verdict:
  // validateAiResult rejects both, and the fallback cannot make
  // either claim by construction.
  async function handleAi(request, env) {
    const aiJson = (body, status = 200) => new Response(JSON.stringify(body), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...corsHeaders(env),
      },
    });
    const aiError = (status, code, message) => aiJson(
      {schema: AI_SCHEMA_VERSION, ok: false, error: {code, message}}, status);

    const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
    if (!contentType.startsWith('application/json')) {
      return aiError(415, 'unsupported_media_type', 'POST /api/ai expects application/json.');
    }
    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > AI_MAX_BODY_BYTES) {
      return aiError(413, 'payload_too_large', `Body must be at most ${AI_MAX_BODY_BYTES} bytes.`);
    }
    let bodyText;
    try { bodyText = await request.text(); } catch {
      return aiError(400, 'bad_request', 'Could not read request body.');
    }
    if (new TextEncoder().encode(bodyText).length > AI_MAX_BODY_BYTES) {
      return aiError(413, 'payload_too_large', `Body must be at most ${AI_MAX_BODY_BYTES} bytes.`);
    }
    let body;
    try { body = JSON.parse(bodyText); } catch {
      return aiError(400, 'bad_request', 'Body must be a JSON object {schemaVersion, task, payload}.');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return aiError(400, 'bad_request', 'Body must be a JSON object {schemaVersion, task, payload}.');
    }
    for (const key of Object.keys(body)) {
      if (!['schemaVersion', 'task', 'payload'].includes(key)) {
        return aiError(400, 'bad_request', `Unknown field: ${key}`);
      }
    }
    if (body.schemaVersion !== undefined && body.schemaVersion !== AI_SCHEMA_VERSION) {
      return aiError(400, 'bad_request', `schemaVersion must be ${AI_SCHEMA_VERSION}.`);
    }
    const {task, payload} = body;
    if (!AI_TASKS.includes(task)) {
      return aiError(400, 'unknown_ai_task', `task must be one of: ${AI_TASKS.join(', ')}.`);
    }
    let aiRequest;
    try {
      // Validates + cleans the payload and rebuilds the prompt here;
      // allergy/price fields are not accepted input at all.
      aiRequest = buildAiRequest(task, payload);
    } catch (err) {
      return aiError(400, err?.code ?? 'invalid_ai_input', 'Invalid payload for this task.');
    }
    const cleanPayload = aiRequest.payload;
    const fallback = (fallbackReason) => aiJson({
      schema: AI_SCHEMA_VERSION, ok: true, task,
      source: 'fallback', fallbackReason,
      result: aiFallbackResult(task, cleanPayload),
    });

    if (!envEnabled(env?.AI_ENABLED)) return fallback('ai_disabled');
    if (typeof env?.AI?.run !== 'function') return fallback('ai_binding_missing');
    const model = typeof env.AI_MODEL === 'string' && env.AI_MODEL.trim()
      ? env.AI_MODEL.trim() : DEFAULT_AI_MODEL;
    if (!aiModelPattern.test(model)) return fallback('invalid_ai_model');

    const timeoutMs = envBoundedInt(env.AI_TIMEOUT_MS, 8000, 100, 20000);
    let output;
    let timer = null;
    try {
      output = await Promise.race([
        Promise.resolve().then(() => env.AI.run(model, {
          messages: [
            {role: 'system', content: aiRequest.system},
            {role: 'user', content: aiRequest.user},
          ],
          temperature: 0,
          max_tokens: aiRequest.maxOutputTokens,
        })),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            const e = new Error('ai_timeout'); e.code = 'ai_timeout'; reject(e);
          }, timeoutMs);
        }),
      ]);
    } catch (err) {
      logger.warn?.('kaffini-ai: model call failed', String(err?.message ?? err));
      return fallback(err?.code === 'ai_timeout' ? 'ai_timeout' : 'ai_provider_error');
    } finally {
      if (timer) clearTimeout(timer);
    }
    const result = parseAiModelOutput(output);
    if (!result) return fallback('ai_invalid_json');
    const verdict = validateAiResult(task, result, aiContextFor(task, cleanPayload));
    if (!verdict.valid) {
      logger.warn?.('kaffini-ai: model output rejected', verdict.errors.join(','));
      return fallback('ai_invalid_schema');
    }
    return aiJson({
      schema: AI_SCHEMA_VERSION, ok: true, task,
      source: 'ai', fallbackReason: null, model, result,
    });
  }

  async function handleFetch(request, env = {}, ctx = {}) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS') {
      return new Response(null, {status: 204, headers: corsHeaders(env)});
    }
    const routes = ['/api/health', '/api/prices', '/api/prices/manifest', '/api/ai'];
    if (!routes.includes(path)) {
      return errorResponse(request, env, 404, 'not_found',
        `No such route. Available: ${routes.join(', ')}`);
    }
    if (path === '/api/ai') {
      if (request.method !== 'POST') {
        return errorResponse(request, env, 405, 'method_not_allowed',
          'POST /api/ai with {schemaVersion, task, payload}.', 'POST, OPTIONS');
      }
      return handleAi(request, env);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return errorResponse(request, env, 405, 'method_not_allowed',
        'Price routes are read-only: use GET.');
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
        ai: {
          enabled: envEnabled(env?.AI_ENABLED),
          binding: typeof env?.AI?.run === 'function',
          model: typeof env?.AI_MODEL === 'string' && env.AI_MODEL.trim()
            ? env.AI_MODEL.trim() : DEFAULT_AI_MODEL,
          tasks: [...AI_TASKS],
        },
        priceRefresh: {
          enabled: envEnabled(env?.PRICE_REFRESH_ENABLED),
          cron: PRICE_REFRESH_CRON,
          kvBound: Boolean(env?.PRICES_KV?.put),
        },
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

  // Cron entry (Mon+Thu 04:17 UTC). Refreshes structured prices from
  // the recorded sourceUrls via src/price-refresh-core.mjs — the same
  // code the GitHub-workflow runner executes — then persists to KV
  // when bound. See header for the full contract. Never invents a
  // price; unrefreshed rows keep their date and stale-demote.
  async function handleScheduled(event = {}, env = {}, ctx = {}) {
    const loaded = await loadDataset(env, {force: true});
    const asOf = priceApiDateStr(now().getTime());
    const refreshEnabled = envEnabled(env?.PRICE_REFRESH_ENABLED);
    const summary = {
      ok: loaded.dataset.prices.length > 0,
      ranAt: now().toISOString(),
      cron: event.cron ?? null,
      dataSource: loaded.dataSource,
      ...(loaded.fallbackReason ? {fallbackReason: loaded.fallbackReason} : {}),
      datasetVersion: loaded.dataset.datasetVersion,
      generatedAt: loaded.dataset.generatedAt,
      counts: buildPriceManifest(loaded.dataset, {asOf}).counts,
      refresh: {enabled: refreshEnabled, ran: false, changed: false, degraded: null, totals: null},
      kvBookkeeping: false,
      kvDatasetWritten: false,
      kvHealthWritten: false,
      cacheWarmed: false,
    };

    // Refresh base: the raw doc behind the winning data source, so a
    // KV-published dataset is refreshed in place and the bundled one
    // seeds KV on first run. Rows are re-validated by the core.
    let nextDoc = null;
    let health = null;
    if (refreshEnabled && loaded.dataset.prices.length > 0) {
      const baseDoc = loaded.raw && Array.isArray(loaded.raw.prices)
        ? loaded.raw
        : {
          generatedAt: loaded.dataset.generatedAt,
          method: loaded.dataset.method,
          counts: {},
          prices: loaded.dataset.prices.map((r) => ({...r})),
        };
      try {
        const policy = createFetchPolicy({
          fetchImpl,
          sleep,
          random,
          // Ordinary rate: sequential sellers, per-host delay between
          // pages. Bounded env overrides; defaults match the runner.
          delayMs: envBoundedInt(env?.PRICE_REFRESH_DELAY_MS, 1500, 0, 10000),
          timeoutMs: envBoundedInt(env?.PRICE_REFRESH_TIMEOUT_MS, 15000, 1000, 60000),
          retries: envBoundedInt(env?.PRICE_REFRESH_RETRIES, 1, 0, 2),
        });
        const result = await runPriceRefresh({
          doc: baseDoc,
          today: asOf,
          policy,
          maxPagesPerSeller: envBoundedInt(
            env?.PRICE_REFRESH_MAX_PAGES_PER_SELLER, 10, 1, 50),
          log: (line) => logger.log?.(`kaffini-prices refresh ${line}`),
        });
        health = result.health;
        summary.refresh = {
          enabled: true,
          ran: true,
          changed: result.changed,
          degraded: health.degraded,
          totals: health.totals,
          sellers: health.sellers.map((entry) => ({
            seller: entry.seller,
            status: entry.status,
            pagesFetched: entry.pagesFetched,
            rowsRefreshed: entry.rowsRefreshed,
            rowsRejected: entry.rowsRejected,
          })),
        };
        // Only a merged doc that still validates with rows may replace
        // the served dataset. Anything else keeps the old rows serving.
        const mergedDataset = normalizePriceDataset(result.doc);
        if (mergedDataset.prices.length > 0) {
          nextDoc = result.doc;
          summary.datasetVersion = mergedDataset.datasetVersion;
          summary.generatedAt = mergedDataset.generatedAt;
          summary.counts = buildPriceManifest(mergedDataset, {asOf}).counts;
          summary.ok = true;
        } else {
          summary.refresh.degraded = true;
          logger.warn?.('kaffini-prices cron: merged dataset empty/invalid, keeping old rows');
        }
      } catch (err) {
        // A refresh crash degrades to bookkeeping; old rows keep
        // serving and stale-demote. It never takes the API down.
        summary.refresh = {
          enabled: true, ran: true, changed: false, degraded: true,
          totals: null, error: String(err?.message ?? err),
        };
        logger.warn?.('kaffini-prices cron: refresh failed', String(err));
      }
    }

    if (env?.PRICES_KV?.put) {
      try {
        // A transient KV read failure must not clobber a possibly
        // newer KV dataset with a bundled-based merge. Missing/invalid
        // KV content is safe to replace (it was not serving anyway).
        const mayWriteDataset = nextDoc
          && loaded.fallbackReason !== 'kv_read_failed';
        if (mayWriteDataset) {
          await env.PRICES_KV.put(PRICE_KV_KEY, JSON.stringify(nextDoc));
          summary.kvDatasetWritten = true;
          // This isolate must serve what it just wrote, not the memo.
          const written = normalizePriceDataset(nextDoc);
          memo = {
            atMs: now().getTime(), dataset: written, dataSource: 'kv',
            fallbackReason: null, raw: nextDoc,
          };
          summary.dataSource = 'kv';
          delete summary.fallbackReason;
        }
        if (health) {
          await env.PRICES_KV.put(PRICE_HEALTH_KV_KEY, JSON.stringify(health));
          summary.kvHealthWritten = true;
        }
        const manifestDataset = nextDoc
          ? normalizePriceDataset(nextDoc) : loaded.dataset;
        await env.PRICES_KV.put(PRICE_MANIFEST_KV_KEY, JSON.stringify({
          ...buildPriceManifest(manifestDataset, {asOf}),
          dataSource: summary.dataSource,
        }));
        summary.kvBookkeeping = true;
        await env.PRICES_KV.put(PRICE_CRON_KV_KEY, JSON.stringify(summary));
      } catch (err) {
        summary.kvBookkeeping = false;
        logger.warn?.('kaffini-prices cron: KV write failed', String(err));
      }
    }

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
    if (summary.kvBookkeeping && env?.PRICES_KV?.put) {
      // Final summary (incl. cacheWarmed) overwrites the bookkeeping
      // copy written above; one extra small KV write, twice a week.
      try {
        await env.PRICES_KV.put(PRICE_CRON_KV_KEY, JSON.stringify(summary));
      } catch (err) {
        logger.warn?.('kaffini-prices cron: final KV summary failed', String(err));
      }
    }
    logger.log?.('kaffini-prices cron', JSON.stringify(summary));
    return summary;
  }

  return {fetch: handleFetch, scheduled: handleScheduled};
}

// Default export for a bare deploy of this file alone: no bundled data
// injected, so KV must be bound for prices to persist/serve rows, or the API honestly serves zero rows
// (health counts.total = 0) rather than inventing any. The normal deploy
// uses worker/entry.mjs, which injects data/extracted-prices.json.
export default createPriceWorker();
