// Kaffini price cache / refresh client (lane H).
//
// Pure logic only: no network, no storage, no timers of its own. The host
// injects `fetchManifest`, `fetchSeller`, a clock and (optionally) a store,
// so every behaviour here is testable offline and portable to web/native.
//
// Design rules (docs/PRICE-CACHE.md):
//  1. Manifest-only-on-open (the Rafeeq pattern): the manifest is checked
//     when the app opens or the user explicitly asks — never polled.
//  2. Per-seller TTL: app/mart prices move fast, flyers are dated offers.
//     Past TTL a price is DEMOTED: it may still be shown as last-known
//     with its date, but it no longer competes as a current best price.
//  3. Stale-while-revalidate: within the grace window the cached rows are
//     served immediately and refreshed in the background; the caller is
//     told which sellers are revalidating instead of being blocked.
//  4. Offline fallback is last-known WITH its observed date. A failed or
//     empty refresh never wipes the cache.
//  5. No fake live claim: an extracted price is an observation on a date,
//     never "live / مباشر / الآن". Labels always carry seller + date.

export const HOUR_MS = 3600000;
export const DAY_MS = 86400000;

// A cached observation is never a live shelf price, however fresh.
export const LIVE_CLAIM_ALLOWED = false;

// Per-seller TTL in days, keyed by the seller names used in
// data/extracted-prices.json. Fast app/mart sellers churn prices daily;
// supermarket web catalogues move slower; flyer sellers are bounded by
// each row's validTo anyway, so their TTL is the longest.
export const SELLER_TTL_DAYS = Object.freeze({
  'Talabat Egypt': 2,
  'Breadfast': 2,
  'Rabbit': 2,
  'Noon Egypt': 3,
  'Noon Minutes': 2,
  'InstaShop Egypt': 2,
  'Carrefour Egypt': 5,
  'Spinneys Egypt': 5,
  'Metro Market Egypt': 5,
  'Seoudi Market': 5,
  'Amazon.eg': 5,
  'Kheir Zaman': 7,
  'BIM Egypt': 7,
  'Kazyon': 7,
});
export const DEFAULT_TTL_DAYS = 5;

// After TTL, rows stay displayable (demoted, dated) for this multiple of
// the TTL while revalidation runs; beyond it they are expired last-known.
export const STALE_GRACE_MULTIPLE = 3;

// Repeated opens inside this window reuse the last manifest check.
export const MANIFEST_MIN_INTERVAL_MS = 15 * 60 * 1000;

// Failure backoff per seller: 1h, 2h, 4h … capped at a day, so a blocked
// seller is not hammered on every open.
export const BACKOFF_BASE_MS = HOUR_MS;
export const BACKOFF_MAX_MS = DAY_MS;

export function ttlMsForSeller(seller) {
  const days = SELLER_TTL_DAYS[seller] ?? DEFAULT_TTL_DAYS;
  return days * DAY_MS;
}

function parseMs(value) {
  if (Number.isFinite(value)) return value;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : NaN;
}

function isoDate(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
}

// Freshness of one observed row (or a seller entry carrying observedAt /
// fetchedAt) at `nowMs`:
//   fresh   age <= TTL                      -> competes as current
//   stale   TTL < age <= TTL * grace        -> demoted, serve + revalidate
//   expired age > TTL * grace, or validTo   -> demoted last-known only
//   unknown unparseable or future-dated     -> never trusted as fresh
export function freshnessOf(row, nowMs) {
  const observed = parseMs(row?.observedAt ?? row?.fetchedAt);
  if (!row || !Number.isFinite(nowMs) || !Number.isFinite(observed)) return 'unknown';
  if (observed > nowMs) return 'unknown'; // future-dated: clock or data error
  if (row.validTo && parseMs(row.validTo) < nowMs) return 'expired';
  const ttl = ttlMsForSeller(row.seller);
  const age = nowMs - observed;
  if (age <= ttl) return 'fresh';
  if (age <= ttl * STALE_GRACE_MULTIPLE) return 'stale';
  return 'expired';
}

export function isDemoted(row, nowMs) {
  return freshnessOf(row, nowMs) !== 'fresh';
}

// Only fresh rows may compete for "best price". Stale/expired rows are
// returned separately as dated last-known, never silently mixed in.
export function pickDisplayPrice(rows, ingredient, nowMs) {
  const mine = (rows ?? []).filter(
    (r) => r && r.ingredient === ingredient && Number.isFinite(r.priceEgp) && r.priceEgp > 0,
  );
  const fresh = mine.filter((r) => freshnessOf(r, nowMs) === 'fresh');
  if (fresh.length) {
    const row = fresh.reduce((a, b) => (b.priceEgp < a.priceEgp ? b : a));
    return { row, demoted: false, basis: 'fresh-observation' };
  }
  const known = mine.filter((r) => freshnessOf(r, nowMs) !== 'unknown');
  if (known.length) {
    // Most recent observation wins for last-known; price does not, because
    // comparing demoted prices as if current would be a fake claim.
    const row = known.reduce((a, b) =>
      (parseMs(b.observedAt) > parseMs(a.observedAt) ? b : a));
    return { row, demoted: true, basis: 'last-known' };
  }
  return { row: null, demoted: true, basis: 'none' }; // caller: fictional price
}

// Label always carries seller + observed date; demoted rows say so.
// Deliberately contains no live/now wording in either language.
export function refreshLabel(row, nowMs, lang = 'ar') {
  if (!row) return lang === 'ar' ? 'سعر افتراضي' : 'Fictional price';
  const date = String(row.observedAt ?? '').slice(0, 10);
  const demoted = isDemoted(row, nowMs);
  if (lang === 'ar') {
    return demoted
      ? `${row.seller} · آخر سعر معروف ${date} — اتأكد من المتجر`
      : `${row.seller} · سعر ملحوظ ${date}`;
  }
  return demoted
    ? `${row.seller} · last known ${date} — check the store`
    : `${row.seller} · observed ${date}`;
}

// ---- manifest ------------------------------------------------------------
// Manifest shape (published beside the price packs, tiny on purpose):
//   { version, generatedAt,
//     sellers: { "<seller>": { version, updatedAt, rowCount } } }
// `version` is an opaque string/number compared for equality only.

export function diffManifest(cached, fetched) {
  const before = cached?.sellers ?? {};
  const after = fetched?.sellers ?? {};
  const changed = [];
  const unchanged = [];
  const removed = [];
  for (const seller of Object.keys(after)) {
    if (!before[seller] || before[seller].version !== after[seller].version) {
      changed.push(seller);
    } else {
      unchanged.push(seller);
    }
  }
  for (const seller of Object.keys(before)) {
    if (!after[seller]) removed.push(seller);
  }
  return {
    changed: changed.sort(),
    unchanged: unchanged.sort(),
    removed: removed.sort(),
    versionChanged: (cached?.version ?? null) !== (fetched?.version ?? null),
  };
}

// Which sellers need a fetch, given cache + (optional fresh) manifest.
// A seller is fetched when: manifest says its version changed, it has no
// cache entry, or its entry is past TTL — unless it is in failure backoff
// (a version change overrides backoff: new data is worth one try).
export function planRefresh({ cache = {}, manifest = null, nowMs, online = true } = {}) {
  const sellers = new Set([
    ...Object.keys(cache),
    ...Object.keys(manifest?.sellers ?? {}),
  ]);
  const fetchSellers = [];
  const serveStale = [];
  const fresh = [];
  const backedOff = [];
  for (const seller of [...sellers].sort()) {
    const entry = cache[seller];
    const state = entry?.fetchedAt
      ? freshnessOf({ seller, observedAt: entry.fetchedAt }, nowMs)
      : 'unknown';
    if (state === 'fresh') fresh.push(seller);
    else if (entry?.rows?.length) serveStale.push(seller);
    const versionChanged = Boolean(manifest?.sellers?.[seller])
      && (entry?.version ?? null) !== manifest.sellers[seller].version;
    const needsFetch = !entry?.rows?.length || state !== 'fresh' || versionChanged;
    if (!needsFetch) continue;
    if (entry?.nextRetryAt && entry.nextRetryAt > nowMs && !versionChanged) {
      backedOff.push(seller);
      continue;
    }
    fetchSellers.push(seller);
  }
  return {
    online,
    fetchSellers: online ? fetchSellers : [],
    deferredOffline: online ? [] : fetchSellers,
    serveStale,
    fresh,
    backedOff,
  };
}

// ---- row validation ------------------------------------------------------
// A fetched pack must not poison or wipe the cache: rows need seller,
// ingredient, positive price, source and a sane observed date; rows for a
// different seller than requested are rejected.
export function validateRows(rows, seller, nowMs) {
  const accepted = [];
  const rejected = [];
  for (const row of rows ?? []) {
    const ok = row
      && row.seller === seller
      && typeof row.ingredient === 'string' && row.ingredient.length > 0
      && Number.isFinite(row.priceEgp) && row.priceEgp > 0
      && typeof row.sourceUrl === 'string' && row.sourceUrl.length > 0
      && Number.isFinite(parseMs(row.observedAt))
      && parseMs(row.observedAt) <= nowMs;
    (ok ? accepted : rejected).push(row);
  }
  return { accepted, rejected };
}

export function backoffMs(failureCount) {
  const n = Math.max(1, failureCount | 0);
  return Math.min(BACKOFF_BASE_MS * 2 ** (n - 1), BACKOFF_MAX_MS);
}

// ---- refresher -----------------------------------------------------------
// createPriceRefresher({ fetchManifest, fetchSeller, clock, store, online })
//   fetchManifest()        -> manifest object (throws when unreachable)
//   fetchSeller(seller)    -> { version, rows } or rows array
//   clock()                -> now in ms (defaults to Date.now)
//   store                  -> optional { load(), save(state) } persistence
//   online()               -> boolean (defaults to true)
//
// State: { manifest, manifestCheckedAt, cache: { seller: entry } }
// entry: { version, fetchedAt, rows, failureCount, nextRetryAt }
export function createPriceRefresher(deps = {}) {
  const clock = deps.clock ?? (() => Date.now());
  const online = deps.online ?? (() => true);
  let state = deps.store?.load() ?? { manifest: null, manifestCheckedAt: null, cache: {} };
  if (!state.cache) state = { manifest: null, manifestCheckedAt: null, cache: {} };
  let inFlight = null;

  const persist = () => deps.store?.save(structuredClone(state));
  const allRows = () => Object.values(state.cache).flatMap((e) => e.rows ?? []);

  // Synchronous serve: what the UI shows immediately on open, before (and
  // regardless of) any network. Demotion is computed at serve time.
  function serve() {
    const nowMs = clock();
    const rows = allRows();
    const bySeller = {};
    for (const [seller, entry] of Object.entries(state.cache)) {
      bySeller[seller] = {
        freshness: entry.fetchedAt
          ? freshnessOf({ seller, observedAt: entry.fetchedAt }, nowMs)
          : 'unknown',
        fetchedAt: entry.fetchedAt ?? null,
        fetchedDate: isoDate(entry.fetchedAt),
        rowCount: entry.rows?.length ?? 0,
      };
    }
    return {
      rows,
      bySeller,
      servedAt: nowMs,
      offline: !online(),
      basis: rows.length ? (online() ? 'cache' : 'cache-offline') : 'empty',
      liveClaimAllowed: LIVE_CLAIM_ALLOWED,
    };
  }

  async function doRefresh(trigger) {
    const nowMs = clock();
    const result = {
      trigger,
      checkedManifest: false,
      manifestError: null,
      updated: [],
      failed: [],
      skippedBackoff: [],
      revalidating: [],
      removed: [],
      offline: !online(),
      served: serve(),
    };
    if (!online()) return result; // offline: last-known stands, dated

    // Manifest-only-on-open: only 'open' / 'manual' may hit the network,
    // and repeated opens inside the min interval reuse the last check.
    const throttled = trigger === 'open'
      && state.manifestCheckedAt !== null
      && nowMs - state.manifestCheckedAt < MANIFEST_MIN_INTERVAL_MS;
    let manifest = state.manifest;
    if (!throttled) {
      try {
        manifest = await deps.fetchManifest();
        result.checkedManifest = true;
        result.removed = diffManifest(state.manifest, manifest).removed;
        state.manifest = manifest;
        state.manifestCheckedAt = nowMs;
      } catch (err) {
        // Manifest unreachable: serve cache, fetch nothing. Guessing which
        // sellers changed would mean fetching all of them every open.
        result.manifestError = String(err?.message ?? err);
        persist();
        result.served = serve();
        return result;
      }
    }

    const plan = planRefresh({ cache: state.cache, manifest, nowMs, online: true });
    result.skippedBackoff = plan.backedOff;
    result.revalidating = plan.fetchSellers;

    for (const seller of plan.fetchSellers) {
      try {
        const pack = await deps.fetchSeller(seller);
        const rows = Array.isArray(pack) ? pack : pack?.rows;
        const { accepted } = validateRows(rows, seller, clock());
        if (!accepted.length) throw new Error('empty-or-invalid-pack');
        state.cache[seller] = {
          version: (Array.isArray(pack) ? null : pack?.version)
            ?? manifest?.sellers?.[seller]?.version ?? null,
          fetchedAt: clock(),
          rows: accepted,
          failureCount: 0,
          nextRetryAt: null,
        };
        result.updated.push(seller);
      } catch (err) {
        // Keep last-known untouched; only backoff bookkeeping changes.
        const prev = state.cache[seller];
        const failureCount = (prev?.failureCount ?? 0) + 1;
        if (prev?.rows?.length) {
          prev.failureCount = failureCount;
          prev.nextRetryAt = clock() + backoffMs(failureCount);
        } else {
          state.cache[seller] = {
            version: prev?.version ?? null,
            fetchedAt: prev?.fetchedAt ?? null,
            rows: prev?.rows ?? [],
            failureCount,
            nextRetryAt: clock() + backoffMs(failureCount),
          };
        }
        result.failed.push({ seller, error: String(err?.message ?? err) });
      }
    }
    persist();
    result.served = serve();
    return result;
  }

  // trigger: 'open' | 'manual'. Anything else (timer, interval, background
  // poll) is refused by design and returns the cache untouched.
  function refresh(trigger = 'open') {
    if (trigger !== 'open' && trigger !== 'manual') {
      return Promise.resolve({
        trigger, refused: 'manifest-only-on-open', checkedManifest: false,
        updated: [], failed: [], served: serve(),
      });
    }
    if (inFlight) return inFlight; // coalesce concurrent opens
    inFlight = doRefresh(trigger).finally(() => { inFlight = null; });
    return inFlight;
  }

  return {
    serve,
    refresh,
    getState: () => structuredClone(state),
  };
}
