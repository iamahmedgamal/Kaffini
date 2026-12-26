#!/usr/bin/env node
// Kaffini live-price extractor — framework CLI (docs/PRICE-PIPELINE.md).
//
// Safety posture, in order:
// 1. Default is a dry-run plan: no network, no writes.
// 2. Fetching needs BOTH --fetch and an explicit reviewed --targets file
//    ([{ sellerId, ingredient, pack, url, validFrom?, validTo? }]).
//    There is no crawling, no search, no sitemap walking, no login, no
//    captcha handling of any kind — a block stops that seller (cooldown in
//    the state file) and the run moves on.
// 3. Only https URLs on the seller's allowlisted public hosts are fetched,
//    one at a time, seconds apart, capped per seller per run, with an honest
//    User-Agent. Redirects are followed manually, same-allowlist only.
// 4. Fail-closed writes: --write persists only if at least one valid new or
//    updated row was extracted. An all-blocked / zero-valid run leaves the
//    existing price book byte-identical.
// Exit codes: 0 ok or dry-run · 2 usage/config error · 3 fetch ran but no
// valid rows (existing data preserved).

import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  getSeller, fetchEnabled, hostAllowed, sellerDue, blockedUntil,
  classifyHttpOutcome, planRequests, mergePrices, getAdapter, dueSellers,
} from '../src/price-sources.mjs';

export const USER_AGENT = 'KaffiniPriceBot/0.1 (public price check; contact via repository)';
const MAX_BODY_BYTES = 2_000_000;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

export function parseArgs(argv) {
  const args = {
    fetch: false, write: false, force: false, sellers: [],
    targets: null, in: 'data/extracted-prices.json',
    out: null, state: 'data/price-source-state.json', now: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--fetch') args.fetch = true;
    else if (a === '--write') args.write = true;
    else if (a === '--force') args.force = true;
    else if (a === '--seller') args.sellers.push(...String(argv[++i] ?? '').split(',').filter(Boolean));
    else if (a === '--targets') args.targets = argv[++i] ?? null;
    else if (a === '--in') args.in = argv[++i] ?? args.in;
    else if (a === '--out') args.out = argv[++i] ?? null;
    else if (a === '--state') args.state = argv[++i] ?? args.state;
    else if (a === '--now') args.now = argv[++i] ?? null;
    else throw new Error(`unknown argument: ${a}`);
  }
  args.out = args.out ?? args.in;
  return args;
}

function countsBySeller(prices) {
  const counts = {};
  for (const r of prices) counts[r.seller] = (counts[r.seller] ?? 0) + 1;
  return counts;
}

async function fetchPublicPage(url, seller, fetchImpl) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!hostAllowed(seller, current)) {
      return { outcome: { action: 'skip-target', reason: 'host-not-allowlisted' }, bodyText: '' };
    }
    const res = await fetchImpl(current, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const headers = {};
    res.headers?.forEach?.((v, k) => { headers[k.toLowerCase()] = v; });
    if (res.status >= 300 && res.status < 400 && headers.location) {
      current = new URL(headers.location, current).toString();
      continue; // allowlist re-checked at the top of the loop
    }
    const bodyText = (await res.text()).slice(0, MAX_BODY_BYTES);
    return { outcome: classifyHttpOutcome(res.status, { headers, bodyText }), bodyText, finalUrl: current };
  }
  return { outcome: { action: 'skip-target', reason: 'too-many-redirects' }, bodyText: '' };
}

// Injectable core (fetchImpl/sleep) so tests prove stop-on-block, spacing and
// fail-closed behaviour without touching the network.
export async function runExtraction({
  targets = [], existingDoc = { prices: [] }, state = { sellers: {} },
  nowIso = new Date().toISOString(), fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((r) => { setTimeout(r, ms); }),
  onlySellers = [], force = false,
} = {}) {
  const today = nowIso.slice(0, 10);
  const nextState = { sellers: { ...(state.sellers ?? {}) } };
  const report = { now: nowIso, sellers: {}, fetched: 0, extractedRows: 0 };
  const incoming = [];

  const bySeller = new Map();
  for (const t of targets) {
    const seller = getSeller(t.sellerId ?? t.seller);
    if (!seller) {
      report.sellers[String(t.sellerId ?? t.seller)] = { outcome: 'unknown-seller', fetched: 0 };
      continue;
    }
    if (onlySellers.length && !onlySellers.includes(seller.id)) continue;
    if (!bySeller.has(seller.id)) bySeller.set(seller.id, { seller, targets: [] });
    bySeller.get(seller.id).targets.push(t);
  }

  for (const { seller, targets: sellerTargets } of bySeller.values()) {
    const prev = nextState.sellers[seller.id] ?? {};
    const due = sellerDue(seller, prev, nowIso);
    if (!force && !due.due) {
      report.sellers[seller.id] = { outcome: `skipped:${due.reason}`, nextDueAt: due.nextDueAt, fetched: 0 };
      continue;
    }
    if (!fetchEnabled(seller)) {
      report.sellers[seller.id] = { outcome: `skipped:fetch-disabled:${seller.status}`, fetched: 0 };
      continue;
    }
    const { planned, deferred } = planRequests(seller, sellerTargets);
    const sellerReport = { outcome: 'ok', fetched: 0, rows: 0, deferred: deferred.length, stops: [] };
    let blocked = null;

    for (let i = 0; i < planned.length; i += 1) {
      const { target } = planned[i];
      if (!hostAllowed(seller, target.url)) {
        sellerReport.stops.push({ url: target.url, reason: 'host-not-allowlisted' });
        continue;
      }
      if (i > 0) await sleep(seller.rateLimit.minIntervalMs);
      let result;
      try {
        result = await fetchPublicPage(target.url, seller, fetchImpl);
      } catch (err) {
        result = { outcome: { action: 'stop-seller', reason: `fetch-error:${err.name ?? 'error'}` }, bodyText: '' };
      }
      sellerReport.fetched += 1;
      report.fetched += 1;
      if (result.outcome.action === 'stop-seller') {
        blocked = result.outcome;
        sellerReport.stops.push({ url: target.url, reason: result.outcome.reason });
        break; // stop-on-block: no retry, no next target for this seller
      }
      if (result.outcome.action !== 'ok') {
        sellerReport.stops.push({ url: target.url, reason: result.outcome.reason });
        continue;
      }
      const adapter = getAdapter(seller);
      const rows = adapter ? adapter.parse(result.bodyText, {
        sellerId: seller.id,
        sellerName: target.sellerName,
        ingredient: target.ingredient,
        pack: target.pack,
        sourceUrl: result.finalUrl ?? target.url,
        observedAt: today,
        extractedAt: today,
        validFrom: target.validFrom ?? null,
        validTo: target.validTo ?? null,
        nowIso,
      }) : [];
      sellerReport.rows += rows.length;
      incoming.push(...rows);
    }

    report.extractedRows += sellerReport.rows;
    const consecutiveBlocks = blocked ? (prev.consecutiveBlocks ?? 0) + 1 : 0;
    nextState.sellers[seller.id] = {
      lastRunAt: nowIso,
      lastSuccessAt: sellerReport.rows > 0 ? nowIso : (prev.lastSuccessAt ?? null),
      lastBlockedAt: blocked ? nowIso : (prev.lastBlockedAt ?? null),
      blockedUntil: blocked
        ? blockedUntil(seller, nowIso, consecutiveBlocks, blocked.retryAfterMs)
        : null,
      lastOutcome: blocked ? `blocked:${blocked.reason}` : sellerReport.outcome,
      consecutiveBlocks,
    };
    if (blocked) sellerReport.outcome = `blocked:${blocked.reason}`;
    sellerReport.blockedUntil = nextState.sellers[seller.id].blockedUntil;
    report.sellers[seller.id] = sellerReport;
  }

  const { prices, report: mergeReport } = mergePrices(existingDoc.prices ?? [], incoming, { nowIso });
  report.merge = mergeReport;
  const changed = mergeReport.added + mergeReport.updated > 0;
  // Fail-closed: with no valid new/updated row the caller must not write;
  // the previous price book (and its source/date labels) stands as-is.
  const doc = changed
    ? {
      ...existingDoc,
      generatedAt: today,
      method: existingDoc.method
        ?? 'Public seller/comparison/flyer pages only; no login/captcha bypass; always show seller + observedAt.',
      counts: countsBySeller(prices),
      prices,
    }
    : existingDoc;
  return { doc, state: nextState, report, changed, exitCode: changed ? 0 : 3 };
}

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJsonAtomic(path, value) {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 1)}\n`);
  renameSync(tmp, path);
}

export async function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  const nowIso = args.now ?? new Date().toISOString();
  const existingDoc = readJson(args.in, { prices: [] });
  const state = readJson(args.state, { sellers: {} });

  if (!args.fetch) {
    const plan = dueSellers(state, nowIso)
      .filter(({ seller }) => !args.sellers.length || args.sellers.includes(seller.id))
      .map(({ seller, due, reason, nextDueAt }) => ({
        seller: seller.id, status: seller.status, due, reason, nextDueAt,
        cadenceHours: seller.cadenceHours, ttlDays: seller.ttlDays,
        rateLimit: seller.rateLimit,
      }));
    console.log(JSON.stringify({ mode: 'dry-run', now: nowIso, plan }, null, 1));
    return 0;
  }
  if (!args.targets) {
    console.error('--fetch requires --targets <reviewed-targets.json>; refusing to crawl or guess URLs');
    return 2;
  }
  const targets = readJson(args.targets, null);
  if (!Array.isArray(targets)) {
    console.error('targets file must be a JSON array');
    return 2;
  }
  const { doc, state: nextState, report, changed, exitCode } = await runExtraction({
    targets, existingDoc, state, nowIso, onlySellers: args.sellers, force: args.force,
  });
  console.log(JSON.stringify({ mode: args.write ? 'fetch+write' : 'fetch', ...report }, null, 1));
  if (args.write && changed) {
    writeJsonAtomic(args.out, doc);
    writeJsonAtomic(args.state, nextState);
  } else if (args.write) {
    // Still record block/cooldown state so a blocked seller is not retried
    // on the next tick; the price book itself is untouched.
    writeJsonAtomic(args.state, nextState);
    console.error('no valid new/updated rows; price book preserved unchanged');
  }
  return exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
