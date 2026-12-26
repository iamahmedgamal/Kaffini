// Cloudflare entry point (worker/wrangler.toml `main`).
//
// This is the only file that imports the bundled dataset, so that
// worker/index.mjs stays importable by Node tests with injected data.
// Wrangler/esbuild inlines the JSON into the Worker bundle at deploy
// time: the deployed Worker therefore carries the exact
// data/extracted-prices.json from this repo as its deterministic
// fallback when no KV/R2 binding is configured (or the bound object is
// missing/invalid). Refreshing the fallback = regenerate the JSON with
// the extraction coordinator, commit, redeploy. See
// docs/PRICE-API-DEPLOY.md.

import bundledData from '../data/extracted-prices.json';
import {createPriceWorker} from './index.mjs';

export default createPriceWorker({bundledData});
