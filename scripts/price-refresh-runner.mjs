#!/usr/bin/env node
// Kaffini price-refresh runner — Node shell (GitHub workflow / local CLI).
//
// All refresh logic lives in src/price-refresh-core.mjs, extracted so the
// Cloudflare Worker cron (worker/index.mjs, Mon+Thu, four slices/day) runs the
// exact same code as this runner: structured EGP prices only, robots
// respected, stop-on-block per seller/host, never an invented price,
// unrefreshed rows keep their date and stale-demote. This file keeps
// only what needs Node: filesystem I/O, drop-in extractor-module
// loading (scripts/extractors/*.mjs), and the CLI. Everything from the
// core is re-exported below so existing imports/tests are unchanged.
//
// Exit code: 0 when at least one seller completed (partial failure is
// reported as degraded in the health summary, not as a crash); 1 when
// every seller failed/was blocked or the data file is invalid.
//
// Usage:
//   node scripts/price-refresh-runner.mjs [--dry-run] [--only "Seller A,Seller B"]
//     [--data path] [--health-out path] [--health-data path]
//     [--summary-md path] [--extractors-dir path] [--no-builtin]
//     [--max-pages-per-seller N] [--max-subrequests N] [--delay-ms N] [--timeout-ms N]
//     [--seller-timeout-ms N] [--retries N] [--today YYYY-MM-DD]

import { readFile, writeFile, rename, readdir, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createFetchPolicy, runPriceRefresh, healthSignature, healthMarkdown,
  computeExitCode,
} from '../src/price-refresh-core.mjs';

export * from '../src/price-refresh-core.mjs';

// ------------------------------------------------------------------ extractors
export async function loadExtractorModules(dir) {
  if (!dir || !existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => f.endsWith('.mjs')).sort();
  const modules = [];
  for (const file of files) {
    try {
      const mod = await import(pathToFileURL(path.join(dir, file)).href);
      const def = mod.default ?? mod;
      const seller = def.seller ?? mod.seller;
      const extract = def.extract ?? mod.extract;
      if (typeof seller !== 'string' || typeof extract !== 'function') {
        modules.push({ seller: file, loadError: 'must export { seller, extract }' });
      } else {
        modules.push({ seller, extract });
      }
    } catch (err) {
      modules.push({ seller: file, loadError: String(err?.message ?? err) });
    }
  }
  return modules;
}


// ----------------------------------------------------------------------- CLI
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--no-builtin') args.builtin = false;
    else if (a.startsWith('--')) {
      const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      args[key] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

async function writeAtomic(file, content) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, content);
  await rename(tmp, file);
}

export async function main(argv = process.argv.slice(2)) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const args = parseArgs(argv);
  const dataPath = path.resolve(args.data ?? path.join(repoRoot, 'data/extracted-prices.json'));
  const healthOut = path.resolve(args.healthOut ?? path.join(repoRoot, 'price-refresh-health.json'));
  const healthDataPath = path.resolve(
    args.healthData ?? path.join(repoRoot, 'data/price-refresh-health.json'));
  const extractorsDir = path.resolve(
    args.extractorsDir ?? path.join(repoRoot, 'scripts/extractors'));
  const today = args.today ?? new Date().toISOString().slice(0, 10);

  const doc = JSON.parse(await readFile(dataPath, 'utf8'));
  const extractorModules = await loadExtractorModules(extractorsDir);
  const policy = createFetchPolicy({
    delayMs: Number(args.delayMs ?? 1500),
    timeoutMs: Number(args.timeoutMs ?? 15000),
    retries: Number(args.retries ?? 2),
    // Node has no platform subrequest cap; opt in with
    // --max-subrequests to rehearse a Worker slice locally.
    maxSubrequests: args.maxSubrequests ? Number(args.maxSubrequests) : Infinity,
  });
  const { doc: nextDoc, changed, health } = await runPriceRefresh({
    doc,
    today,
    dryRun: Boolean(args.dryRun),
    only: args.only ? args.only.split(',').map((s) => s.trim()).filter(Boolean) : null,
    builtin: args.builtin !== false,
    extractorModules,
    maxPagesPerSeller: Number(args.maxPagesPerSeller ?? 20),
    sellerTimeoutMs: Number(args.sellerTimeoutMs ?? 10 * 60 * 1000),
    log: (line) => console.error(`[price-refresh] ${line}`),
    policy,
  });

  if (changed && !args.dryRun) {
    await writeAtomic(dataPath, `${JSON.stringify(nextDoc, null, 1)}\n`);
  }
  await writeAtomic(healthOut, `${JSON.stringify(health, null, 2)}\n`);
  if (args.summaryMd) {
    await writeAtomic(path.resolve(args.summaryMd), healthMarkdown(health));
  }
  // Stable health snapshot in data/: rewritten only on a status change.
  if (!args.dryRun) {
    let previous = null;
    try { previous = JSON.parse(await readFile(healthDataPath, 'utf8')); } catch { /* first run */ }
    const signature = healthSignature(health);
    if (previous?.signature !== signature) {
      await writeAtomic(healthDataPath, `${JSON.stringify({
        signature,
        lastChangedAt: today,
        degraded: health.degraded,
        sellers: health.sellers.map((s) => ({
          seller: s.seller, status: s.status, rowsRefreshed: s.rowsRefreshed,
        })),
      }, null, 2)}\n`);
    }
  }
  console.log(JSON.stringify({
    today, dryRun: Boolean(args.dryRun), dataChanged: changed,
    degraded: health.degraded, totals: health.totals,
  }));
  return computeExitCode(health);
}

const isMain = process.argv[1]
  && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main()
    .then((code) => { process.exitCode = code; })
    .catch((err) => {
      console.error(`[price-refresh] fatal: ${err?.stack ?? err}`);
      process.exitCode = 1;
    });
}
