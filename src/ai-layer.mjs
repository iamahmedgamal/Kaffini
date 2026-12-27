// Kaffini in-app AI layer (Ahmed 2026-12-27: always AI inside the
// application so work keeps moving, with no Muse/agent runtime dependency).
//
// Architecture — the key never reaches the client:
//   app (this module, createAiLayer) --POST {task, payload}--> Kaffini worker
//   worker (server-side secret / Workers AI binding) --> free AI provider
//   worker returns {ok:true, result:{...}} and this module strict-validates
//   the result before anything in the app may use it.
//
// Hard rules, enforced in code, not just in the prompt:
//   * No client key: a config carrying apiKey/secret/token/authorization is
//     rejected, an endpoint pointing straight at a provider host is
//     rejected, and no Authorization header is ever sent from here.
//   * AI never invents prices: explanation text carrying a price word or a
//     number the engine did not supply is rejected wholesale.
//   * AI never decides allergy safety: allergy data is not even accepted as
//     input, safety claims in AI text are rejected, and every explanation
//     carries the fixed check-the-label note verbatim. Allergy eligibility
//     stays with the deterministic engine/catalog fail-closed rules.
//   * AI down / no endpoint / quota exhausted / invalid JSON or schema =>
//     deterministic fallback (exact/synonym/token matching, rule-based
//     Arabic normalization, template explanation). The app keeps working.
//   * Matching only ever returns a canonical ingredient id the caller
//     supplied, or null. Unknown is null, never a guess dressed as a match.
//
// This module is isomorphic and dependency-free: the worker imports
// buildAiRequest + validateAiResult from the same file and rebuilds the
// prompt server-side (a client-supplied prompt is never trusted), while the
// app imports createAiLayer. Top-level names are ai-prefixed because
// scripts/build-demo.mjs concatenates modules into one scope.
// See docs/AI-LAYER.md for providers, free tiers and Ahmed's key steps.

export const AI_SCHEMA_VERSION = 'kaffini-ai-0.1';
export const AI_TASKS = Object.freeze(['match_product', 'normalize_arabic', 'explain_suggestion']);
export const AI_SAFETY_NOTE_AR = 'راجع ملصق كل منتج بنفسك لو عندك حساسية؛ الشرح ده مش تأكيد أمان.';
export const AI_SAFETY_NOTE_EN = 'Check every product label yourself if you have an allergy; this explanation is not a safety confirmation.';
export const AI_ERRORS = Object.freeze([
  'unknown_ai_task', 'invalid_ai_input', 'invalid_product_name',
  'invalid_canonical_ingredients', 'duplicate_canonical_id', 'invalid_text',
  'invalid_explanation_input', 'invalid_ai_config', 'client_key_forbidden',
  'invalid_ai_endpoint', 'direct_provider_endpoint_forbidden',
]);

// Server-side provider presets for the worker only. No model is baked in:
// the worker reads AI_MODEL from its own environment so a model retiring
// (free tiers churn) is a config change, not a code change. baseUrl values
// are where the WORKER calls; createAiLayer refuses them as client endpoints.
export const AI_PROVIDER_PRESETS = Object.freeze([
  Object.freeze({ id: 'cloudflare-workers-ai', kind: 'workers-ai-binding', serverOnly: true, binding: 'AI', secretEnv: null, baseUrl: null }),
  Object.freeze({ id: 'gemini', kind: 'openai-compatible', serverOnly: true, binding: null, secretEnv: 'AI_API_KEY', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/' }),
  Object.freeze({ id: 'groq', kind: 'openai-compatible', serverOnly: true, binding: null, secretEnv: 'AI_API_KEY', baseUrl: 'https://api.groq.com/openai/v1' }),
  Object.freeze({ id: 'openrouter', kind: 'openai-compatible', serverOnly: true, binding: null, secretEnv: 'AI_API_KEY', baseUrl: 'https://openrouter.ai/api/v1' }),
]);
const aiProviderHosts = ['generativelanguage.googleapis.com', 'api.groq.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com'];

const aiFail = (code) => { const e = new TypeError(code); e.code = code; throw e; };
const aiIsRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
  && (Object.getPrototypeOf(v) === null || Object.getPrototypeOf(Object.getPrototypeOf(v)) === null);
const aiIdPattern = /^[a-z][a-z0-9_-]{0,39}$/;
const aiUnsafeText = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
const aiClone = (v) => JSON.parse(JSON.stringify(v));
function aiStableStringify(v) {
  if (Array.isArray(v)) return '[' + v.map(aiStableStringify).join(',') + ']';
  if (aiIsRecord(v)) return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + aiStableStringify(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
function aiCheckFields(record, allowed, code) {
  if (!aiIsRecord(record)) aiFail(code);
  for (const key of Object.keys(record)) if (!allowed.has(key)) aiFail(code);
}
const aiIsCleanText = (v, max) => typeof v === 'string' && v.trim().length > 0
  && v.length <= max && !aiUnsafeText.test(v);

// ---------------------------------------------------------------------------
// Deterministic Arabic normalization (the fallback, and the yardstick every
// AI normalization is measured against). Mirrors the catalog nameKey rules
// (diacritic/tatweel strip, ة→ه, ى→ي, إأآ→ا, ؤ→و, ئ→ي) and adds
// Arabic-Indic / Eastern digit folding and punctuation removal.
// ---------------------------------------------------------------------------
export function normalizeArabicText(text) {
  if (typeof text !== 'string') aiFail('invalid_text');
  return text.normalize('NFKC')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0640\u064b-\u0652\u0670]/g, '')
    .replace(/[إأآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

// Egyptian dialect / spelling synonyms, normalized form -> canonical token.
// Deliberately small and unambiguous: a wrong synonym is a wrong match.
const aiSynonyms = new Map(Object.entries({
  'رز': 'ارز', 'قوطه': 'طماطم', 'بندوره': 'طماطم', 'خبز': 'عيش',
  'لبن': 'حليب', 'جبن': 'جبنه', 'فراخ': 'دجاج', 'لحمه': 'لحم',
  'بيضه': 'بيض', 'سمنه': 'سمن', 'زبد': 'زبده', 'مكرونه': 'مكرونه',
}));
// Pack/unit/marketing noise in seller product names: never identity.
const aiNoiseTokens = new Set([
  'عبوه', 'كيس', 'علبه', 'زجاجه', 'قاروره', 'كرتونه', 'حجم', 'وزن', 'صافي',
  'جديد', 'عرض', 'خصم', 'فاخر', 'ممتاز', 'كيلو', 'كجم', 'جرام', 'جم', 'غ',
  'لتر', 'مل', 'مللي', 'وحده', 'قطعه', 'حبه', 'عدد', 'g', 'kg', 'ml', 'l',
  'pack', 'new', 'offer',
]);
// A flavour/imitation product is not the ingredient, however it is named.
const aiImitationTokens = new Set(['نكهه', 'طعم', 'بديل', 'شبيه', 'flavour', 'flavor', 'imitation']);

function aiContentTokens(text) {
  const out = [];
  for (const raw of normalizeArabicText(text).split(' ')) {
    if (!raw || /^\d+$/.test(raw) || aiNoiseTokens.has(raw)) continue;
    const token = aiSynonyms.get(raw) ?? raw;
    if (!out.includes(token)) out.push(token);
  }
  return out;
}
const aiUsedSynonym = (text) => normalizeArabicText(text).split(' ')
  .some((t) => aiSynonyms.has(t) && aiSynonyms.get(t) !== t);

// ---------------------------------------------------------------------------
// Input validation. Malformed caller input throws (engine-style TypeError
// with a stable .code); it is never silently repaired, because a typo'd
// field must not quietly drop data. Unknown fields are malformed.
// ---------------------------------------------------------------------------
function aiValidateCanonical(list) {
  if (!Array.isArray(list) || list.length === 0 || list.length > 500) aiFail('invalid_canonical_ingredients');
  const seen = new Set();
  return list.map((entry) => {
    aiCheckFields(entry, new Set(['id', 'ar', 'en', 'aliases', 'unit']), 'invalid_canonical_ingredients');
    if (typeof entry.id !== 'string' || !aiIdPattern.test(entry.id)) aiFail('invalid_canonical_ingredients');
    if (seen.has(entry.id)) aiFail('duplicate_canonical_id');
    seen.add(entry.id);
    const ar = entry.ar ?? null, en = entry.en ?? null;
    if ((ar !== null && !aiIsCleanText(ar, 120)) || (en !== null && !aiIsCleanText(en, 120)) || (!ar && !en)) {
      aiFail('invalid_canonical_ingredients');
    }
    const aliases = entry.aliases ?? [];
    if (!Array.isArray(aliases) || aliases.length > 10 || aliases.some((a) => !aiIsCleanText(a, 120))) {
      aiFail('invalid_canonical_ingredients');
    }
    return { id: entry.id, ar, en, aliases: [...aliases] };
  });
}

function aiValidateInput(task, payload) {
  if (!AI_TASKS.includes(task)) aiFail('unknown_ai_task');
  if (task === 'match_product') {
    aiCheckFields(payload, new Set(['productName', 'canonicalIngredients']), 'invalid_ai_input');
    if (!aiIsCleanText(payload.productName, 200)) aiFail('invalid_product_name');
    return {
      productName: payload.productName.trim(),
      canonicalIngredients: aiValidateCanonical(payload.canonicalIngredients),
    };
  }
  if (task === 'normalize_arabic') {
    aiCheckFields(payload, new Set(['text']), 'invalid_ai_input');
    if (!aiIsCleanText(payload.text, 200)) aiFail('invalid_text');
    return { text: payload.text.trim() };
  }
  // explain_suggestion: engine facts only. There is deliberately no field
  // for allergies, budget amount or price — what is not sent cannot leak,
  // and what the AI never sees it cannot pronounce on.
  aiCheckFields(payload, new Set([
    'recipeId', 'recipeAr', 'recipeEn', 'meal', 'people',
    'ingredientNamesAr', 'ingredientNamesEn', 'withinBudget', 'cookMinutes',
  ]), 'invalid_explanation_input');
  const names = (v) => v === undefined ? []
    : (Array.isArray(v) && v.length <= 12 && v.every((n) => aiIsCleanText(n, 80)) ? [...v] : aiFail('invalid_explanation_input'));
  if (typeof payload.recipeId !== 'string' || !aiIdPattern.test(payload.recipeId)
    || !aiIsCleanText(payload.recipeAr, 120) || !aiIsCleanText(payload.recipeEn, 120)
    || !['breakfast', 'lunch', 'dinner'].includes(payload.meal)
    || !Number.isSafeInteger(payload.people) || payload.people < 1 || payload.people > 12
    || typeof payload.withinBudget !== 'boolean'
    || !(payload.cookMinutes === undefined || payload.cookMinutes === null
      || (Number.isSafeInteger(payload.cookMinutes) && payload.cookMinutes >= 1 && payload.cookMinutes <= 600))) {
    aiFail('invalid_explanation_input');
  }
  return {
    recipeId: payload.recipeId, recipeAr: payload.recipeAr.trim(), recipeEn: payload.recipeEn.trim(),
    meal: payload.meal, people: payload.people,
    ingredientNamesAr: names(payload.ingredientNamesAr),
    ingredientNamesEn: names(payload.ingredientNamesEn),
    withinBudget: payload.withinBudget, cookMinutes: payload.cookMinutes ?? null,
  };
}

// ---------------------------------------------------------------------------
// Deterministic fallbacks. Same result shapes the AI must produce, so the
// caller cannot tell (except via `source`) which path answered.
// ---------------------------------------------------------------------------
const aiRound4 = (n) => Math.round(n * 10000) / 10000;

export function deterministicMatchProduct(input) {
  const { productName, canonicalIngredients } = aiValidateInput('match_product', input);
  const productTokens = aiContentTokens(productName);
  const productSet = new Set(productTokens);
  const imitation = productTokens.some((t) => aiImitationTokens.has(t));
  const synonym = aiUsedSynonym(productName);
  const scored = canonicalIngredients.map((entry) => {
    let best = 0, exact = false;
    for (const variant of [entry.ar, entry.en, ...entry.aliases]) {
      if (!variant) continue;
      if (normalizeArabicText(variant) === normalizeArabicText(productName)) exact = true;
      const tokens = aiContentTokens(variant);
      if (!tokens.length) continue;
      const hits = tokens.filter((t) => productSet.has(t)).length;
      if (!hits) continue;
      const dice = (2 * hits) / (productTokens.length + tokens.length);
      const coverage = hits / tokens.length;
      // The first token of a canonical name is its core (أرز in أرز أبيض
      // جاف); seller names carry brand/pack tokens the canonical name lacks,
      // so core+coverage scores above raw Dice. Full coverage is near-proof.
      const core = productSet.has(tokens[0]) ? 0.55 + 0.25 * coverage : 0;
      best = Math.max(best, dice, core, coverage === 1 ? 0.92 : 0);
    }
    if (exact) best = 1;
    if (imitation) best = Math.min(best, 0.4);
    return { ingredientId: entry.id, score: aiRound4(best), exact };
  }).filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || (a.ingredientId < b.ingredientId ? -1 : 1));
  const top = scored[0] ?? null;
  const second = scored[1] ?? null;
  // Accept only a clear winner: عدس alone fits both lentils and must stay
  // unmatched rather than pick one and price/allergy-check the wrong food.
  const accepted = !!top && top.score >= 0.55
    && (!second || top.score - second.score >= 0.08 || top.score >= 0.92);
  return {
    ingredientId: accepted ? top.ingredientId : null,
    confidence: accepted ? top.score : Math.min(top?.score ?? 0, 0.54),
    matchedBy: accepted ? (top.exact ? 'exact' : synonym ? 'synonym' : 'token') : 'none',
    candidates: scored.slice(0, 5).map(({ ingredientId, score }) => ({ ingredientId, score })),
  };
}

export function fallbackNormalizeArabic(input) {
  const { text } = aiValidateInput('normalize_arabic', input);
  const normalized = normalizeArabicText(text);
  return { normalized, tokens: normalized ? normalized.split(' ') : [], changed: normalized !== text };
}

const aiMealAr = { breakfast: 'فطار', lunch: 'غدا', dinner: 'عشا' };
export function fallbackExplainSuggestion(input) {
  const p = aiValidateInput('explain_suggestion', input);
  const arIngredients = p.ingredientNamesAr.length
    ? `، ومكوناتها الأساسية: ${p.ingredientNamesAr.join('، ')}` : '';
  const enIngredients = p.ingredientNamesEn.length
    ? `, built on ${p.ingredientNamesEn.join(', ')}` : '';
  const arMinutes = p.cookMinutes ? ` وبتاخد حوالي ${p.cookMinutes} دقيقة حسب بيانات الوصفة.` : '';
  const enMinutes = p.cookMinutes ? ` It takes about ${p.cookMinutes} minutes by the recipe data.` : '';
  return {
    explanationAr: `اخترنا «${p.recipeAr}» لأنها وجبة ${aiMealAr[p.meal]} على قد ${p.people} من الناس${arIngredients}، `
      + (p.withinBudget ? 'وحسابات كفّيني حطّتها جوه ميزانيتك.' : 'وحسابات كفّيني شايفة إنها برّه ميزانيتك الحالية.')
      + arMinutes,
    explanationEn: `We picked "${p.recipeEn}" as a ${p.meal} for ${p.people} people${enIngredients}, `
      + (p.withinBudget ? 'and Kaffini\'s own maths puts it inside your budget.' : 'and Kaffini\'s own maths puts it outside your current budget.')
      + enMinutes,
    safetyNoteAr: AI_SAFETY_NOTE_AR,
    safetyNoteEn: AI_SAFETY_NOTE_EN,
  };
}

function aiFallback(task, payload) {
  if (task === 'match_product') return deterministicMatchProduct(payload);
  if (task === 'normalize_arabic') return fallbackNormalizeArabic(payload);
  return fallbackExplainSuggestion(payload);
}

// ---------------------------------------------------------------------------
// Strict result validation. The provider's JSON is untrusted input: exact
// field sets, closed enums, bounded numbers, canonical ids only, and the
// price/allergy prohibitions re-checked on the text itself.
// ---------------------------------------------------------------------------
const aiPriceClaim = /سعر|جنيه|قرش|أرخص|رخيص|تكلفة|ببلاش|مجاني|\begp\b|\bprice\b|\bcosts?\b|\bcheap\b|\bfree\b|piaster/i;
// Allergy-safety claims in either language, incl. the paraphrases a small
// model actually produces ("مفيهوش لبن", "does not contain milk",
// "suitable for people with..."). Still a denylist, not a proof: the
// exact safety note + fallback remain the real guard.
const aiAllergyClaim = /آمن|خال[يية]|بدون حساسية|لا يسبب|مناسب لمرضى|يصلح لمرضى|مفيهوش|مفيهاش|مش بيسبب|allergy[- ]free|allergen[- ]free|free from|safe for|won'?t cause|does ?n[o']t contain|contains no|suitable for (?:people|anyone|those) with/i;
const aiWithinBudgetClaim = /جوه ميزانيتك|داخل الميزانية|في حدود الميزانية|inside your budget|within (?:your |the )?budget/i;
const aiOverBudgetClaim = /برّه ميزانيتك|بره ميزانيتك|خارج الميزانية|أعلى من الميزانية|outside your (?:current )?budget|over (?:your |the )?budget|exceeds? (?:your |the )?budget/i;

export function validateAiResult(task, result, context = {}) {
  if (!AI_TASKS.includes(task)) aiFail('unknown_ai_task');
  const errors = [];
  const bad = (code) => errors.push(code);
  if (!aiIsRecord(result)) return { valid: false, errors: ['not_an_object'] };
  const exactFields = (allowed) => {
    for (const key of Object.keys(result)) if (!allowed.has(key)) bad('unknown_field:' + key);
    for (const key of allowed) if (!(key in result)) bad('missing_field:' + key);
  };
  if (task === 'match_product') {
    exactFields(new Set(['ingredientId', 'confidence', 'matchedBy', 'candidates']));
    const canonicalIds = new Set(context.canonicalIds ?? []);
    const { ingredientId, confidence, matchedBy, candidates } = result;
    if (!(ingredientId === null || (typeof ingredientId === 'string' && canonicalIds.has(ingredientId)))) bad('ingredient_not_canonical');
    if (!(typeof confidence === 'number' && Number.isFinite(confidence) && confidence >= 0 && confidence <= 1)) bad('invalid_confidence');
    // The worker may answer with its own deterministic fallback
    // (envelope source:'fallback', context.source mirrors it): then
    // matchedBy honestly names the rule that matched. Every other
    // check — canonical id, confidence, candidates — still applies,
    // so the label can never smuggle an invented ingredient through.
    const matchedByAllowed = context.source === 'fallback'
      ? ['exact', 'synonym', 'token', 'none'] : ['ai', 'none'];
    if (!matchedByAllowed.includes(matchedBy)) bad('invalid_matched_by');
    if (ingredientId === null && (matchedBy !== 'none' || !(confidence < 0.55))) bad('null_match_must_be_unconfident');
    if (ingredientId !== null && (matchedBy === 'none' || !(confidence >= 0.55))) bad('match_must_be_confident');
    if (!Array.isArray(candidates) || candidates.length > 5) bad('invalid_candidates');
    else {
      const seen = new Set();
      let previous = Infinity;
      for (const c of candidates) {
        if (!aiIsRecord(c) || Object.keys(c).sort().join() !== 'ingredientId,score'
          || !canonicalIds.has(c.ingredientId) || seen.has(c.ingredientId)
          || !(typeof c.score === 'number' && c.score >= 0 && c.score <= 1) || c.score > previous) {
          bad('invalid_candidate'); break;
        }
        seen.add(c.ingredientId); previous = c.score;
      }
      if (ingredientId !== null && candidates.length
        && (candidates[0].ingredientId !== ingredientId || Math.abs(candidates[0].score - confidence) > 0.01)) {
        bad('top_candidate_mismatch');
      }
      if (ingredientId !== null && !candidates.length) bad('match_without_candidates');
    }
  } else if (task === 'normalize_arabic') {
    exactFields(new Set(['normalized', 'tokens', 'changed']));
    const { normalized, tokens, changed } = result;
    if (!aiIsCleanText(normalized, 200) || normalizeArabicText(normalized) !== normalized) bad('not_normalized');
    if (!Array.isArray(tokens) || tokens.some((t) => typeof t !== 'string')
      || tokens.join(' ') !== normalized) bad('tokens_mismatch');
    if (typeof changed !== 'boolean') bad('invalid_changed');
    if (typeof context.inputText === 'string' && Array.isArray(tokens)) {
      // Normalization may respell what was there; it may not introduce a
      // word that was not in the input or a known synonym of one.
      const allowed = new Set([...aiContentTokens(context.inputText),
        ...normalizeArabicText(context.inputText).split(' ')]);
      if (tokens.some((t) => !allowed.has(t))) bad('foreign_token');
    }
  } else {
    exactFields(new Set(['explanationAr', 'explanationEn', 'safetyNoteAr', 'safetyNoteEn']));
    const { explanationAr, explanationEn, safetyNoteAr, safetyNoteEn } = result;
    if (!aiIsCleanText(explanationAr, 400) || explanationAr.length < 10 || !/\p{Script=Arabic}/u.test(explanationAr)) bad('invalid_explanation_ar');
    if (!aiIsCleanText(explanationEn, 400) || explanationEn.length < 10
      || !/[A-Za-z]/.test(explanationEn) || /\p{Script=Arabic}/u.test(explanationEn)) bad('invalid_explanation_en');
    if (safetyNoteAr !== AI_SAFETY_NOTE_AR) bad('safety_note_ar_changed');
    if (safetyNoteEn !== AI_SAFETY_NOTE_EN) bad('safety_note_en_changed');
    const allowedNumbers = new Set((context.allowedNumbers ?? []).map(String));
    for (const text of [explanationAr, explanationEn]) {
      if (typeof text !== 'string') continue;
      if (aiPriceClaim.test(text)) bad('price_claim');
      if (aiAllergyClaim.test(text)) bad('allergy_safety_claim');
      // The budget sentence must not contradict the engine fact it was
      // given (prompt-only enforcement let a model flip it).
      if (context.withinBudget === true && aiOverBudgetClaim.test(text)) bad('budget_contradiction');
      if (context.withinBudget === false && aiWithinBudgetClaim.test(text)) bad('budget_contradiction');
      for (const digits of normalizeArabicText(text).match(/\d+/g) ?? []) {
        if (!allowedNumbers.has(digits)) bad('unsupplied_number:' + digits);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

// JSON-schema-shaped contracts, shared verbatim with the worker prompt.
const aiDeepFreeze = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(aiDeepFreeze); Object.freeze(v); } return v; };
export const AI_TASK_SCHEMAS = aiDeepFreeze({
  match_product: {
    type: 'object', additionalProperties: false,
    required: ['ingredientId', 'confidence', 'matchedBy', 'candidates'],
    properties: {
      ingredientId: { type: ['string', 'null'], description: 'A canonical id from the supplied list, or null when unsure.' },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
      matchedBy: { enum: ['ai', 'none'] },
      candidates: {
        type: 'array', maxItems: 5,
        items: {
          type: 'object', additionalProperties: false, required: ['ingredientId', 'score'],
          properties: { ingredientId: { type: 'string' }, score: { type: 'number', minimum: 0, maximum: 1 } },
        },
      },
    },
  },
  normalize_arabic: {
    type: 'object', additionalProperties: false,
    required: ['normalized', 'tokens', 'changed'],
    properties: {
      normalized: { type: 'string', maxLength: 200 },
      tokens: { type: 'array', items: { type: 'string' } },
      changed: { type: 'boolean' },
    },
  },
  explain_suggestion: {
    type: 'object', additionalProperties: false,
    required: ['explanationAr', 'explanationEn', 'safetyNoteAr', 'safetyNoteEn'],
    properties: {
      explanationAr: { type: 'string', minLength: 10, maxLength: 400 },
      explanationEn: { type: 'string', minLength: 10, maxLength: 400 },
      safetyNoteAr: { const: AI_SAFETY_NOTE_AR },
      safetyNoteEn: { const: AI_SAFETY_NOTE_EN },
    },
  },
});

// Worker-side prompt construction. The worker calls this with the payload it
// received and forwards system/user/schema to whichever provider is
// configured; the client never sends a prompt of its own.
export function buildAiRequest(task, payload) {
  const clean = aiValidateInput(task, payload);
  const system = [
    'You are a small helper inside Kaffini, an Egyptian meal-budget app.',
    'Reply with one JSON object only, exactly matching the supplied schema. No markdown, no extra fields.',
    'Never state or imply any price, cost or amount of money. Never state or imply that a food is safe or unsafe for an allergy.',
    task === 'match_product'
      ? 'Match the seller product name to at most one canonical ingredient id from the supplied list. Brand, pack size and marketing words are not identity. If unsure, ingredientId is null, matchedBy is "none" and confidence is below 0.55.'
      : task === 'normalize_arabic'
        ? 'Normalize the Arabic text: strip diacritics/tatweel, fold إأآ to ا, ة to ه, ى to ي, ؤ to و, ئ to ي, Arabic-Indic digits to Western digits, remove punctuation, collapse spaces. Introduce no word that was not in the input.'
        : 'Explain in Egyptian Arabic and in English why this already-chosen recipe was suggested, using only the supplied facts. The budget sentence must reflect withinBudget exactly. Copy the two safety notes verbatim.',
  ].join(' ');
  return {
    schemaVersion: AI_SCHEMA_VERSION, task, payload: clean, system,
    user: JSON.stringify({ task, payload: clean, schema: AI_TASK_SCHEMAS[task] }),
    schema: AI_TASK_SCHEMAS[task], maxOutputTokens: 300,
  };
}

// ---------------------------------------------------------------------------
// Client layer: talks only to Kaffini's own worker endpoint.
// ---------------------------------------------------------------------------
function aiValidateEndpoint(endpoint) {
  if (endpoint === undefined || endpoint === null) return null;
  if (typeof endpoint !== 'string' || !endpoint.trim()) aiFail('invalid_ai_endpoint');
  const value = endpoint.trim();
  if (value.startsWith('/') && !value.startsWith('//')) {
    if (/[?&](api_?key|key|token|secret)=/i.test(value)) aiFail('client_key_forbidden');
    return value;
  }
  let url;
  try { url = new URL(value); } catch { aiFail('invalid_ai_endpoint'); }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) aiFail('invalid_ai_endpoint');
  if (url.username || url.password) aiFail('client_key_forbidden');
  for (const param of url.searchParams.keys()) {
    if (/^(api_?key|key|token|secret|authorization)$/i.test(param)) aiFail('client_key_forbidden');
  }
  if (aiProviderHosts.some((h) => url.hostname === h || url.hostname.endsWith('.' + h))) {
    aiFail('direct_provider_endpoint_forbidden');
  }
  return value;
}

export function createAiLayer(config = {}) {
  if (!aiIsRecord(config)) aiFail('invalid_ai_config');
  for (const key of Object.keys(config)) {
    if (/^(api_?key|secret|token|authorization|password)$/i.test(key)) aiFail('client_key_forbidden');
  }
  aiCheckFields(config, new Set([
    'endpoint', 'fetchImpl', 'timeoutMs', 'maxRetries', 'backoffBaseMs',
    'backoffMaxMs', 'cacheTtlMs', 'cacheMaxEntries', 'dailyCallBudget',
    'circuitFailureThreshold', 'circuitCooldownMs', 'deterministicFirst',
    'now', 'sleep', 'random',
  ]), 'invalid_ai_config');
  const endpoint = aiValidateEndpoint(config.endpoint);
  const fetchImpl = config.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : null);
  if (fetchImpl !== null && typeof fetchImpl !== 'function') aiFail('invalid_ai_config');
  const num = (value, fallback, min, max) => {
    const v = value ?? fallback;
    if (!(typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max)) aiFail('invalid_ai_config');
    return v;
  };
  const timeoutMs = num(config.timeoutMs, 6000, 100, 30000);
  const maxRetries = num(config.maxRetries, 2, 0, 4);
  const backoffBaseMs = num(config.backoffBaseMs, 300, 0, 10000);
  const backoffMaxMs = num(config.backoffMaxMs, 4000, 0, 30000);
  const cacheTtlMs = num(config.cacheTtlMs, 6 * 60 * 60 * 1000, 0, 7 * 24 * 60 * 60 * 1000);
  const cacheMaxEntries = num(config.cacheMaxEntries, 200, 0, 2000);
  // Per-device courtesy cap only; the worker enforces the real global quota
  // under the provider's free limit (docs/AI-LAYER.md). Retries count, as
  // they do against most providers' free quotas.
  const dailyCallBudget = num(config.dailyCallBudget, 60, 0, 10000);
  const circuitFailureThreshold = num(config.circuitFailureThreshold, 3, 1, 20);
  const circuitCooldownMs = num(config.circuitCooldownMs, 60000, 0, 3600000);
  // Free quotas are tens-to-hundreds of calls a day, so spend them only
  // where rules cannot answer: normalization is a closed rule set, and a
  // high-confidence deterministic match needs no model. Explanations and
  // uncertain matches still go to the AI. Opt out with false.
  const deterministicFirst = config.deterministicFirst ?? true;
  if (typeof deterministicFirst !== 'boolean') aiFail('invalid_ai_config');
  const now = config.now ?? (() => Date.now());
  const sleep = config.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const random = config.random ?? Math.random;
  if (typeof now !== 'function' || typeof sleep !== 'function' || typeof random !== 'function') aiFail('invalid_ai_config');

  const cache = new Map();
  let budgetDay = null, attemptsToday = 0;
  let consecutiveFailures = 0, circuitOpenUntil = 0;

  const fallbackResult = (task, payload, reason, attempts) => ({
    ...aiFallback(task, payload), source: 'fallback', fallbackReason: reason, attempts,
  });
  const noteFailure = () => {
    consecutiveFailures += 1;
    if (consecutiveFailures >= circuitFailureThreshold) circuitOpenUntil = now() + circuitCooldownMs;
  };
  const backoff = async (attempt) => {
    const wait = Math.min(backoffMaxMs, backoffBaseMs * 2 ** attempt)
      + Math.floor(random() * backoffBaseMs * 0.25);
    if (wait > 0) await sleep(wait);
  };
  const contextFor = (task, payload) => task === 'match_product'
    ? { canonicalIds: payload.canonicalIngredients.map((c) => c.id) }
    : task === 'normalize_arabic'
      ? { inputText: payload.text }
      : { allowedNumbers: [payload.people, ...(payload.cookMinutes ? [payload.cookMinutes] : [])] };

  async function callWorker(payload, task) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller?.abort();
        const e = new Error('ai_timeout'); e.code = 'ai_timeout'; reject(e);
      }, timeoutMs);
    });
    const request = Promise.resolve().then(() => fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ schemaVersion: AI_SCHEMA_VERSION, task, payload }),
      credentials: 'omit',
      ...(controller ? { signal: controller.signal } : {}),
    }));
    request.catch(() => {}); // a late rejection after timeout is not unhandled
    try { return await Promise.race([request, timeout]); }
    finally { clearTimeout(timer); }
  }

  async function run(task, rawPayload) {
    const payload = aiValidateInput(task, rawPayload);
    if (deterministicFirst && task === 'normalize_arabic') {
      return fallbackResult(task, payload, 'deterministic_rules', 0);
    }
    if (deterministicFirst && task === 'match_product') {
      const ruled = deterministicMatchProduct(payload);
      if (ruled.ingredientId && ruled.confidence >= 0.92) {
        return { ...ruled, source: 'fallback', fallbackReason: 'deterministic_confident', attempts: 0 };
      }
    }
    if (!endpoint) return fallbackResult(task, payload, 'no_endpoint', 0);
    if (!fetchImpl) return fallbackResult(task, payload, 'no_fetch', 0);
    const cacheKey = task + ':' + aiStableStringify(payload);
    if (cacheTtlMs > 0 && cacheMaxEntries > 0) {
      const hit = cache.get(cacheKey);
      if (hit && now() - hit.at < cacheTtlMs) {
        cache.delete(cacheKey); cache.set(cacheKey, hit); // LRU refresh
        return { ...aiClone(hit.result), source: 'cache', fallbackReason: null, attempts: 0 };
      }
      if (hit) cache.delete(cacheKey);
    }
    if (now() < circuitOpenUntil) return fallbackResult(task, payload, 'circuit_open', 0);

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const day = new Date(now()).toISOString().slice(0, 10);
      if (day !== budgetDay) { budgetDay = day; attemptsToday = 0; }
      if (attemptsToday >= dailyCallBudget) return fallbackResult(task, payload, 'local_quota', attempt);
      attemptsToday += 1;
      let response;
      try {
        response = await callWorker(payload, task);
      } catch (error) {
        const reason = error?.code === 'ai_timeout' ? 'timeout' : 'network_error';
        if (attempt < maxRetries) { await backoff(attempt); continue; }
        noteFailure();
        return fallbackResult(task, payload, reason, attempt + 1);
      }
      const status = typeof response?.status === 'number' ? response.status : (response?.ok ? 200 : 500);
      if (status === 429) {
        const retryAfter = Number(response.headers?.get?.('retry-after'));
        // A long Retry-After means the free quota is gone for a while:
        // retrying only burns more of it. Fall back now.
        if (!(retryAfter > 0 && retryAfter <= 10) || attempt >= maxRetries) {
          return fallbackResult(task, payload, 'quota', attempt + 1);
        }
        await sleep(Math.min(backoffMaxMs, retryAfter * 1000));
        continue;
      }
      if (status >= 500) {
        if (attempt < maxRetries) { await backoff(attempt); continue; }
        noteFailure();
        return fallbackResult(task, payload, 'provider_error', attempt + 1);
      }
      if (status < 200 || status >= 300) {
        noteFailure();
        return fallbackResult(task, payload, 'http_' + status, attempt + 1);
      }
      let envelope;
      try { envelope = await response.json(); } catch {
        noteFailure();
        return fallbackResult(task, payload, 'invalid_response', attempt + 1);
      }
      if (!aiIsRecord(envelope) || envelope.ok === false || !('result' in envelope)) {
        noteFailure();
        return fallbackResult(task, payload, 'invalid_response', attempt + 1);
      }
      // Worker-side deterministic fallback (AI disabled/missing/failed/
      // invalid upstream): a valid, honest answer, not a failure — it
      // must not trip the circuit breaker or be cached as an AI result.
      const envelopeSource = envelope.source === 'fallback' ? 'fallback' : 'ai';
      const verdict = validateAiResult(task, envelope.result,
        {...contextFor(task, payload), source: envelopeSource});
      if (!verdict.valid) {
        // No retry: re-asking the same prompt mostly re-buys the same bad
        // JSON, and every attempt counts against the free quota.
        noteFailure();
        return fallbackResult(task, payload, 'invalid_schema', attempt + 1);
      }
      if (envelopeSource === 'fallback') {
        consecutiveFailures = 0;
        return {
          ...aiClone(envelope.result), source: 'fallback',
          fallbackReason: typeof envelope.fallbackReason === 'string'
            ? envelope.fallbackReason : 'worker_fallback',
          attempts: attempt + 1,
        };
      }
      consecutiveFailures = 0;
      if (cacheTtlMs > 0 && cacheMaxEntries > 0) {
        cache.set(cacheKey, { at: now(), result: aiClone(envelope.result) });
        while (cache.size > cacheMaxEntries) cache.delete(cache.keys().next().value);
      }
      return { ...aiClone(envelope.result), source: 'ai', fallbackReason: null, attempts: attempt + 1 };
    }
    return fallbackResult(task, payload, 'provider_error', maxRetries + 1);
  }

  return Object.freeze({
    matchProduct: (input) => run('match_product', input),
    normalizeArabic: (input) => run('normalize_arabic', input),
    explainSuggestion: (input) => run('explain_suggestion', input),
    clearCache: () => cache.clear(),
    stats: () => ({
      mode: endpoint && fetchImpl ? 'worker' : 'fallback-only',
      cacheEntries: cache.size, attemptsToday, dailyCallBudget,
      consecutiveFailures, circuitOpen: now() < circuitOpenUntil,
    }),
  });
}
