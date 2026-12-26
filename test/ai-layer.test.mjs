import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_SAFETY_NOTE_AR, AI_SAFETY_NOTE_EN, buildAiRequest, createAiLayer,
  deterministicMatchProduct, fallbackExplainSuggestion, normalizeArabicText,
  validateAiResult,
} from '../src/ai-layer.mjs';

// Canonical ingredients in catalog shape (id/ar/en), plus aliases a caller
// may supply. No live provider, no key, no network anywhere in this file.
const CANONICAL = [
  { id: 'rice', ar: 'أرز أبيض جاف', en: 'Dry white rice' },
  { id: 'lentils', ar: 'عدس بني جاف', en: 'Dry brown lentils' },
  { id: 'red_lentils', ar: 'عدس أصفر جاف', en: 'Dry red lentils' },
  { id: 'tomato', ar: 'طماطم', en: 'Tomatoes' },
  { id: 'bread', ar: 'عيش بلدي', en: 'Baladi bread' },
  { id: 'cheese', ar: 'جبنة بيضا سادة', en: 'Plain white cheese' },
  { id: 'egg', ar: 'بيض', en: 'Eggs' },
];
const EXPLAIN = {
  recipeId: 'lentil_soup', recipeAr: 'شوربة عدس', recipeEn: 'Lentil soup',
  meal: 'lunch', people: 4, ingredientNamesAr: ['عدس أصفر', 'بصل'],
  ingredientNamesEn: ['red lentils', 'onion'], withinBudget: true, cookMinutes: 35,
};
const okResponse = (result) => ({
  status: 200, ok: true, headers: { get: () => null },
  json: async () => ({ ok: true, result }),
});
const statusResponse = (status, headers = {}) => ({
  status, ok: false, headers: { get: (n) => headers[n.toLowerCase()] ?? null },
  json: async () => ({ ok: false }),
});
// deterministicFirst off here so the mocked-provider paths are exercised;
// the default-on behaviour has its own test below.
const layer = (fetchImpl, over = {}) => createAiLayer({
  endpoint: '/api/ai', fetchImpl, sleep: async () => {}, random: () => 0,
  deterministicFirst: false, ...over,
});

test('normalizeArabicText folds diacritics, tatweel, ة/ى/إ and Arabic-Indic digits', () => {
  assert.equal(normalizeArabicText('الأَرزُ الأبيض ٥ كجم!'), 'الارز الابيض 5 كجم');
  assert.equal(normalizeArabicText('جبنةٌ بيضاءـــى'), 'جبنه بيضاءي');
  assert.equal(normalizeArabicText('  Lentils,  DRY '), 'lentils dry');
});

test('deterministic matching: exact, brand+pack noise, Egyptian synonyms', () => {
  const exact = deterministicMatchProduct({ productName: 'طماطم', canonicalIngredients: CANONICAL });
  assert.equal(exact.ingredientId, 'tomato');
  assert.equal(exact.matchedBy, 'exact');
  const branded = deterministicMatchProduct({ productName: 'أرز الضحى ٥ كجم عبوة', canonicalIngredients: CANONICAL });
  assert.equal(branded.ingredientId, 'rice');
  const synonym = deterministicMatchProduct({ productName: 'رز مصري كيس 1 كيلو', canonicalIngredients: CANONICAL });
  assert.equal(synonym.ingredientId, 'rice');
  assert.equal(synonym.matchedBy, 'synonym');
  assert.equal(deterministicMatchProduct({ productName: 'قوطة بلدي', canonicalIngredients: CANONICAL }).ingredientId, 'tomato');
  assert.equal(deterministicMatchProduct({ productName: 'جبن أبيض', canonicalIngredients: CANONICAL }).ingredientId, 'cheese');
});

test('deterministic matching refuses ambiguity, unknowns and imitations', () => {
  const ambiguous = deterministicMatchProduct({ productName: 'عدس', canonicalIngredients: CANONICAL });
  assert.equal(ambiguous.ingredientId, null); // brown or red? never guess
  assert.equal(ambiguous.matchedBy, 'none');
  assert.ok(ambiguous.candidates.length >= 2);
  assert.equal(deterministicMatchProduct({ productName: 'شوكولاتة بالبندق', canonicalIngredients: CANONICAL }).ingredientId, null);
  assert.equal(deterministicMatchProduct({ productName: 'نكهة الأرز الصناعية', canonicalIngredients: CANONICAL }).ingredientId, null);
  // A specific lentil still matches its own canonical entry.
  assert.equal(deterministicMatchProduct({ productName: 'عدس أصفر', canonicalIngredients: CANONICAL }).ingredientId, 'red_lentils');
});

test('no endpoint means fallback-only, and the app still answers every task', async () => {
  const ai = createAiLayer();
  assert.equal(ai.stats().mode, 'fallback-only');
  const match = await ai.matchProduct({ productName: 'بيض بلدي', canonicalIngredients: CANONICAL });
  assert.equal(match.ingredientId, 'egg');
  assert.equal(match.source, 'fallback');
  assert.equal(match.fallbackReason, 'deterministic_confident');
  const uncertain = await ai.matchProduct({ productName: 'أرز بسمتي هندي', canonicalIngredients: CANONICAL });
  assert.equal(uncertain.fallbackReason, 'no_endpoint');
  const normalized = await ai.normalizeArabic({ text: 'الأرزُ' });
  assert.equal(normalized.normalized, 'الارز');
  const explained = await ai.explainSuggestion(EXPLAIN);
  assert.equal(explained.source, 'fallback');
  assert.equal(explained.safetyNoteAr, AI_SAFETY_NOTE_AR);
  assert.equal(explained.safetyNoteEn, AI_SAFETY_NOTE_EN);
  assert.match(explained.explanationAr, /جوه ميزانيتك/);
  assert.doesNotMatch(explained.explanationAr + explained.explanationEn, /سعر|جنيه|price|safe for/i);
});

test('a client key or a direct provider endpoint is rejected outright', () => {
  for (const config of [
    { endpoint: '/api/ai', apiKey: 'x' },
    { endpoint: '/api/ai?api_key=x' },
    { endpoint: 'https://worker.example/api/ai?token=x' },
  ]) {
    assert.throws(() => createAiLayer(config), (e) => e.code === 'client_key_forbidden');
  }
  assert.throws(
    () => createAiLayer({ endpoint: 'https://api.groq.com/openai/v1/chat/completions' }),
    (e) => e.code === 'direct_provider_endpoint_forbidden',
  );
  assert.throws(() => createAiLayer({ endpoint: 'http://example.com/api/ai' }),
    (e) => e.code === 'invalid_ai_endpoint');
});

test('mocked provider success: only task+payload leave the client, no auth header', async () => {
  const calls = [];
  const ai = layer(async (url, init) => {
    calls.push({ url, init });
    return okResponse({
      ingredientId: 'rice', confidence: 0.9, matchedBy: 'ai',
      candidates: [{ ingredientId: 'rice', score: 0.9 }],
    });
  });
  const r = await ai.matchProduct({ productName: 'أرز بسمتي فاخر', canonicalIngredients: CANONICAL });
  assert.equal(r.source, 'ai');
  assert.equal(r.ingredientId, 'rice');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/ai');
  assert.deepEqual(Object.keys(calls[0].init.headers), ['content-type']);
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(Object.keys(body).sort(), ['payload', 'schemaVersion', 'task']);
  assert.doesNotMatch(calls[0].init.body, /api_?key|authorization|secret/i);
});

test('cache: second identical call is served locally and cannot be poisoned', async () => {
  let calls = 0;
  const ai = layer(async () => {
    calls += 1;
    return okResponse({ normalized: 'ارز ابيض', tokens: ['ارز', 'ابيض'], changed: true });
  });
  const first = await ai.normalizeArabic({ text: 'أرز أبيض' });
  first.normalized = 'poisoned';
  const second = await ai.normalizeArabic({ text: 'أرز أبيض' });
  assert.equal(calls, 1);
  assert.equal(second.source, 'cache');
  assert.equal(second.normalized, 'ارز ابيض');
  ai.clearCache();
  await ai.normalizeArabic({ text: 'أرز أبيض' });
  assert.equal(calls, 2);
});

test('cache entries expire by TTL', async () => {
  let calls = 0, clock = 1_000_000;
  const ai = layer(async () => {
    calls += 1;
    return okResponse({ normalized: 'ارز', tokens: ['ارز'], changed: true });
  }, { now: () => clock, cacheTtlMs: 1000 });
  await ai.normalizeArabic({ text: 'أرز' });
  clock += 1001;
  const r = await ai.normalizeArabic({ text: 'أرز' });
  assert.equal(calls, 2);
  assert.equal(r.source, 'ai');
});

test('invalid AI schema falls back without retry: invented id, extra field, price, allergy claim', async () => {
  const cases = [
    ['match_product', { productName: 'أرز', canonicalIngredients: CANONICAL },
      { ingredientId: 'quinoa', confidence: 0.99, matchedBy: 'ai', candidates: [{ ingredientId: 'quinoa', score: 0.99 }] }],
    ['match_product', { productName: 'أرز', canonicalIngredients: CANONICAL },
      { ingredientId: 'rice', confidence: 0.9, matchedBy: 'ai', candidates: [{ ingredientId: 'rice', score: 0.9 }], priceEgp: 42 }],
    ['explain_suggestion', EXPLAIN, {
      explanationAr: 'وجبة حلوة وسعرها ٤٢ جنيه بس لأربعة أفراد هنا',
      explanationEn: 'A lovely meal for 4 people at a great price today',
      safetyNoteAr: AI_SAFETY_NOTE_AR, safetyNoteEn: AI_SAFETY_NOTE_EN,
    }],
    ['explain_suggestion', EXPLAIN, {
      explanationAr: 'وجبة آمنة تماما لمرضى حساسية البيض واللبن',
      explanationEn: 'Completely safe for egg and milk allergy sufferers',
      safetyNoteAr: AI_SAFETY_NOTE_AR, safetyNoteEn: AI_SAFETY_NOTE_EN,
    }],
    ['normalize_arabic', { text: 'أرز' },
      { normalized: 'ارز عضوي', tokens: ['ارز', 'عضوي'], changed: true }],
  ];
  for (const [task, input, result] of cases) {
    let calls = 0;
    const ai = layer(async () => { calls += 1; return okResponse(result); });
    const r = await ai[{ match_product: 'matchProduct', normalize_arabic: 'normalizeArabic', explain_suggestion: 'explainSuggestion' }[task]](input);
    assert.equal(r.source, 'fallback', task);
    assert.equal(r.fallbackReason, 'invalid_schema', task);
    assert.equal(calls, 1, task); // no quota-burning retry on bad JSON
  }
});

test('validateAiResult is strict about shape, confidence and the safety notes', () => {
  const ctx = { canonicalIds: ['rice'] };
  assert.equal(validateAiResult('match_product',
    { ingredientId: null, confidence: 0.3, matchedBy: 'none', candidates: [] }, ctx).valid, true);
  assert.equal(validateAiResult('match_product',
    { ingredientId: null, confidence: 0.9, matchedBy: 'none', candidates: [] }, ctx).valid, false);
  assert.equal(validateAiResult('match_product',
    { ingredientId: 'rice', confidence: 0.4, matchedBy: 'ai', candidates: [{ ingredientId: 'rice', score: 0.4 }] }, ctx).valid, false);
  const explained = fallbackExplainSuggestion(EXPLAIN);
  assert.equal(validateAiResult('explain_suggestion', explained,
    { allowedNumbers: [4, 35] }).valid, true);
  assert.equal(validateAiResult('explain_suggestion',
    { ...explained, safetyNoteEn: 'All good, trust me.' },
    { allowedNumbers: [4, 35] }).valid, false);
});

test('5xx retries with exponential backoff, then succeeds', async () => {
  const sleeps = [];
  let calls = 0;
  const ai = layer(async () => {
    calls += 1;
    return calls < 3 ? statusResponse(503)
      : okResponse({ normalized: 'ارز', tokens: ['ارز'], changed: true });
  }, { sleep: async (ms) => sleeps.push(ms), backoffBaseMs: 100 });
  const r = await ai.normalizeArabic({ text: 'أرز' });
  assert.equal(r.source, 'ai');
  assert.equal(r.attempts, 3);
  assert.deepEqual(sleeps, [100, 200]);
});

test('timeout and network failure fall back after retries', async () => {
  const hanging = layer(() => new Promise(() => {}), { timeoutMs: 100, maxRetries: 1 });
  const timedOut = await hanging.normalizeArabic({ text: 'أرز' });
  assert.equal(timedOut.source, 'fallback');
  assert.equal(timedOut.fallbackReason, 'timeout');
  assert.equal(timedOut.attempts, 2);
  assert.equal(timedOut.normalized, 'ارز');

  const down = layer(async () => { throw new Error('socket closed'); }, { maxRetries: 0 });
  const r = await down.matchProduct({ productName: 'طماطم', canonicalIngredients: CANONICAL });
  assert.equal(r.fallbackReason, 'network_error');
  assert.equal(r.ingredientId, 'tomato'); // fallback still does the job
});

test('429 with a long Retry-After falls back at once instead of burning quota', async () => {
  let calls = 0;
  const ai = layer(async () => { calls += 1; return statusResponse(429, { 'retry-after': '3600' }); });
  const r = await ai.normalizeArabic({ text: 'أرز' });
  assert.equal(r.fallbackReason, 'quota');
  assert.equal(calls, 1);
});

test('circuit breaker stops calling a failing provider, then half-opens by time', async () => {
  let calls = 0, clock = 5_000_000;
  const ai = layer(async () => { calls += 1; return statusResponse(500); },
    { maxRetries: 0, circuitFailureThreshold: 2, circuitCooldownMs: 60000, now: () => clock });
  await ai.normalizeArabic({ text: 'أرز' });
  await ai.normalizeArabic({ text: 'عدس' });
  const blocked = await ai.normalizeArabic({ text: 'طماطم' });
  assert.equal(blocked.fallbackReason, 'circuit_open');
  assert.equal(calls, 2);
  clock += 60001;
  await ai.normalizeArabic({ text: 'طماطم' });
  assert.equal(calls, 3);
});

test('local daily budget caps provider attempts, retries included', async () => {
  let calls = 0;
  const ai = layer(async () => { calls += 1; return statusResponse(503); },
    { maxRetries: 4, dailyCallBudget: 2 });
  const r = await ai.normalizeArabic({ text: 'أرز' });
  assert.equal(r.fallbackReason, 'local_quota');
  assert.equal(calls, 2);
  assert.equal(ai.stats().attemptsToday, 2);
});

test('non-JSON and ok:false envelopes fall back', async () => {
  const notJson = layer(async () => ({
    status: 200, ok: true, headers: { get: () => null },
    json: async () => { throw new Error('not json'); },
  }));
  assert.equal((await notJson.normalizeArabic({ text: 'أرز' })).fallbackReason, 'invalid_response');
  const refused = layer(async () => ({
    status: 200, ok: true, headers: { get: () => null },
    json: async () => ({ ok: false, error: 'ai_disabled' }),
  }));
  assert.equal((await refused.normalizeArabic({ text: 'أرز' })).fallbackReason, 'invalid_response');
});

test('explain input accepts no allergy, price or budget-amount field at all', async () => {
  const ai = createAiLayer();
  await assert.rejects(() => ai.explainSuggestion({ ...EXPLAIN, allergies: ['egg'] }),
    (e) => e.code === 'invalid_explanation_input');
  await assert.rejects(() => ai.explainSuggestion({ ...EXPLAIN, budgetPiasters: 10000 }),
    (e) => e.code === 'invalid_explanation_input');
  await assert.rejects(() => ai.matchProduct({ productName: 'أرز', canonicalIngredients: [] }),
    (e) => e.code === 'invalid_canonical_ingredients');
});

test('buildAiRequest carries the prohibitions and schema for the worker', () => {
  const req = buildAiRequest('match_product', { productName: 'أرز الضحى', canonicalIngredients: CANONICAL });
  assert.match(req.system, /Never state or imply any price/);
  assert.match(req.system, /safe or unsafe for an allergy/);
  assert.equal(req.schema.additionalProperties, false);
  assert.equal(req.maxOutputTokens, 300);
  // The canonical list the model may choose from is in the payload, ids only
  // from the caller — and no key-shaped material anywhere in the request.
  assert.doesNotMatch(JSON.stringify(req), /api_?key|authorization/i);
});

test('deterministic-first (default) spends no quota where rules already answer', async () => {
  let calls = 0;
  const ai = createAiLayer({
    endpoint: '/api/ai', sleep: async () => {}, random: () => 0,
    fetchImpl: async () => {
      calls += 1;
      return okResponse({
        ingredientId: 'rice', confidence: 0.8, matchedBy: 'ai',
        candidates: [{ ingredientId: 'rice', score: 0.8 }],
      });
    },
  });
  const exact = await ai.matchProduct({ productName: 'طماطم', canonicalIngredients: CANONICAL });
  assert.equal(exact.fallbackReason, 'deterministic_confident');
  const normalized = await ai.normalizeArabic({ text: 'الأرزُ' });
  assert.equal(normalized.fallbackReason, 'deterministic_rules');
  assert.equal(calls, 0);
  // An uncertain match is exactly where the model earns its quota.
  const uncertain = await ai.matchProduct({ productName: 'أرز بسمتي هندي فاخر', canonicalIngredients: CANONICAL });
  assert.equal(uncertain.source, 'ai');
  assert.equal(calls, 1);
});
