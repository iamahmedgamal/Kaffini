// Audit lane H (quality/security/performance) regressions, main b8e30d4:
// allergy fail-open in the UI, unauthenticated AI quota burn, CORS echo,
// unbounded AI body buffering, cache-key pollution, unbounded money,
// AI claim paraphrases / budget contradiction.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPriceWorker} from '../worker/index.mjs';
import {normalizePriceRow} from '../src/price-api-core.mjs';
import {validateAiResult, AI_SAFETY_NOTE_AR, AI_SAFETY_NOTE_EN}
  from '../src/ai-layer.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

test('every catalog allergen token is declarable in the web UI', () => {
  const adapter = read('src/catalog-adapter.mjs');
  const vocab = adapter.match(/const ALLERGENS=new Set\(\[([^\]]+)\]\)/)[1]
    .match(/'([a-z_]+)'/g).map((s) => s.slice(1, -1));
  const app = read('web/app.mjs');
  const keys = app.match(/const allergyKeys=\[([^\]]+)\]/)[1]
    .match(/'([a-z_]+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual([...keys].sort(), [...vocab].sort(),
    'a missing allergy checkbox is a fail-open');
  for (const key of keys) {
    assert.match(app, new RegExp(`${key}:\\['[^']+','[^']+'\\]`),
      `bilingual label for ${key}`);
  }
});

const aiBody = JSON.stringify({
  schemaVersion: 'kaffini-ai-0.1', task: 'normalize_arabic',
  payload: {text: 'عدس أصفر'},
});
const aiReq = (headers = {}) => new Request('https://x.invalid/api/ai', {
  method: 'POST',
  headers: {'content-type': 'application/json', ...headers},
  body: aiBody,
});
const okAi = {
  run: async () => ({response: JSON.stringify(
    {normalized: 'عدس اصفر', tokens: ['عدس', 'اصفر'], changed: true})}),
};

test('AI rate limit: flood from one IP falls back, model not called', async () => {
  let calls = 0;
  const env = {AI: {run: async (...a) => { calls++; return okAi.run(...a); }},
    AI_RATE_LIMIT_PER_MINUTE: '3'};
  const w = createPriceWorker({bundledData: {prices: []}});
  const sources = [];
  for (let i = 0; i < 5; i++) {
    const res = await w.fetch(aiReq({'cf-connecting-ip': '1.2.3.4'}), env);
    sources.push((await res.json()).source);
  }
  assert.deepEqual(sources, ['ai', 'ai', 'ai', 'fallback', 'fallback']);
  assert.equal(calls, 3);
  // A different IP is unaffected.
  const res = await w.fetch(aiReq({'cf-connecting-ip': '5.6.7.8'}), env);
  assert.equal((await res.json()).source, 'ai');
});

test('AI concurrency cap: excess parallel calls fall back as ai_busy', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const env = {AI: {run: async () => { await gate; return okAi.run(); }},
    AI_MAX_CONCURRENT: '1', AI_RATE_LIMIT_PER_MINUTE: '0'};
  const w = createPriceWorker({bundledData: {prices: []}});
  const first = w.fetch(aiReq(), env);
  const second = await w.fetch(aiReq(), env);
  const body = await second.json();
  assert.equal(body.source, 'fallback');
  assert.equal(body.fallbackReason, 'ai_busy');
  release();
  assert.equal((await (await first).json()).source, 'ai');
});

test('CORS: specific ALLOWED_ORIGIN echoed only to that origin', async () => {
  const w = createPriceWorker({bundledData: {prices: []}});
  const env = {ALLOWED_ORIGIN: 'https://app.example'};
  const good = await w.fetch(new Request('https://x.invalid/api/health',
    {headers: {origin: 'https://app.example'}}), env);
  assert.equal(good.headers.get('access-control-allow-origin'),
    'https://app.example');
  const bad = await w.fetch(new Request('https://x.invalid/api/health',
    {headers: {origin: 'https://evil.example'}}), env);
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
  const malformed = await w.fetch(new Request('https://x.invalid/api/health',
    {headers: {origin: 'https://app.example'}}),
    {ALLOWED_ORIGIN: 'https://app.example\r\nX-Injected: 1'});
  assert.equal(malformed.headers.get('access-control-allow-origin'), null);
  assert.equal(good.headers.get('x-content-type-options'), 'nosniff');
});

test('OPTIONS on an unknown route is 404, not a blanket 204', async () => {
  const w = createPriceWorker({bundledData: {prices: []}});
  const res = await w.fetch(
    new Request('https://x.invalid/api/nope', {method: 'OPTIONS'}), {});
  assert.equal(res.status, 404);
});

test('AI oversized chunked body is capped while streaming (413)', async () => {
  const w = createPriceWorker({bundledData: {prices: []}});
  const big = 'x'.repeat(40_000);
  const req = new Request('https://x.invalid/api/ai', {
    method: 'POST', headers: {'content-type': 'application/json'},
    body: big, duplex: 'half',
  });
  const res = await w.fetch(req, {AI: okAi});
  assert.equal(res.status, 413);
});

test('price rows: unbounded / sub-piaster money rejected', () => {
  const row = {seller: 'S', ingredient: 'rice', priceEgp: 10.5,
    sourceUrl: 'https://example.com/p', observedAt: '2026-12-27'};
  assert.ok(normalizePriceRow(row));
  assert.equal(normalizePriceRow({...row, priceEgp: 1e308}), null);
  assert.equal(normalizePriceRow({...row, priceEgp: 10.005}), null);
  assert.equal(normalizePriceRow({...row, priceEgp: 1_000_001}), null);
});

test('AI explanation: allergy paraphrase and budget flip rejected', () => {
  const base = {
    explanationAr: 'اخترنا الوصفة دي لأنها وجبة غدا بسيطة ومكوناتها متوفرة عندك.',
    explanationEn: 'We picked this recipe because it is a simple lunch.',
    safetyNoteAr: AI_SAFETY_NOTE_AR, safetyNoteEn: AI_SAFETY_NOTE_EN,
  };
  assert.equal(validateAiResult('explain_suggestion', base,
    {allowedNumbers: [], withinBudget: true}).valid, true);
  const allergy = {...base,
    explanationEn: 'We picked this; it does not contain milk at all.'};
  assert.equal(validateAiResult('explain_suggestion', allergy,
    {allowedNumbers: [], withinBudget: true}).valid, false);
  const flip = {...base,
    explanationEn: 'We picked this and it is inside your budget.'};
  assert.equal(validateAiResult('explain_suggestion', flip,
    {allowedNumbers: [], withinBudget: false}).valid, false);
  assert.equal(validateAiResult('explain_suggestion', flip,
    {allowedNumbers: [], withinBudget: true}).valid, true);
});
