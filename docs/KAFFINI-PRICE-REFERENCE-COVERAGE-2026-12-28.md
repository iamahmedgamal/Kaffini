# Price reference coverage / freshness

Base `2ab468078ea9269a1f454fac480af298a32312a9`. The shopping reference ledger previously counted any retained old observation exactly like a recent observation and used the original meal-plan calculation date when rendering it. This could make outdated reference coverage look better than it was.

- Categorize each checkout line **once** as having a recent observation (30-day window and valid flyer dates), old references only, or no available dated reference; unknown/future records remain excluded. These are related-product observations, never checkout quotations or exact matches. Product/stock/area remain unverified.
- Show the reference assessment calendar date at each result rendering, and an old-only disclosure before expanding stale rows. The first four ordered observations are displayed, with the actual count if more exist.
- When a refresh fails after successful API retrieval, keep the previous rows and their date and explicitly call them the last received copy. The default bundled snapshot fallback remains labelled. No new network request, data source or price inserted.
- Fictional plan costs, selected meals, checkout engine, source observations, offline behavior and Android are unchanged. Standalone regenerated, SW cache v26.

Validation: 946/946 Node tests pass. Includes new per-line bucket cases: recent+missing, all old+missing, future excluded, empty; existing price/quantity non-equivalence and dated-source tests unchanged. Generated demo passes drift checks. Browser test `test/price-reference-coverage-browser.mjs` is prepared for 390px RTL/320px EN and clock-advance; cannot run in this cloud environment because Chromium's configured executable is missing (`/usr/lib/chromium/chromium` not found). No claim of fresh visual proof or live prices. No deployment or main update.
