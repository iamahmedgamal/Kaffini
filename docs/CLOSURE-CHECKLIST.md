# Kaffini — exhaustive closure checklist (lane F audit)


Integrator + closure-audit update 2026-12-27: lanes A/B/C/H/I/D/J
integrated on d3d178e; closure audit on ea32738 fixed doc drift +
photo/AI/price-client defects, SW v10, demo 847,284 bytes in sync,
tests 860/860 (TMPDIR outside repo), seller hero, real dates,
screenshot matrix 74/0-overflow/0-contrast, known-red workflow/KV
tests closed (Cloudflare cron asserted). Body below is the original
b8e30d4 audit — items since closed are ticked; unticked = still owed.
Remaining honest gaps: first cron run unobserved, Meta license +
live vision probe, Ahmed/device screenshots + verdict, icon
approval (icons still []), catalog 158 recipes / 291 rows toward
Ahmed's 500/1000+ target, privacy/terms pages, hosting/domain.


Audited at `main` **b8e30d4** ("Cloudflare AI endpoint + cron price
refresh"), HANDOFF as of that commit. Method: plain-text read of
HANDOFF/README/manifest/wrangler/index.html/nutrition/photo docs +
full tree listing. **Tests were NOT re-run in this lane** (fresh-clone
execution-risk notice; needs Ahmed's go-ahead relayed for this clone —
his standing VM approval is recorded in memory/HANDOFF round 3, but
this lane did not presume it). Every count below is HANDOFF's claim,
labelled as such, not fresh proof. Nothing pushed.

Legend: `[x]` done+proven per HANDOFF · `[~]` built, proof owed ·
`[ ]` reachable, not done · `[A]` Ahmed-only decision/step ·
`[B]` blocked externally (evidence in HANDOFF).

## 0. Head / docs drift (fix first, cheap)
- [x] HANDOFF final section still says worker lane "DRAFT… NOT pushed,
  NOT deployed… `REPLACE_WITH_KV_NAMESPACE_ID` placeholder", but at
  b8e30d4 `worker/wrangler.toml` already carries a real KV id,
  `SELF_URL=https://kaffini-prices.ahmedgamalhq.workers.dev`, cron
  `17 4 * * 1,4`, AI binding. Rewrite that section: deployed or not,
  exact URL, curl proof, first-cron result. (A later docs commit
  d3d178e exists on main past b8e30d4 — verify it closes this before
  re-doing.)
- [x] README top still says "`main` still holds only the initial
  commit; nothing here is merged, deployed or launched" and "Current
  state (round 7…)" while citing 780/781 tests and demo 571,012 bytes
  (HANDOFF: demo 583,673). Sync README head/counts/demo size/branch.
- [x] README/HANDOFF round numbering: catalog "40 total" (round 8)
  vs round-7 text "36/40" in two places — one canonical count table.
- [ ] Add this checklist to README layout + HANDOFF next-steps link.
- [ ] `package.json` version 0.0.1, name `egypt-meal-budget-lab` —
  rename/version policy before any public surface. [A] name only.

## 1. Tests
- [x] HANDOFF claim: **780/781**, the 1 failure = missing
  `.github/workflows/price-refresh.yml` (pre-existing since 761-round).
  Re-run `npm test` (TMPDIR outside repo; VM /tmp ENOSPC false-fails)
  on b8e30d4 and record exact failing test name+file, not just count.
- [x] Close the 1 failure one of two ways: land the workflow (see §7)
  or make the test accept the Cloudflare-cron-only decision — never
  leave a permanently-red suite as "known".
- [x] `scripts/build-demo.mjs --check` drift gate + dom-snapshot
  CHECKS on b8e30d4 (text evidence, explicitly not screenshots).
- [ ] Browser suites exist but unrun: `test/browser.mjs`,
  `test/catalog-browser.mjs`, `test/premium-browser.mjs` — run where
  Chromium+Playwright exist; record pass/fail per suite.
- [ ] No CI at all (`.github/` absent from tree): add test workflow
  (separate from price-refresh) once workflow-write permission lands,
  or document why local-only. [B] integration 403 on workflows.
- [ ] Worker tests are fake-injected only (`test/worker-ai-refresh`):
  add recorded-fixture contract test for real Workers AI envelope +
  KV eventual-consistency read-after-write, still no network in CI.

## 2. UI wiring (built in src/, not reachable in web/)
HANDOFF itself admits several; verify each in `web/app.mjs`:
- [x] Calories: `src/nutrition.mjs` + `data/nutrition-sources.json`
  (27 entries: sourced USDA, 1 estimate oil, pending_fetch bread +
  white cheese) — **not in web UI** ("Calories/photo are NOT in the
  web UI"). Wire per-meal kcal + daily total + search-an-item, ranges
  only, partial totals labelled, pending_fetch shows "unknown".
- [x] Photo calories: `src/photo-calories.mjs` contract only; no
  upload UI, no server endpoint, no provider. Wire consent screen →
  EXIF strip → `POST /api/photo-calories/analyze` → review/correct →
  manual fallback (docs/PHOTO-CALORIES.md integration checklist).
- [x] AI layer: `POST /api/ai` in worker; verify web client actually
  calls it (price-api-client/ai-layer) with fallback envelope honoured
  and Arabic quality spot-checked live. [~] unproven until curl.
- [ ] Suggest/filter/swap: only week-plan «اقترحلي» button wired;
  `recipe-filters` (time/equipment/goal/Ramadan) + `cheaper-swap` UI
  beyond that button owed (HANDOFF round 8 remains).
- [ ] Price blocks: extracted-price one-liner wired in shopping;
  verify per-seller availability + cheaper/dearer comparison surface
  (Ahmed 2026-12-27: 500 recipes → 1000+ products, per-seller
  availability) — current catalog is 40 recipes / 241 price rows.
- [ ] Core flow presets: budget+duration (incl. week)+people+
  meals/day+tools+dislikes by category AND dish — verify duration
  presets + dish-level dislike are UI-reachable, not only
  `src/core-flow.mjs`.
- [ ] CSV download, share, print, tick-progress: wired; real-browser
  download/Excel + print preview proof owed (§8).
- [x] Planner persistence: session-only by design; opt-in persist +
  clear-data control + privacy wording. [A] wording/decision.
- [ ] City/store: Giza/Alex/Other intentionally unsupported, no Cairo
  substitution — keep honest state until real per-city prices exist;
  do not present Cairo prices as national.

## 3. Calories / nutrition data
- [ ] Resolve pending_fetch: baladi bread + Egyptian white cheese via
  OFF barcode/product record (never US white-bread substitution).
- [ ] Coverage: 27 nutrition entries vs 33 catalog ingredients vs
  178 taxonomy items — map every recipe ingredient to an entry or an
  explicit unknown; publish coverage count in HANDOFF.
- [ ] USDA re-fetch+diff automation (free api.data.gov key [A]) before
  treating bundled values as freshly fetched; OFF attribution/ODbL
  share-alike notice wherever OFF rows ship.
- [ ] Recipe kcal totals: dry-vs-cooked state per ingredient line,
  oil/sugar absorption honesty, per-person split = range, "not
  medical/dietary advice" copy AR/EN next to every total.
- [ ] Photo provider: zero-retention/no-training terms + named
  subprocessor before launch; deletion drill (kill mid-flight, prove
  sweep, nothing in backups/logs). [A] provider choice, free-only.

## 4. Catalog / prices
- [~] 40 recipes (39 mains/1 light), draft, not kitchen-validated;
  chicken 74°C/oven-temp gates in steps. Kitchen validation pass or
  keep "draft" labelling everywhere incl. share/print.
- [ ] Scale path to Ahmed's 500 recipes/1000+ products: ingredient
  taxonomy 178 exists; recipe authoring pipeline + allergen/equipment
  closed vocabularies must scale without hand-editing JSON.
- [~] 241 extracted rows, 13 sellers, seller+date+stale-demotion.
  Per-seller extractor modules for flyer/aggregator yield owed;
  blocked sellers need evidence per seller (Carrefour Akamai blank,
  Seoudi/InstaShop/Talabat 403, Noon timeout/CF, Amazon 503,
  Breadfast/Rabbit app-only) — retry cadence + indirect routes,
  never fake-live.
- [ ] Engine caps raise (node cap / 30-ingredient B&B proof) before
  catalog scale; form attribute + availability field (HANDOFF remains).
- [ ] Price freshness SLA: stale threshold, flyer validity windows,
  delivery/minimum-order per seller shown separately from item price.
- [ ] Fictional vs extracted mixing rule audited in UI/share/CSV/print:
  fictional only where no real extracted price, always labelled.

## 5. Deploy / automation
- [x] Worker: KV id + SELF_URL in wrangler at b8e30d4 implies deploy
  happened; proof owed: `GET /api/health`, `/api/prices`, `POST
  /api/ai` curl transcripts + Arabic output sample in HANDOFF.
- [ ] First Mon/Thu cron run: health JSON in KV checked, refreshed vs
  blocked sellers recorded; kill switches (`AI_ENABLED`,
  `PRICE_REFRESH_ENABLED`) drill-tested once.
- [B] GitHub workflow `.github/workflows/price-refresh.yml` absent;
  integration 403 verbatim in HANDOFF. Decide: Ahmed adds file via
  web UI, or Cloudflare cron is sole scheduler and docs/test updated.
  Both running is safe; neither running is the current risk. [A]
- [ ] Actions settings (allow + read/write) if workflow route. [A]
- [ ] Web app hosting: `web/` has no deploy config in tree (no Pages
  config); demo HTML is the only standalone. Decide host (Cloudflare
  Pages free) + custom domain. [A] domain/money-free only.
- [ ] Rollback notes: KV key delete = bundled fallback (in wrangler
  comments); add worker version rollback + demo regeneration step.
- [ ] Secrets audit: none in repo claimed; verify no key-shaped strings
  in tree, `PRICE_ALERT_WEBHOOK_URL` only as repo secret if used.

## 6. PWA / icons
- [ ] `web/manifest.webmanifest`: `"icons": []` — install prompt
  impossible. Ahmed-approved 192+512 (+maskable) icons, identity
  olive/cream, no invented logo without approval. [A] approval.
- [ ] No favicon/apple-touch-icon in `web/index.html`; add with icons.
- [~] SW v10 precache/offline fallback: lifecycle unproven (no browser
  on VM) — install, update, offline reload, cache-poisoning guards
  verified on real Chrome Android + desktop.
- [ ] Manifest name/description still "تجربة داخلية — أسعار خيالية":
  update at launch decision, keep fictional label until real prices
  are the default. [A]

## 7. Accessibility / i18n
- [x] Per HANDOFF: skip link, tablist roving tabindex RTL-aware,
  ≥48px targets, forced-colors/prefers-contrast, 320px/200% type,
  focus rings, aria-live guards, measured AA contrasts (static tests).
- [ ] Real screen-reader pass (TalkBack AR + NVDA EN): wizard steps,
  catalog search status, result tabs, tick progress, suggest reroll.
- [ ] 130%/200% font + 320/390/1440 screenshots AR/EN light/dark (§8)
  incl. longest Arabic labels; no truncation of price/seller/date.
- [ ] Keyboard-only full flow: budget→slots→pantry→calculate→share/
  CSV/print; focus visible + restored after details/dialog close.
- [ ] Reduced-motion + safe-area verified on device, not only CSS.
- [ ] EN completeness sweep: zero mixed screens, real LTR, dates/
  plurals/money grouping; AR: Egyptian wording, no filler, بنفسك/
  بإيدك repetition stays 0.

## 8. Screenshots / visual proof (owed since round 2)
- [ ] AR/EN × 320/390/1440 × light/dark: start, wizard steps, catalog,
  suggest, result hero, shopping, share/print preview, offline page,
  no-feasible + budget-gap states, calories UI once wired.
- [ ] Print preview PDF (receipt complete under remaining-only filter,
  fictional header once, dark theme never prints cream-on-white).
- [ ] Humanized pass verdict by Ahmed on real shots — not dom-snapshot.

## 9. Privacy / legal / trust
- [ ] No privacy policy file/page in tree. Write AR/EN: local-only
  planner data, theme/lang persistence, AI endpoint payload, photo
  consent/no-retention, price API logs, subprocessors (Cloudflare,
  vision provider), contact. [A] approve wording.
- [ ] Terms/disclaimer: fictional prices until real, recipe draft +
  allergy unknown-allergen policy, calorie ranges not medical advice,
  seller prices are snapshots with date, no ordering/affiliation.
- [ ] Data licences: USDA CC0 ok; OFF ODbL attribution+share-alike;
  seller price extraction — factual prices + source/date, no copied
  images/descriptions; robots/stop-on-block already in refresh core.
- [ ] `robots noindex,nofollow` currently in index.html — remove only
  at launch decision. [A]
- [ ] Analytics: none claimed; keep zero or disclose + consent. [A]

## 10. Ahmed-only queue (batch, don't drip)
1. [A] PWA icon approval (192/512/maskable) + favicon.
2. [A] Planner persistence + privacy wording.
3. [A] Workflow file add (or cron-only decision) + Actions settings.
4. [A] USDA api.data.gov key; photo vision provider (free, zero-retention).
5. [A] Web hosting/domain + launch/noindex removal.
6. [A] Screenshot verdict on humanized UI; merge cadence main↔working.

## Proof level of this audit
Text-only at b8e30d4; no code executed, no tests run, no live URL
fetched, no push. Items marked [x]/[~] rely on HANDOFF claims.
Next lane with execution approval: re-run tests + build-demo --check
+ curl worker endpoints, then tick §1/§5 with transcripts.
