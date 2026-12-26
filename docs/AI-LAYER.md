# Kaffini AI layer — 2026-12-27

Ahmed's instruction: always AI inside the application, so the work keeps
moving with no Muse/agent runtime dependency. This lane builds that layer.
It is **not wired into `web/app.mjs` or the demo bundle yet** — the
coordinator imports `createAiLayer({ endpoint: '/api/ai' })` when the worker
endpoint exists. Until then the layer runs fallback-only and every task
still answers deterministically.

Code: `src/ai-layer.mjs` (dependency-free, isomorphic) ·
Tests: `test/ai-layer.test.mjs` (mocked provider, no network, no key)

## Architecture — the key never reaches the client

```
app ──POST {schemaVersion, task, payload}──▶ Kaffini worker (/api/ai)
                                              │  secret / AI binding (server only)
                                              ▼
                                     free AI provider (any of below)
app ◀──{ok:true, result:{...}}── worker validates, then client re-validates
```

- The client sends **no key and no Authorization header, ever**. A config
  carrying `apiKey`/`secret`/`token`, an endpoint with a key in its query
  string, or an endpoint pointing straight at a provider host
  (`api.groq.com`, `openrouter.ai`, `generativelanguage.googleapis.com`, …)
  is rejected in code (`client_key_forbidden` /
  `direct_provider_endpoint_forbidden`).
- The worker imports `buildAiRequest` + `validateAiResult` from the same
  `src/ai-layer.mjs` and rebuilds the prompt server-side. A client-supplied
  prompt is never trusted; the client only names a task and its payload.
- Provider choice is worker environment (`AI_PROVIDER`, `AI_MODEL`,
  `AI_API_KEY` secret), never app code. Free models retire often; swapping
  one is a config change. `AI_PROVIDER_PRESETS` in the module lists the
  supported shapes: three OpenAI-compatible APIs + the Cloudflare Workers
  AI binding (which needs no key at all).

## The three tasks

| Task | Input | AI may return | Deterministic path |
| --- | --- | --- | --- |
| `match_product` | seller product name + caller-supplied canonical ingredients (`id/ar/en/aliases`) | one of those ids or `null`, confidence, candidates | exact / Egyptian-synonym (رز→أرز، قوطة→طماطم، فراخ→دجاج…) / token scoring; ambiguity (عدس alone = brown or red?) and imitations (نكهة الأرز) stay `null` |
| `normalize_arabic` | Arabic text | normalized text + tokens, no word that was not in the input | closed rule set: diacritics/tatweel strip, إأآ→ا, ة→ه, ى→ي, ؤ→و, ئ→ي, Arabic-Indic digits→Western, punctuation out |
| `explain_suggestion` | engine facts only: recipe names, meal, people, ingredient names, `withinBudget` boolean, minutes | AR + EN explanation + the fixed safety notes verbatim | Egyptian-Arabic/English template from the same facts |

**Deterministic-first (default):** normalization always answers by rules,
and a high-confidence (≥0.92) deterministic match answers by rules too.
Free quotas are tens-to-hundreds of calls a day; they are spent only on
uncertain matches and explanations. `deterministicFirst: false` opts out.

## Hard rules, enforced on the returned text — not just prompted

- **AI never invents prices.** Explanation text containing a price word
  (سعر/جنيه/قرش/price/cost/…) or any number the engine did not supply
  (only `people` and `cookMinutes` may appear) is rejected wholesale and
  the template explanation is used. Prices stay with the price
  extraction / labelled fictional prices, exactly as before.
- **AI never decides allergy safety.** Allergy data is not an accepted
  input field at all — there is nowhere to send it. Safety claims in AI
  text (آمن، خالٍ من، "safe for", "allergy-free"…) are rejected, and every
  explanation must carry the fixed check-the-label notes verbatim or it is
  discarded. Eligibility remains the engine/catalog fail-closed logic.
- **Strict JSON schema validation** (`validateAiResult`): exact field
  sets, closed enums, bounded confidence, canonical ids only, candidates
  sorted/unique, top candidate = chosen id, `null` match must be
  unconfident (<0.55), normalization may not introduce foreign tokens.
  Invalid schema ⇒ fallback, **no retry** (re-asking mostly re-buys the
  same bad JSON, and attempts count against free quotas).
- **Resilience:** 6s timeout (AbortController + race), retries only on
  network/timeout/5xx/short-`Retry-After` 429 with exponential backoff +
  jitter (max 2 by default), long-`Retry-After` 429 ⇒ immediate fallback
  (`quota`), circuit breaker after 3 consecutive failures (60s), LRU cache
  (6h TTL, 200 entries, validated AI results only — fallbacks are not
  cached, so recovery is immediate), per-device daily attempt budget
  (60 by default). Every result carries `source`
  (`ai`/`cache`/`fallback`), `fallbackReason` and `attempts`, so the UI
  and logs can always tell which path answered.
- **Privacy:** payloads contain product/recipe/ingredient names and a
  within-budget boolean. No identity, no allergies, no budget amount, no
  location. This matters most on free tiers whose terms may use inputs to
  improve the provider's products (see Gemini below).

## Provider options (free tiers checked 2026-12-27; verify in the console)

Limits move without notice — the numbers below are what public sources
reported in December 2026, and the provider console is the only authority
for Ahmed's own account. The worker cap (next section) is set *below*
whichever limit applies, so a limit cut degrades to fallback, not to a bill.

| Provider | Free shape | Reported free limit (Dec 2026) | Notes |
| --- | --- | --- | --- |
| **Cloudflare Workers AI** (recommended first) | binding in the worker, **no API key** | 10,000 Neurons/day, resets 00:00 UTC; on Workers Free, requests simply fail past the cap ([official pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)) | Hard zero-cost guarantee on the free plan: no card, no overage path. Small open models; Arabic quality must be spot-checked per model. |
| **Google Gemini API** | API key from AI Studio, OpenAI-compatible endpoint | per-project, per-model; Flash-Lite models reported ~500 requests/day, flagship Flash ~20/day; resets midnight Pacific | Best Arabic of the free options. Free-tier inputs are marked "used to improve our products" — acceptable here only because payloads carry no personal data. No card needed for the free tier; do not enable billing. |
| **Groq** | API key, OpenAI-compatible | chat models reported 10 req/min, 100 req/day, 200k tokens/day (tightened mid-Dec 2026) | Very fast. 100/day is the binding constraint; deterministic-first + cache make it viable. |
| **OpenRouter `:free` models** | API key, OpenAI-compatible | 20 req/min, 50 req/day ([free models](https://openrouter.ai/collections/free-models)); 1,000/day only after buying $10 of credits | **Do not buy the $10** — Ahmed pays nothing. 50/day is a last-resort provider, and free-model availability churns. |

Recommendation: start on **Cloudflare Workers AI** if the Kaffini worker
is on Cloudflare anyway (no key to manage, hard cap, zero cost by
construction), with **Gemini Flash-Lite** as the quality fallback if Arabic
explanations from the small models disappoint. The abstraction makes this
a worker-env decision, reversible any day.

## Ahmed's steps (account + key) — only he does these

1. Pick the provider above. For Cloudflare Workers AI there is **no key**:
   enable the `AI` binding on the worker and skip to step 4.
2. Create the free account (Gemini: AI Studio with his Google account;
   Groq/OpenRouter: their consoles). **Do not add a payment method and do
   not enable billing / a paid plan** — the free tier is the budget.
3. Create one API key named e.g. `kaffini-worker`. Paste it **only** into
   the worker's secret store (Cloudflare dashboard → worker → Settings →
   Variables and Secrets → `AI_API_KEY` as a *secret*, or
   `wrangler secret put AI_API_KEY`). Never in chat, never in the repo,
   never in the app. If a key ever appears anywhere else, revoke it and
   make a new one — that costs nothing.
4. Set worker variables: `AI_ENABLED=1`, `AI_PROVIDER`, `AI_MODEL`
   (a current free model id from the provider console), `AI_DAILY_CAP`
   (below). Deploy the worker route `/api/ai` (sketch below).
5. Tell Muse the provider + model chosen (not the key). Wiring the app
   to `/api/ai` and spot-checking Arabic output quality come next.

## Zero-cost guardrails and quotas

- **No card, no paid plan, no credit purchase** on any provider account.
  On Workers Free / Gemini free / Groq free / OpenRouter `:free`, hitting
  the cap returns errors — there is no overage to bill. If a provider ever
  demands a card to continue, that provider is dropped, not paid.
- **Worker-side global daily cap** (`AI_DAILY_CAP`, counted in KV/D1 —
  the per-device client budget is only a courtesy): set ≈80% of the free
  limit — e.g. Gemini Flash-Lite 400/day, Groq 80/day, OpenRouter 40/day,
  Workers AI a request cap (~200/day on a small model) plus a weekly look
  at the Neurons graph. Past the cap the worker returns `429` with a long
  `Retry-After` and the app falls back deterministically.
- **Per-IP rate limit** on `/api/ai` (Cloudflare rate-limiting rule or KV
  counter, e.g. 30/hour) so one abuser cannot drain the day's quota;
  payload size cap 32 KB; task allowlist; `maxOutputTokens` 300;
  temperature 0.
- **Kill switch:** `AI_ENABLED=0` makes the worker return `503`
  immediately; the app's circuit breaker + fallback carry on. No app
  release needed to stop AI spend or AI behaviour.
- **Client side already:** deterministic-first, 6h cache, 60
  attempts/device/day, no retry on invalid schema or long-`Retry-After`,
  circuit breaker. A provider outage is invisible to the user except
  explanations get plainer.
- **Monthly check (2 minutes):** provider console usage vs cap, model
  still free, no billing method attached. Free tiers are a favour, not a
  contract; the fallback is the guarantee.

## Worker sketch (server side — coordinator's lane to land)

```js
import { buildAiRequest, validateAiResult } from './ai-layer.mjs';

const BASE = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

export async function handleAi(request, env) {
  if (env.AI_ENABLED !== '1') return json({ ok: false, error: 'ai_disabled' }, 503);
  const { task, payload } = await request.json(); // size-capped before this
  const req = buildAiRequest(task, payload);      // throws on bad input → 400
  // KV/D1 daily counter vs env.AI_DAILY_CAP → 429 + Retry-After when spent.
  const upstream = await fetch(BASE[env.AI_PROVIDER] + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.AI_API_KEY}` },
    body: JSON.stringify({
      model: env.AI_MODEL, temperature: 0, max_tokens: req.maxOutputTokens,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.user },
      ],
    }),
  });
  if (!upstream.ok) return json({ ok: false, error: 'provider' }, upstream.status === 429 ? 429 : 502);
  const data = await upstream.json();
  let result;
  try { result = JSON.parse(data.choices[0].message.content); }
  catch { return json({ ok: false, error: 'bad_json' }, 502); }
  const context = task === 'match_product'
    ? { canonicalIds: payload.canonicalIngredients.map((c) => c.id) }
    : task === 'normalize_arabic'
      ? { inputText: payload.text }
      : { allowedNumbers: [payload.people, ...(payload.cookMinutes ? [payload.cookMinutes] : [])] };
  if (!validateAiResult(task, result, context).valid) {
    return json({ ok: false, error: 'invalid_schema' }, 502);
  }
  return json({ ok: true, result }, 200);
}
```

Workers AI variant: replace the `fetch` with
`env.AI.run(env.AI_MODEL, { messages: [...] })` and parse its `response`
(string or object) the same way; no `AI_API_KEY` exists in that setup.
Either way the client re-validates — the worker is a quota/key guard, not
a trust boundary for content.
