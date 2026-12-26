# Kaffini — handoff / status (muse/working)

Last updated: 2026-12-26 night (Africa/Cairo), by Muse on Ahmed's instruction
to keep this branch always up to date on GitHub with a clear status note.

## Where this branch stands
- Base: `dot/kaffini-premium-20261226` at `e1e7ae8` (premium budget ledger,
  receipt, bilingual theme workspace). `main` still holds only the initial
  README (`c4c5fd5`); nothing here touches `main`.
- Identity kept as approved: كفّيني / Kaffini, olive `#324B32`, warm cream
  `#F9F2E3`, tomato `#B94135` sparse accent, ink `#20251D`. No logo image or
  external font exists yet; none was invented.
- Every price, store, inventory, pantry date and recipe fixture is fictional
  and labelled as such in the UI and in any shared text. No real retailer
  data, accounts, ordering, deployment or paid service. Zero cost.

## Done on this branch
1. Shareable shopping receipt: copy-list, native share (only when the
   browser offers it) and print-receipt actions in the shopping view, plus a
   live ticked-items count. Ticking never changes the total.
2. `src/share-list.mjs`: pure text builder for the shared/copied list. The
   fictional-price disclaimer always travels with the text, with per-store
   subtotal/delivery and the exact total.
3. Slot day headings show a localized weekday/date (e.g. «السبت، 26 ديسمبر»)
   instead of a raw ISO date, and refresh on language switch.
4. Heading focus no longer draws a full-width outline box; the pending
   intro sits beside the form on wide screens instead of below the CTA.
5. `scripts/build-demo.mjs` + `npm run build:demo` regenerate the standalone
   offline `meal-budget-demo.html` from `web/` + `src/` (no bundler, no
   network), so the single file cannot drift from source.

## Proven
- `npm test`: 44/44 pass (40 pre-existing + 4 new share-list tests:
  Arabic disclaimer/totals, picked marks, full-English list, pantry-only
  covered message with no zero-price list).
- Standalone bundle syntax-checked (`node --check`) and driven end-to-end
  in jsdom: default plan calculates 158.00 EGP fictional minimum, 4/4
  meals, shopping actions render, ticking moves the count 0→1 of 5,
  total unchanged, no page errors. (jsdom needed a `structuredClone`
  polyfill in the harness only; real browsers provide it.)
- Not proven: fresh screenshots of the new shopping actions. This VM's
  Chromium is policy-blocked for headless screenshots and Playwright is not
  installed; the premium evidence screenshots in Ahmed's uploaded zip are
  from the base commit, before this slice. Run `test/premium-browser.mjs`
  where Chromium+Playwright exist before calling the visuals verified.

## Remains / next steps (in order)
1. Screenshot pass (AR/EN, 320/390/1440, light/dark, 130% type) of the new
   shopping actions + pending two-column layout; fix anything it shows.
2. Persist planner choices locally (opt-in, clear-data control) — today only
   the theme persists; choices are session memory by design. Needs Ahmed's
   call on privacy wording before shipping.
3. Real data lane stays gated: authorized Egyptian store catalogs with
   verifiable SKU/pack/price/timestamp evidence (README roadmap). Never
   substitute fictional fixtures into real results.
4. Android/mobile lane and any launch are Ahmed's decisions, not started.

## Decisions only Ahmed can make
- Merge `muse/working` (or the premium branch) into `main`, and when.
- Whether planner choices may persist on-device, and the privacy wording.
- Any real store/data source, domain, or launch step.
