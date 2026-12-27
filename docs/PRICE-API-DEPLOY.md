# Kaffini worker — deploy guide (Ahmed, $0): prices + AI + refresh cron

Lane J. A read-only Cloudflare Worker that serves the extracted seller
prices (`data/extracted-prices.json`, see `docs/PRICE-EXTRACTION.md`)
so the app can refresh prices without a new release — and falls back
deterministically to the bundled copy of the same file when the API is
unreachable. **No price is ever invented**: every row carries seller +
`sourceUrl` + `observedAt`, rows older than 30 days (or past a flyer
`validTo`) are demoted below fresh rows and labelled stale, and where
no extracted row exists the app keeps its labelled fictional price.

## What you get

| Route | Purpose | Cache |
|---|---|---|
| `GET /api/health` | Liveness + dataset summary | `no-store` |
| `GET /api/prices?ingredient=&seller=&includeStale=&limit=&asOf=` | Rows, fresh first, stale demoted | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=86400` + ETag/304 |
| `GET /api/prices/manifest` | Counts, sellers, ingredients, `datasetVersion` | `s-maxage=300` + ETag/304 |
| `POST /api/ai` | In-app AI (Workers AI binding): `{schemaVersion, task, payload}` → validated `{ok, source, result}`; deterministic fallback when AI is off/missing/failing | `no-store` |

- `ingredient` is the snake_case id (`rice`, `cooking_oil`); spaces and
  hyphens are accepted (`cooking oil`, `cooking-oil`).
- `seller` is a case-insensitive substring (`carrefour` → Carrefour
  Egypt, `talabat` → every Talabat variant seller).
- `includeStale=false` drops stale/unknown rows; default keeps them,
  demoted and labelled.
- `limit` 1–1000, default 500. `asOf` (real `YYYY-MM-DD`) exists for
  testing/reproducibility; the app does not send it.
- HEAD mirrors GET headers, OPTIONS answers CORS, anything else is a
  JSON 404/405. **There is no public price-write endpoint** — only
  the cron writes prices, to KV, from structured seller data.
- `POST /api/ai`: task allowlist (`match_product`,
  `normalize_arabic`, `explain_suggestion`), 32 KB payload cap,
  prompt rebuilt server-side, model output strict-validated
  (canonical ids only, no price claim, no allergy-safety claim).
  Model = `AI_MODEL` var, default
  `@cf/meta/llama-3.1-8b-instruct-fp8-fast` (small, free tier).
  Kill switch `AI_ENABLED=0`. Disabled/missing-binding/error/
  timeout/invalid output all answer 200 with the deterministic
  fallback (`source:"fallback"` + `fallbackReason`). See
  docs/AI-LAYER.md.
- Every response names its data source (`dataSource` +
  `X-Kaffini-Data-Source`): `kv`, `r2`, or `bundled`. A bound store
  that is missing/broken falls back to `bundled` and adds
  `fallbackReason`; it never serves an empty or invented list.

Files: `worker/entry.mjs` (Cloudflare entry, inlines the bundled JSON),
`worker/index.mjs` (routes/AI/cron), `worker/wrangler.toml` (config),
`src/price-api-core.mjs` (shared pure logic: validation, stale
demotion, manifest, cache policy), `src/price-refresh-core.mjs`
(server-only refresh logic shared with the Node runner),
`src/ai-layer.mjs` (AI tasks/validation/fallbacks),
`src/price-api-client.mjs` (app client),
`test/price-api.test.mjs` + `test/worker-ai-refresh.test.mjs`
(injected fetch/AI/KV, no network).

## Cost: zero, by design

- Workers free plan: 100,000 requests/day account-wide, 5 Cron
  Triggers/account (this Worker uses 1). No card is needed for the
  Workers/KV/Workers AI free plans.
- Workers AI free: 10,000 Neurons/day, resets 00:00 UTC; past the
  cap requests fail (the app falls back deterministically) — on the
  free plan there is no overage bill. The default small model keeps
  each `/api/ai` call to a few hundred output tokens max.
- KV free plan: 100,000 reads + 1,000 writes/day, 1 GB. The dataset
  is a few hundred KB; the cron writes ~5 keys twice a week.
- Optional R2 has a free allowance (10 GB-month) **but** R2 generally
  requires a payment method on the account and bills past the
  allowance. Under the free-only rule, **skip R2** unless Ahmed
  explicitly decides otherwise; KV or plain bundled deploys cover
  everything. The R2 code path exists so the choice stays open, not
  because it is recommended.
- Client + HTTP caching (manifest poll, ETag revalidation, 1-hour
  shared cache) keep request volume tiny: a user who opens the app
  costs at most a manifest check, and prices only when
  `datasetVersion` changes.
- Limits move over time; the Cloudflare dashboard shows current usage
  and limits. If the free daily request cap were ever hit, the app
  client falls back to bundled prices — degraded, never broken, and
  still never invented.

## Ahmed's steps (one time, ~10 minutes)

Prerequisite: Node.js on the PC (for `npx wrangler`). Nothing is
installed into the repo; `npx` fetches Wrangler on demand.

1. **Cloudflare account** — create a free account at cloudflare.com
   (email + password; no card, no domain purchase). Pick the free
   Workers plan if asked. Choose a `workers.dev` subdomain when
   prompted — the API URL becomes
   `https://kaffini-prices.<your-subdomain>.workers.dev`.
2. **Log in from the repo root:**
   ```sh
   npx wrangler login
   ```
   A browser window opens; approve. The token stays on Ahmed's PC —
   never commit it, never paste it in chat.
3. **Create the KV namespace and inject its id** (coordinator step,
   once): `npx wrangler kv namespace create PRICES_KV`, then replace
   `REPLACE_WITH_KV_NAMESPACE_ID` in `worker/wrangler.toml` with the
   returned id. That placeholder is the only edit the config needs.
4. **Deploy:**
   ```sh
   npx wrangler deploy --config worker/wrangler.toml
   ```
   Wrangler prints the live URL. No secrets, no API key: Workers AI
   and KV are bindings. Until the first cron run seeds KV, the
   Worker serves the bundled `data/extracted-prices.json`.
5. **Verify** (replace the host with the printed URL):
   ```sh
   curl https://kaffini-prices.<your-subdomain>.workers.dev/api/health
   curl "https://kaffini-prices.<your-subdomain>.workers.dev/api/prices?ingredient=rice"
   curl https://kaffini-prices.<your-subdomain>.workers.dev/api/prices/manifest
   ```
   Expect `ok:true`, `dataSource:"bundled"` (later `"kv"`), counts
   matching the manifest, every price row carrying `seller`,
   `sourceUrl`, `observedAt`, `freshness` and `sourceLabel`, and
   health naming `ai.binding:true` + `priceRefresh.kvBound:true`.
   Also spot-check AI:
   ```sh
   curl -X POST https://kaffini-prices.<your-subdomain>.workers.dev/api/ai \
     -H 'content-type: application/json' \
     -d '{"schemaVersion":"kaffini-ai-0.1","task":"normalize_arabic","payload":{"text":"أرز أبيض"}}'
   ```
   Expect `ok:true` with `source:"ai"` (or an honest
   `source:"fallback"` + reason — never an error page).
6. **Point the app at it** — pass the URL as `baseUrl` and the bundled
   JSON as `bundledData` to `createPriceApiClient`
   (`src/price-api-client.mjs`). Until that wiring lands, the app
   simply keeps using bundled prices; deploying the Worker first is
   safe and changes nothing for users.
7. **(Optional) Cron cache-warm** — set `SELF_URL` in `[vars]` in
   `worker/wrangler.toml` to the live URL and redeploy. The cron
   (Mon+Thu 04:17 UTC) then also warms the edge cache after writing
   KV. Without it the cron still refreshes and logs a summary.

## Refreshing prices (the normal loop)

Two schedulers, one implementation (`src/price-refresh-core.mjs`):
the Worker cron below, and/or the GitHub workflow runner
(docs/AUTOMATION.md) which commits `data/extracted-prices.json`.
Running both is harmless (same merge rules, observedAt never
regresses); running either alone is enough. A coordinator re-run of
the public extraction (`docs/PRICE-EXTRACTION.md`) can still publish
a regenerated dataset either of two ways:

- **Bundled (default, simplest):** commit the new JSON and redeploy
  (`npx wrangler deploy --config worker/wrangler.toml`). The app's
  bundled fallback updates with its next release; the API updates
  immediately.
- **KV override (no redeploy):** with the namespace id injected
  (step 3 above), each manual refresh is:
  ```sh
  npx wrangler kv key put --binding PRICES_KV extracted-prices.json \
    --path data/extracted-prices.json --config worker/wrangler.toml
  ```
  The Worker picks it up within its 5-minute isolate memo (plus HTTP
  cache TTLs); `dataSource` flips to `kv` and `datasetVersion`
  changes, which is the app's signal to refetch. Deleting the key
  reverts to the bundled dataset automatically.

Rollback is the same moves in reverse: redeploy the previous commit,
or delete/replace the KV key. There is no database to migrate.

## Cron: Mon+Thu sliced price refresh (4 slices/day)

`worker/wrangler.toml` registers one Cron Trigger
(`17 4,10,16,22 * * 1,4` — four slices each Mon/Thu, still 1 of the
free plan's 5 triggers/account). Slicing is not optional: Workers
Free caps **50 subrequests per invocation**, while one unbudgeted
pass over the recorded dataset plans ~134 (114 capped pages +
robots). Each slice therefore budgets 40 raw fetches
(`PRICE_REFRESH_MAX_SUBREQUESTS`, bounded 1..45; robots, redirects
and retries count), checks sellers/pages **oldest-observation
first**, and records budget-deferred sellers as `skipped` in health
instead of dying mid-run. See
`docs/PRICE-COVERAGE-AUDIT-2026-12-27.md`. — the Cloudflare alternative to the
GitHub price-refresh workflow, running the exact same
`src/price-refresh-core.mjs` logic as `scripts/price-refresh-runner.mjs`
(the runner is now the Node shell: filesystem, extractor modules,
CLI). The `scheduled` handler in `worker/index.mjs`:

- re-checks the public `sourceUrl`s already recorded in the current
  dataset (KV first, else bundled), sequentially at an ordinary rate
  (per-host delay, default 1.5 s; per-seller page cap, default 6/slice),
  `robots.txt` respected, honest `KaffiniPriceRefresh` User-Agent,
- **stop-on-block per seller/host**: 401/403/429 or a captcha page
  stops that seller and host for the run — no retry, no workaround,
  no login/captcha/paywall bypass, social hosts never fetched,
- merges **only validated structured prices with an explicit EGP
  currency** (JSON-LD Product offers / og:price meta / microdata)
  whose product name and stated pack size confidently match the
  recorded product; loose page text, missing/wrong currency,
  AggregateOffer lowPrice, unavailable offers, pack conflicts,
  ambiguous ties and >5x price jumps are rejected. Expired
  flyer-window rows are never refreshed from their old flyer page. **No price is ever invented**; rows
  nobody refreshed keep their recorded date and stale-demote,
- writes the merged dataset (`extracted-prices.json`), health
  (`price-refresh-health.json`), `manifest.json` and `last-cron.json`
  to KV when bound (a transient KV read failure never overwrites the
  dataset key), then optionally warms the edge cache via `SELF_URL`,
- logs a structured summary (dashboard Worker logs). Without KV the
  refresh still runs for the summary but nothing persists.

Kill switch: `PRICE_REFRESH_ENABLED=0` in `[vars]` reduces the cron
to validation/bookkeeping — no seller page is fetched. Rate knobs
(`PRICE_REFRESH_MAX_PAGES_PER_SELLER`, `_MAX_SUBREQUESTS`, `_DELAY_MS`, `_TIMEOUT_MS`,
`_RETRIES`) are bounded in code; see `worker/wrangler.toml`.

Honest limits: flyer/aggregator-sourced rows whose pages carry no
structured price will not refresh this way — they age and are
labelled stale until a coordinator extraction or a drop-in extractor
(Node runner only) renews them. Degraded health says so; nothing is
hidden.

## Secrets: server-side only

No secret is required to run this Worker (Workers AI + KV are
bindings, not keys), and the app client sends no keys or tokens. If
a future extraction
source ever needs a credential:

```sh
npx wrangler secret put SOME_API_KEY --config worker/wrangler.toml
```

and read it from `env` inside `worker/index.mjs` only. Never put a
secret in `wrangler.toml`, the repo, the app, or chat. Wrangler's own
login token likewise stays on Ahmed's PC.

## App client contract (`src/price-api-client.mjs`)

```js
import {createPriceApiClient} from './src/price-api-client.mjs';
import bundledData from './data/extracted-prices.json'; // however the app loads it

const prices = createPriceApiClient({
  baseUrl: 'https://kaffini-prices.<your-subdomain>.workers.dev',
  bundledData,
});
const manifest = await prices.getManifest();   // poll; watch datasetVersion
const rice = await prices.getPrices({ingredient: 'rice'});
```

- `source` on every answer: `api`, `bundled` (no baseUrl configured),
  or `bundled-fallback` (+ `fallbackReason`: `network_error`,
  `timeout`, `http_<status>`, `invalid_json`, `schema_mismatch`).
  The UI should label fallback answers as possibly older.
- Fallback is deterministic: same bundled data + filters + date ⇒
  identical rows/order, computed by the same core the Worker runs.
- An honest empty API result (`count: 0`) is returned as-is, not
  masked by bundled data.
- Remote rows are re-validated client-side; a row without
  seller/source/date is dropped, and a payload whose rows all fail
  validation triggers fallback instead of a silent zero.
- In-memory TTL cache + ETag revalidation; 5 s timeout by default.
  `getHealth()` never pretends: unreachable API ⇒ `{ok:false}`.

## Troubleshooting

- `dataSource:"bundled"` with `fallbackReason:"kv_key_missing"` — KV
  is bound but the key was never put; run the `kv key put` command
  above, or unbind KV. Prices are still served from the bundle.
- Stale-looking prices after a refresh — check `generatedAt` /
  `datasetVersion` in `/api/prices/manifest`, then the 5-minute
  isolate memo and the 1-hour shared cache; `stale-while-revalidate`
  means the first hit after expiry may be the old copy while the edge
  refreshes. Rows also go stale by age (30 days) even when the
  dataset is current — that is the demotion rule working, and the
  fix is a fresh extraction, not a cache purge.
- Deploy asks for a subdomain/account — finish step 1 in the
  dashboard, then re-run `npx wrangler login` + deploy.
- Anything billing-shaped appears — stop; the free-only rule wins.
  The bundled-only app keeps working with the Worker deleted.
