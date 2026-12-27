// Worker lane: POST /api/ai (Workers AI binding) + Mon/Thu cron
// price refresh. All AI/fetch/KV are injected fakes — no network, no
// key, no invented price. Fixture sellers/URLs are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  createPriceWorker, DEFAULT_AI_MODEL, AI_MAX_BODY_BYTES,
  PRICE_KV_KEY, PRICE_HEALTH_KV_KEY, PRICE_REFRESH_CRON,
} from '../worker/index.mjs';
import {createAiLayer, AI_SAFETY_NOTE_AR, AI_SAFETY_NOTE_EN} from '../src/ai-layer.mjs';

const NOW = () => new Date('2026-12-28T04:17:00Z'); // a Monday
const logger = {log() {}, warn() {}};
const instantSleep = async () => {};

const CANONICAL = [
  {id: 'rice', ar: 'أرز أبيض', en: 'white rice', aliases: ['رز']},
  {id: 'tomato', ar: 'طماطم', en: 'tomato', aliases: ['قوطة']},
];
const EXPLAIN = {
  recipeId: 'rice_plate', recipeAr: 'طبق أرز', recipeEn: 'Rice plate',
  meal: 'lunch', people: 4, ingredientNamesAr: ['أرز'], ingredientNamesEn: ['rice'],
  withinBudget: true, cookMinutes: 35,
};
const aiReq = (body, init = {}) => new Request('https://kaffini-prices.test/api/ai', {
  method: 'POST',
  headers: {'content-type': 'application/json'},
  body: typeof body === 'string' ? body : JSON.stringify(body),
  ...init,
});
const worker = (deps = {}) => createPriceWorker({
  bundledData: {generatedAt: '2026-12-27', method: 'fixture', prices: []},
  now: NOW, logger, sleep: instantSleep, random: () => 0, ...deps,
});
const fakeAi = (result, calls = []) => ({
  async run(model, input) {
    calls.push({model, input});
    return {response: typeof result === 'string' ? result : JSON.stringify(result)};
  },
});

// --- POST /api/ai ---------------------------------------------------------

test('ai: valid model output is validated and returned source=ai, default model', async () => {
  const calls = [];
  const w = worker();
  const res = await w.fetch(aiReq({
    schemaVersion: 'kaffini-ai-0.1', task: 'match_product',
    payload: {productName: 'أرز الضحى 1 كيلو', canonicalIngredients: CANONICAL},
  }), {AI: fakeAi({
    ingredientId: 'rice', confidence: 0.9, matchedBy: 'ai',
    candidates: [{ingredientId: 'rice', score: 0.9}],
  }, calls)});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.source, 'ai');
  assert.equal(body.fallbackReason, null);
  assert.equal(body.result.ingredientId, 'rice');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, DEFAULT_AI_MODEL);
  assert.equal(calls[0].input.temperature, 0);
  assert.equal(calls[0].input.messages.length, 2);
  // Prompt is rebuilt server-side; no client prompt/key is forwarded.
  assert.doesNotMatch(JSON.stringify(calls[0].input), /api_?key|authorization/i);
});

test('ai: env.AI_MODEL overrides; fenced JSON and object responses parse', async () => {
  const calls = [];
  const w = worker();
  const env = {AI_MODEL: '@cf/meta/llama-3.1-8b-instruct-fp8', AI: {
    async run(model, input) {
      calls.push({model, input});
      return {response: '```json\n{"normalized":"ارز","tokens":["ارز"],"changed":true}\n```'};
    },
  }};
  const body = await (await w.fetch(aiReq({
    task: 'normalize_arabic', payload: {text: 'أرز'},
  }), env)).json();
  assert.equal(body.source, 'ai');
  assert.equal(body.result.normalized, 'ارز');
  assert.equal(calls[0].model, '@cf/meta/llama-3.1-8b-instruct-fp8');

  const objectEnv = {AI: {async run() {
    return {response: {normalized: 'ارز', tokens: ['ارز'], changed: true}};
  }}};
  const body2 = await (await w.fetch(aiReq({
    task: 'normalize_arabic', payload: {text: 'أرز'},
  }), objectEnv)).json();
  assert.equal(body2.source, 'ai');
});

test('ai: kill switch, missing binding, bad model, provider error, timeout => deterministic fallback', async () => {
  const w = worker();
  const payload = {task: 'normalize_arabic', payload: {text: 'أرز أبيض'}};
  const cases = [
    [{AI_ENABLED: '0', AI: fakeAi({normalized: 'x', tokens: ['x'], changed: true})}, 'ai_disabled'],
    [{}, 'ai_binding_missing'],
    [{AI_MODEL: 'not-a-workers-ai-model', AI: fakeAi({})}, 'invalid_ai_model'],
    [{AI: {async run() { throw new Error('neurons exhausted'); }}}, 'ai_provider_error'],
    [{AI_TIMEOUT_MS: '100', AI: {run: () => new Promise(() => {})}}, 'ai_timeout'],
  ];
  for (const [env, reason] of cases) {
    const res = await w.fetch(aiReq(payload), env);
    assert.equal(res.status, 200, reason);
    const body = await res.json();
    assert.equal(body.source, 'fallback', reason);
    assert.equal(body.fallbackReason, reason);
    assert.equal(body.result.normalized, 'ارز ابيض', 'deterministic result, not a guess');
  }
  // Kill switch must not call the model at all.
  let called = 0;
  await w.fetch(aiReq(payload), {AI_ENABLED: 'off', AI: {async run() { called += 1; }}});
  assert.equal(called, 0);
});

test('ai: invalid model output (invented id, price, allergy claim, bad JSON) falls back wholesale', async () => {
  const w = worker();
  const explainBody = {task: 'explain_suggestion', payload: EXPLAIN};
  const cases = [
    [{task: 'match_product', payload: {productName: 'أرز', canonicalIngredients: CANONICAL}},
      {ingredientId: 'quinoa', confidence: 0.99, matchedBy: 'ai',
        candidates: [{ingredientId: 'quinoa', score: 0.99}]}],
    [explainBody, {
      explanationAr: 'وجبة حلوة وسعرها ٤٢ جنيه لأربعة أفراد',
      explanationEn: 'A lovely meal for 4 people at a great price',
      safetyNoteAr: AI_SAFETY_NOTE_AR, safetyNoteEn: AI_SAFETY_NOTE_EN,
    }],
    [explainBody, {
      explanationAr: 'وجبة آمنة تماما لمرضى حساسية اللبن',
      explanationEn: 'Completely safe for milk allergy sufferers',
      safetyNoteAr: AI_SAFETY_NOTE_AR, safetyNoteEn: AI_SAFETY_NOTE_EN,
    }],
    [explainBody, 'not json at all'],
  ];
  for (const [body, modelResult] of cases) {
    const res = await w.fetch(aiReq(body), {AI: fakeAi(modelResult)});
    assert.equal(res.status, 200);
    const out = await res.json();
    assert.equal(out.source, 'fallback');
    assert.match(out.fallbackReason, /^ai_invalid_(schema|json)$/);
    const text = JSON.stringify(out.result);
    assert.doesNotMatch(text, /quinoa|٤٢|آمنة تماما|great price/);
  }
  // Fallback explanation still carries the fixed safety notes verbatim.
  const out = await (await w.fetch(aiReq(explainBody), {})).json();
  assert.equal(out.result.safetyNoteAr, AI_SAFETY_NOTE_AR);
  assert.equal(out.result.safetyNoteEn, AI_SAFETY_NOTE_EN);
});

test('ai: allowlist, payload cap, content-type, malformed bodies are 4xx; GET is 405', async () => {
  const w = worker();
  const env = {AI: fakeAi({})};
  assert.equal((await w.fetch(aiReq({task: 'invent_price', payload: {}}), env)).status, 400);
  assert.equal((await w.fetch(aiReq({task: 'normalize_arabic', payload: {text: 'أرز'}, prompt: 'x'}), env)).status, 400);
  assert.equal((await w.fetch(aiReq({schemaVersion: 'other', task: 'normalize_arabic', payload: {text: 'أرز'}}), env)).status, 400);
  assert.equal((await w.fetch(aiReq('{bad json'), env)).status, 400);
  // Allergy data is not an accepted input field, ever.
  assert.equal((await w.fetch(aiReq({
    task: 'explain_suggestion', payload: {...EXPLAIN, allergies: ['milk']},
  }), env)).status, 400);
  const big = JSON.stringify({task: 'normalize_arabic', payload: {text: 'أ'.repeat(AI_MAX_BODY_BYTES)}});
  assert.equal((await w.fetch(aiReq(big), env)).status, 413);
  const wrongType = new Request('https://kaffini-prices.test/api/ai', {
    method: 'POST', headers: {'content-type': 'text/plain'}, body: '{}',
  });
  assert.equal((await w.fetch(wrongType, env)).status, 415);
  const get = await w.fetch(new Request('https://kaffini-prices.test/api/ai'), env);
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('allow'), 'POST, OPTIONS');
});

test('ai: client layer end-to-end — worker fallback is honoured, not invalid_schema', async () => {
  const w = worker();
  // No AI binding in env: worker answers deterministic fallback; the
  // client must surface source=fallback with the worker reason and
  // the rule-matched ingredient (matchedBy exact/synonym/token).
  const layer = createAiLayer({
    endpoint: '/api/ai', sleep: instantSleep, random: () => 0, deterministicFirst: false,
    fetchImpl: (url, init) => w.fetch(new Request(`https://kaffini-prices.test${url}`, init), {}),
  });
  const r = await layer.matchProduct({productName: 'قوطة بلدي', canonicalIngredients: CANONICAL});
  assert.equal(r.source, 'fallback');
  assert.equal(r.fallbackReason, 'ai_binding_missing');
  assert.equal(r.ingredientId, 'tomato');
  assert.equal(layer.stats().consecutiveFailures, 0, 'honest fallback is not a failure');
});

// --- cron price refresh ---------------------------------------------------

const row = (over = {}) => ({
  seller: 'Seller A', ingredient: 'rice', productName: 'Al Doha Rice 1 kg',
  priceEgp: 30, pack: '1 kg', sourceUrl: 'https://shop-a.example/rice',
  sourceType: 'public_search_index', observedAt: '2026-11-01',
  validFrom: null, validTo: null, note: '', extractedAt: '2026-11-01', ...over,
});
const jsonLd = (name, price, currency = 'EGP') =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'Product', name,
    offers: {'@type': 'Offer', price, priceCurrency: currency},
  })}</script></head><body>x</body></html>`;
const resp = (status, body = '') => ({
  status, ok: status >= 200 && status < 300,
  text: async () => body,
  headers: {get: () => null},
});
function fakeFetch(routes, calls = []) {
  return async (url) => {
    calls.push(url);
    if (url.endsWith('/robots.txt') && !routes[url]) return resp(404);
    return routes[url] ?? resp(404);
  };
}
const fakeKv = (store = {}) => ({
  store,
  async get(key, type) {
    const v = store[key];
    if (v == null) return null;
    return type === 'json' && typeof v === 'string' ? JSON.parse(v) : v;
  },
  async put(key, value) { store[key] = value; },
});
const refreshEnv = (kv) => ({
  PRICES_KV: kv, PRICE_REFRESH_DELAY_MS: '0', PRICE_REFRESH_RETRIES: '0',
});

test('cron: refreshes structured EGP only, stop-on-block, robots, writes dataset+health to KV', async () => {
  const bundled = {
    generatedAt: '2026-11-01', method: 'fixture', counts: {},
    prices: [
      row(),
      row({seller: 'Seller B', sourceUrl: 'https://shop-b.example/rice'}),
      row({seller: 'Seller B', ingredient: 'pasta', productName: 'Pasta 1 kg',
        sourceUrl: 'https://shop-b.example/pasta'}),
      row({seller: 'Seller C', sourceUrl: 'https://shop-c.example/rice'}),
      row({seller: 'Seller D', sourceUrl: 'https://shop-d.example/rice'}),
    ],
  };
  const calls = [];
  const kv = fakeKv();
  const w = createPriceWorker({
    bundledData: bundled, now: NOW, logger, sleep: instantSleep, random: () => 0,
    fetchImpl: fakeFetch({
      'https://shop-a.example/rice': resp(200, jsonLd('Al Doha Rice 1 kg', 33.5)),
      'https://shop-b.example/rice': resp(403),
      'https://shop-b.example/pasta': resp(200, jsonLd('Pasta 1 kg', 20)),
      'https://shop-c.example/robots.txt': resp(200, 'User-agent: *\nDisallow: /\n'),
      'https://shop-d.example/rice': resp(200, '<html><body>rice only 5 EGP!!</body></html>'),
    }, calls),
  });
  const summary = await w.scheduled({cron: PRICE_REFRESH_CRON}, refreshEnv(kv), {});
  assert.equal(summary.refresh.ran, true);
  assert.equal(summary.refresh.changed, true);
  assert.equal(summary.kvDatasetWritten, true);
  assert.equal(summary.kvHealthWritten, true);
  assert.equal(summary.dataSource, 'kv');

  const stored = JSON.parse(kv.store[PRICE_KV_KEY]);
  const bySeller = Object.fromEntries(stored.prices.map((r) => [`${r.seller}:${r.ingredient}`, r]));
  assert.equal(bySeller['Seller A:rice'].priceEgp, 33.5, 'structured EGP price merged');
  assert.equal(bySeller['Seller A:rice'].observedAt, '2026-12-28');
  assert.equal(bySeller['Seller A:rice'].sourceType, 'public_page_structured_data');
  assert.equal(bySeller['Seller B:rice'].priceEgp, 30, 'blocked: old row kept, stale-demoted by age');
  assert.equal(bySeller['Seller B:rice'].observedAt, '2026-11-01');
  assert.equal(bySeller['Seller C:rice'].observedAt, '2026-11-01', 'robots-disallowed: untouched');
  assert.equal(bySeller['Seller D:rice'].priceEgp, 30, 'loose text is never a price');
  assert.equal(stored.prices.length, 5, 'no row invented or dropped');
  assert.equal(bySeller['Seller B:pasta'].priceEgp, 20, 'oldest-first/URL order: pasta refreshed before rice blocked');
  assert.ok(calls.indexOf('https://shop-b.example/rice') > calls.indexOf('https://shop-b.example/pasta'));
  assert.equal(calls.filter((u) => u.includes('shop-b')).length, 3,
    'robots + pasta + blocking rice only: host not touched after the block');
  assert.ok(!calls.includes('https://shop-c.example/rice'), 'robots-disallowed page never fetched');

  const health = JSON.parse(kv.store[PRICE_HEALTH_KV_KEY]);
  assert.equal(health.degraded, true);
  assert.equal(health.sellers.find((s) => s.seller === 'Seller B').status, 'blocked');
  assert.ok(kv.store['manifest.json'] && kv.store['last-cron.json']);

  // The same isolate now serves the refreshed KV dataset.
  const prices = await (await w.fetch(
    new Request('https://kaffini-prices.test/api/prices?ingredient=rice'), refreshEnv(kv))).json();
  assert.equal(prices.dataSource, 'kv');
  const a = prices.prices.find((r) => r.seller === 'Seller A');
  assert.equal(a.priceEgp, 33.5);
  assert.equal(a.freshness, 'fresh');
  assert.ok(prices.prices.filter((r) => r.seller !== 'Seller A')
    .every((r) => r.freshness === 'stale' && r.demoted), 'unrefreshed rows stale-demoted');
});

test('cron: no KV bound — refusal guard unavailable, no seller refresh, bundled keeps serving', async () => {
  const bundled = {generatedAt: '2026-11-01', method: 'fixture', counts: {}, prices: [row()]};
  const w = createPriceWorker({
    bundledData: bundled, now: NOW, logger, sleep: instantSleep, random: () => 0,
    fetchImpl: fakeFetch({'https://shop-a.example/rice': resp(200, jsonLd('Al Doha Rice 1 kg', 31))}),
  });
  const summary = await w.scheduled({cron: PRICE_REFRESH_CRON},
    {PRICE_REFRESH_DELAY_MS: '0'}, {});
  assert.equal(summary.refresh.ran, false);
  assert.equal(summary.refresh.changed, false);
  assert.match(summary.refresh.error,/source guard unavailable/);
  assert.equal(summary.kvDatasetWritten, false);
  assert.equal(summary.kvBookkeeping, false);
  const health = await (await w.fetch(
    new Request('https://kaffini-prices.test/api/health'), {})).json();
  assert.equal(health.dataSource, 'bundled');
  assert.equal(health.priceRefresh.kvBound, false);
  assert.equal(health.priceRefresh.cron, '17 4,10,16,22 * * 1,4');
  assert.equal(health.priceRefresh.maxSubrequestsPerRun, 40);
  assert.equal(health.priceRefresh.maxPagesPerSeller, 6);
  assert.equal(health.ai.binding, false);
  assert.equal(health.ai.model, DEFAULT_AI_MODEL);
});

test('cron: kill switch fetches no seller page; KV read failure never clobbers dataset', async () => {
  const bundled = {generatedAt: '2026-11-01', method: 'fixture', counts: {}, prices: [row()]};
  const calls = [];
  const kv = fakeKv();
  const w = createPriceWorker({
    bundledData: bundled, now: NOW, logger, sleep: instantSleep, random: () => 0,
    fetchImpl: fakeFetch({'https://shop-a.example/rice': resp(200, jsonLd('Al Doha Rice 1 kg', 31))}, calls),
  });
  const off = await w.scheduled({cron: PRICE_REFRESH_CRON},
    {...refreshEnv(kv), PRICE_REFRESH_ENABLED: '0'}, {});
  assert.equal(off.refresh.ran, false);
  assert.deepEqual(calls, [], 'kill switch: zero seller fetches');
  assert.equal(kv.store[PRICE_KV_KEY], undefined);

  // KV get throws: cannot read refusal guard; no network refresh and no
  // overwrite of previous health or dataset (possibly newer persisted state).
  const brokenKv = {
    store: {},
    async get() { throw new Error('kv unavailable'); },
    async put(key, value) { this.store[key] = value; },
  };
  const summary = await w.scheduled({cron: PRICE_REFRESH_CRON}, refreshEnv(brokenKv), {});
  assert.equal(summary.fallbackReason, 'kv_read_failed');
  assert.equal(summary.kvDatasetWritten, false);
  assert.equal(brokenKv.store[PRICE_KV_KEY], undefined, 'possibly-newer KV dataset not clobbered');
  assert.equal(summary.refresh.ran,false);assert.deepEqual(calls,[]);
  assert.equal(brokenKv.store[PRICE_HEALTH_KV_KEY],undefined);
});

test('wrangler.toml: AI + KV bindings, Mon/Thu sliced cron, kill switches, no secret', () => {
  const toml = readFileSync(new URL('../worker/wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /\[ai\]\s*\nbinding = "AI"/);
  assert.match(toml, /\[\[kv_namespaces\]\]\s*\nbinding = "PRICES_KV"/);
  // KV namespace was created and its id injected 2026-12-27 (b8e30d4);
  // the placeholder assertion predated that and failed on main.
  assert.match(toml, /\[\[kv_namespaces\]\]\s*\nbinding = "PRICES_KV"\s*\nid = "[0-9a-f]{32}"/,
    'real KV namespace id injected, no placeholder left');
  assert.doesNotMatch(toml, /REPLACE_WITH_KV_NAMESPACE_ID/);
  assert.match(toml, /crons = \["17 4,10,16,22 \* \* 1,4"\]/);
  assert.match(toml, new RegExp(`AI_MODEL = "${DEFAULT_AI_MODEL.replace(/\//g, '\\/')}"`));
  assert.match(toml, /AI_ENABLED = "1"/);
  assert.match(toml, /PRICE_REFRESH_ENABLED = "1"/);
  assert.doesNotMatch(toml, /api_?key\s*=|secret\s*=|ghp_|sk-[A-Za-z0-9]/i);
  // Refresh core is runtime-safe: no Node imports for the Worker bundle.
  const core = readFileSync(new URL('../src/price-refresh-core.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(core, /from 'node:|require\(|process\./);
});

test('cron persists hard refusal across fresh Worker isolates and does not touch an alternate seller hostname',async()=>{
 const bundled={generatedAt:'2026-11-01',method:'fixture',prices:[row(),row({seller:'Seller B',sourceUrl:'https://shop-b.example/rice'}),row({seller:'Seller B',ingredient:'pasta',sourceUrl:'https://other-b.example/pasta'}),row({seller:'Seller C',sourceUrl:'https://shop-b.example/other'})]};
 const kv=fakeKv(),calls=[];let time=new Date('2026-12-27T10:17:00Z');const opts=()=>({bundledData:bundled,now:()=>time,logger,sleep:instantSleep,random:()=>0,fetchImpl:fakeFetch({'https://shop-b.example/robots.txt':resp(403),'https://shop-a.example/rice':resp(200,jsonLd('Al Doha Rice 1 kg',31))},calls)});
 await createPriceWorker(opts()).scheduled({cron:PRICE_REFRESH_CRON},refreshEnv(kv),{});
 let guard=JSON.parse(kv.store[PRICE_HEALTH_KV_KEY]).blockGuard;assert.ok(guard.entries.some(x=>x.host==='shop-b.example'&&x.reason==='hard-refusal'&&x.retryAt===null));
 calls.length=0;time=new Date('2026-12-28T10:17:00Z');const s=await createPriceWorker(opts()).scheduled({cron:PRICE_REFRESH_CRON},refreshEnv(kv),{});assert.ok(calls.includes('https://shop-a.example/rice'));assert.ok(!calls.some(u=>u.includes('shop-b.example')||u.includes('other-b.example')));assert.ok(s.refresh.degraded);assert.ok(s.refresh.totals.held>=1);guard=JSON.parse(kv.store[PRICE_HEALTH_KV_KEY]).blockGuard;assert.ok(guard.entries.some(x=>x.host==='shop-b.example'&&x.retryAt===null));
});
test('cron malformed existing guard fails closed and does not rewrite it',async()=>{
 const calls=[],kv=fakeKv({[PRICE_HEALTH_KV_KEY]:JSON.stringify({blockGuard:{version:99,entries:[]}})});const old=kv.store[PRICE_HEALTH_KV_KEY];const w=createPriceWorker({bundledData:{generatedAt:'2026-11-01',method:'fixture',prices:[row()]},now:NOW,logger,sleep:instantSleep,fetchImpl:fakeFetch({},calls)});const s=await w.scheduled({cron:PRICE_REFRESH_CRON},refreshEnv(kv),{});assert.equal(s.refresh.ran,false);assert.equal(s.refresh.degraded,true);assert.deepEqual(calls,[]);assert.equal(kv.store[PRICE_HEALTH_KV_KEY],old);
});
