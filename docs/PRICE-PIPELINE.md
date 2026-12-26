# Kaffini live-price pipeline — extractor framework + scheduler

Status: framework only (2026-12-27). Nothing here is scheduled, no workflow
is enabled, and no new prices were fetched to build it. It is the reviewed
path for refreshing `data/extracted-prices.json` (see
`docs/PRICE-EXTRACTION.md` for the 241-row extraction it refreshes) without
a manual price ledger and without inventing prices.

Files:

- `src/price-sources.mjs` — seller registry, cadence/TTL, rate limits,
  stop-on-block classification, row validation, merge/dedupe, and the
  public-page adapters. Pure logic: no network, no filesystem.
- `scripts/extract-prices.mjs` — the only fetcher. Dry-run by default;
  fetching needs `--fetch` **and** an explicit reviewed `--targets` file.
- `test/price-sources.test.mjs` — registry, scheduling, merge, adapter and
  extractor-core tests (injected fetch/sleep; tests never touch the network).

## Ground rules

1. **Public pages only.** No login, no captcha/paywall bypass, no private
   app APIs, no browser impersonation, no proxy/IP rotation, no crawling or
   sitemap walking. The extractor fetches only URLs listed in a reviewed
   targets file, on that seller's allowlisted public hosts, with an honest
   `KaffiniPriceBot` user-agent.
2. **Fail-closed, no invented prices.** A row exists only if a public page
   itself stated product name + EGP price (JSON-LD `Product`/`Offer` or
   OpenGraph price meta) and the row records seller, `sourceUrl` and
   `observedAt`. Missing currency, pack, source or date ⇒ no row. Where no
   fresh extracted price exists, Kaffini keeps its labelled fictional price.
3. **Ordinary rate.** One request at a time per seller, 3–5 s apart, capped
   per run (12–30 by seller). This is a price check a few times a week, not
   a scrape.
4. **Stop on block.** HTTP 401/403/429, a captcha/login wall, or a 5xx stops
   that seller immediately — no retry in the same run, no workaround. The
   state file records a cooldown of at least a day or one full cadence
   (whichever is longer), doubling on consecutive blocks, capped at a week.
   `Retry-After` may only lengthen the cooldown.
5. **Source/date are never rewritten.** Merge keeps each row's own
   `sourceUrl`/`observedAt`; a newer observation of the same offer replaces
   it, an older one never downgrades it, and a same-day different price is
   kept as a visible conflict — never averaged. Existing rows are preserved
   verbatim; merge is not a cleanup tool.
6. **No valid rows ⇒ no write.** An all-blocked or zero-valid run leaves the
   price book byte-identical (exit code 3). Only block/cooldown state is
   recorded, so a blocked seller is not retried on the next tick.

## Seller registry

Cadence = how often a refresh is due. TTL = how long a row may be presented
as current by the pipeline (the UI's own 30-day stale demotion in
`src/price-extract.mjs` still applies on top). Flyer sellers are weekly and
their rows must carry a `validFrom`/`validTo` window. App-only sellers
(Breadfast, Rabbit) are read only via public comparison pages — never the
app. Sellers with no verified public host have fetch **disabled** in code
(empty allowlist); enabling one means adding a verified host + reviewed
targets + a parser fixture in one reviewed change, not flipping a flag.

| Seller | Channel | Cadence | TTL | Min interval | Max req/run | Fetch |
|---|---|---|---|---|---|---|
| Amazon.eg | marketplace | 72 h | 14 d | 5 s | 20 | amazon.eg |
| Noon Egypt (+ Minutes) | marketplace | 24 h | 7 d | 4 s | 24 | noon.com |
| Carrefour Egypt | supermarket web | 48 h | 14 d | 3 s | 24 | carrefouregypt.com |
| Kheir Zaman | flyer | 7 d | 14 d | 5 s | 12 | off — host unverified |
| BIM Egypt | flyer | 7 d | 14 d | 5 s | 12 | off — host unverified |
| Breadfast | app-only, indirect | 7 d | 14 d | 5 s | 20 | fattuta.com only |
| Talabat Egypt | marketplace | 48 h | 7 d | 4 s | 30 | talabat.com |
| Rabbit | app-only, indirect | 7 d | 14 d | 5 s | 20 | fattuta.com only |
| InstaShop Egypt | app-only, indirect | 7 d | 7 d | 5 s | 12 | off — no current public source |
| Spinneys Egypt | supermarket web | 48 h | 14 d | 3 s | 24 | spinneys-egypt.com |
| Seoudi Market | supermarket web | 72 h | 14 d | 3 s | 20 | seoudisupermarket.com |
| Metro Market Egypt | supermarket web | 72 h | 14 d | 3 s | 20 | off — host unverified |
| Kazyon | flyer | 7 d | 14 d | 5 s | 12 | kazyon.com, window required |

Talabat rows keep their exact grocer name (`Talabat Egypt (talabat mart)`);
the registry id exists only for scheduling and allowlisting.

## Targets file

Fetching is driven by an explicit, reviewed list — one entry per public
product/flyer page, with the ingredient and pack stated by the reviewer
(never guessed from the product name):

```json
[
  {
    "sellerId": "carrefour",
    "ingredient": "rice",
    "pack": "1 kg",
    "url": "https://www.carrefouregypt.com/<verified-product-path>"
  },
  {
    "sellerId": "kazyon",
    "ingredient": "rice",
    "pack": "1 kg",
    "url": "https://kazyon.com/<verified-flyer-path>",
    "validFrom": "2026-12-25",
    "validTo": "2026-12-31"
  }
]
```

Paths above are placeholders: a target is added only after a human has
opened the public page and confirmed it shows that product, pack and an EGP
price without login. Targets on non-allowlisted hosts are refused, never
fetched. Redirects are followed manually (max 3) and re-checked against the
allowlist each hop.

## Running it

```sh
# Dry-run plan (default): who is due, who is cooling down. No network.
node scripts/extract-prices.mjs

# Fetch reviewed targets, print the report, write nothing.
node scripts/extract-prices.mjs --fetch --targets data/price-targets.json

# Fetch and persist (price book + data/price-source-state.json), only if at
# least one valid new/updated row was extracted.
node scripts/extract-prices.mjs --fetch --write --targets data/price-targets.json

# One seller, ignoring cadence (cooldown still applies unless --force is
# also given; --force never overrides a host allowlist or a block).
node scripts/extract-prices.mjs --fetch --seller noon --targets data/price-targets.json
```

Exit codes: `0` ok/dry-run · `2` usage/config error · `3` fetch ran but no
valid rows, existing price book preserved.

State (`data/price-source-state.json`, created on first `--write`) holds
only scheduling facts per seller — `lastRunAt`, `lastSuccessAt`,
`lastBlockedAt`, `blockedUntil`, `lastOutcome`, `consecutiveBlocks`. It
never contains prices.

## Scheduling design (not enabled)

One daily tick is enough: the script itself decides who is due from each
seller's cadence and cooldown, so a daily run naturally refreshes Noon
daily, supermarkets every 2–3 days, and flyer/indirect sellers weekly.
Runs must never overlap (`concurrency` group, no cancel-in-progress: a
half-finished run that already fetched should finish and record state).
Results land as a **pull request for review**, never a direct push — a
human checks the diff (seller, source, date, price movement) before prices
reach users. No secrets are needed: the workflow uses only the built-in
`GITHUB_TOKEN` with least-privilege permissions, and only if/when Ahmed
approves enabling it.

Example only — do not commit this as `.github/workflows/…` without that
approval:

```yaml
# .github/workflows/price-refresh.yml  (EXAMPLE — not enabled)
name: price-refresh
on:
  schedule:
    - cron: '17 1 * * *'   # daily 01:17 UTC; script gates per-seller cadence
  workflow_dispatch: {}
permissions:
  contents: write
  pull-requests: write
concurrency:
  group: price-refresh
  cancel-in-progress: false
jobs:
  refresh:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - name: Dry-run plan
        run: node scripts/extract-prices.mjs
      - name: Fetch reviewed targets
        id: fetch
        run: |
          set +e
          node scripts/extract-prices.mjs --fetch --write \
            --targets data/price-targets.json | tee price-report.json
          echo "exit=$?" >> "$GITHUB_OUTPUT"
      - name: Tests
        run: node --test test/price-sources.test.mjs test/price-extract.test.mjs
      - name: Open review PR (only when prices actually changed)
        if: steps.fetch.outputs.exit == '0'
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          branch="prices/$(date -u +%F)"
          git config user.name "kaffini-price-bot"
          git config user.email "kaffini-price-bot@users.noreply.github.com"
          git checkout -b "$branch"
          git add data/extracted-prices.json data/price-source-state.json
          git commit -m "prices: scheduled public-page refresh $(date -u +%F)"
          git push origin "$branch"
          gh pr create --title "Price refresh $(date -u +%F)" \
            --body "Automated public-page extraction. Review seller/source/date per row before merging. Report: see workflow log."
      - name: Upload report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: price-report
          path: price-report.json
```

Local cron equivalent (same gating, same fail-closed write):

```cron
# m h dom mon dow — daily 03:17 Africa/Cairo, review the diff before commit
17 3 * * * cd /path/to/Kaffini && node scripts/extract-prices.mjs --fetch --write --targets data/price-targets.json >> /tmp/kaffini-prices.log 2>&1
```

## Enabling a seller / handling a block

- **Enable** (Kheir Zaman, BIM, Metro, InstaShop): verify a public host a
  human can open without login, add it to the registry allowlist, add
  reviewed targets, add a parser fixture test from that page's structured
  data, and state the evidence in the PR. If the only source is a flyer,
  targets must carry the validity window.
- **Blocked** (403/429/captcha): do nothing clever. The cooldown runs, rows
  age into stale demotion, and the labelled fictional price takes over where
  nothing fresh remains. Re-check manually after the cooldown; if a seller
  blocks repeatedly, disable it in the registry with a note — that is a
  result, reported with evidence, not a problem to route around.
- **Price looks wrong**: the row's `sourceUrl` + `observedAt` are the audit
  trail. Fix by removing/replacing that target in review, never by editing
  a price by hand.
