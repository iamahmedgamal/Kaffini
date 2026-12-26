# Kaffini price API — deploy guide (Ahmed, $0)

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

- `ingredient` is the snake_case id (`rice`, `cooking_oil`); spaces and
  hyphens are accepted (`cooking oil`, `cooking-oil`).
- `seller` is a case-insensitive substring (`carrefour` → Carrefour
  Egypt, `talabat` → every Talabat variant seller).
- `includeStale=false` drops stale/unknown rows; default keeps them,
  demoted and labelled.
- `limit` 1–1000, default 500. `asOf` (real `YYYY-MM-DD`) exists for
  testing/reproducibility; the app does not send it.
- HEAD mirrors GET headers, OPTIONS answers CORS, anything else is a
  JSON 404/405. **There is no write endpoint** — nobody can change
  prices through the API.
- Every response names its data source (`dataSource` +
  `X-Kaffini-Data-Source`): `kv`, `r2`, or `bundled`. A bound store
  that is missing/broken falls back to `bundled` and adds
  `fallbackReason`; it never serves an empty or invented list.

Files: `worker/entry.mjs` (Cloudflare entry, inlines the bundled JSON),
`worker/index.mjs` (routes/cron), `worker/wrangler.toml` (config),
`src/price-api-core.mjs` (shared pure logic: validation, stale
demotion, manifest, cache policy), `src/price-api-client.mjs` (app
client), `test/price-api.test.mjs` (injected fetch/data, no network).

## Cost: zero, by design

- Workers free plan: 100,000 requests/day account-wide, 5 Cron
  Triggers/account (this Worker uses 1), 10 ms CPU/invocation — the
  handler only filters/annotates a few hundred rows and edge-caches
  the result, so it sits far inside that. No card is needed for the
  Workers/KV free plan.
- Optional KV free plan: 100,000 reads + 1,000 writes/day, 1 GB. The
  dataset is a few hundred KB and the cron writes 2 small keys/week.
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
3. **Deploy:**
   ```sh
   npx wrangler deploy --config worker/wrangler.toml
   ```
   Wrangler prints the live URL. That is the whole required setup:
   no KV, no R2, no secrets. The Worker serves the bundled
   `data/extracted-prices.json` from this repo.
4. **Verify** (replace the host with the printed URL):
   ```sh
   curl https://kaffini-prices.<your-subdomain>.workers.dev/api/health
   curl "https://kaffini-prices.<your-subdomain>.workers.dev/api/prices?ingredient=rice"
   curl https://kaffini-prices.<your-subdomain>.workers.dev/api/prices/manifest
   ```
   Expect `ok:true`, `dataSource:"bundled"`, counts matching the
   manifest, and every price row carrying `seller`, `sourceUrl`,
   `observedAt`, `freshness` and `sourceLabel`.
5. **Point the app at it** — pass the URL as `baseUrl` and the bundled
   JSON as `bundledData` to `createPriceApiClient`
   (`src/price-api-client.mjs`). Until that wiring lands, the app
   simply keeps using bundled prices; deploying the Worker first is
   safe and changes nothing for users.
6. **(Optional) Cron cache-warm** — uncomment `[vars]` in
   `worker/wrangler.toml`, set `SELF_URL` to the live URL, redeploy.
   The weekly cron (Mon 03:17 UTC) then also warms the edge cache.
   Without it the cron still validates the dataset and logs a summary.

## Refreshing prices (the normal loop)

Extraction stays with the coordinator (`docs/PRICE-EXTRACTION.md`):
re-run the public extraction, regenerate `data/extracted-prices.json`,
never invent a row. Then publish one of two ways:

- **Bundled (default, simplest):** commit the new JSON and redeploy
  (`npx wrangler deploy --config worker/wrangler.toml`). The app's
  bundled fallback updates with its next release; the API updates
  immediately.
- **KV override (no redeploy):** one-time setup —
  ```sh
  npx wrangler kv namespace create PRICES_KV
  ```
  paste the returned id into the `[[kv_namespaces]]` block in
  `worker/wrangler.toml`, uncomment it, redeploy once. After that,
  each refresh is:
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

## Cron: what it does and does not do

`worker/wrangler.toml` registers one Cron Trigger (Mon 03:17 UTC,
free plan allows 5/account). The `scheduled` handler in
`worker/index.mjs`:

- reloads and validates the current dataset (KV/R2/bundled precedence),
- if KV is bound, writes `manifest.json` + `last-cron.json`
  bookkeeping (never the prices key),
- if `SELF_URL` is set, fetches its own manifest to warm the edge cache,
- logs a structured summary (visible in the dashboard's Worker logs).

It **never scrapes a seller, never writes prices, never invents a
row**. Seller extraction remains the coordinator's job, with its
public-pages-only rules. Delete the `[triggers]` block if Ahmed
prefers no cron; the API routes do not depend on it.

## Secrets: server-side only

No secret is required to run this API, and the app client sends no
keys or tokens (public read-only GET + CORS). If a future extraction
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
