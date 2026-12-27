#!/usr/bin/env node
// Kaffini price-coverage audit CLI — reads the recorded dataset and
// taxonomy, prints the coverage report. No network, no writes, no
// invented prices: this is the checklist a reviewed extraction or a
// cron-health review works from (src/price-coverage.mjs).
//
// Usage:
//   node scripts/price-coverage.mjs [--today YYYY-MM-DD] [--json]
//     [--max-subrequests-per-slice N] [--data path] [--taxonomy path]

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildPriceCoverage, coverageMarkdown } from '../src/price-coverage.mjs';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a.startsWith('--')) {
      args[a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

export async function main(argv = process.argv.slice(2)) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const args = parseArgs(argv);
  const today = args.today ?? new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error(`invalid --today: ${today}`);
  const data = JSON.parse(await readFile(
    path.resolve(args.data ?? path.join(repoRoot, 'data/extracted-prices.json')), 'utf8'));
  const taxonomy = JSON.parse(await readFile(
    path.resolve(args.taxonomy ?? path.join(repoRoot, 'data/ingredient-taxonomy.json')), 'utf8'));
  const coverage = buildPriceCoverage({
    prices: data.prices ?? [],
    taxonomy,
    today,
    maxSubrequestsPerSlice: Number(args.maxSubrequestsPerSlice ?? 40),
  });
  console.log(args.json ? JSON.stringify(coverage, null, 2) : coverageMarkdown(coverage));
  return coverage;
}

const isMain = process.argv[1]
  && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main().catch((err) => {
    console.error(`[price-coverage] fatal: ${err?.stack ?? err}`);
    process.exitCode = 1;
  });
}
