// Lane A: web UI wired to Kaffini's live API (health/prices/ai).
// No network here: the live-row setter is extracted from web/app.mjs
// and exercised for real; wiring is pinned as source text.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const app = read('web/app.mjs');
const html = read('web/index.html');
const sw = read('web/sw.js');
const demo = read('meal-budget-demo.html');

const start = app.indexOf('// price-ui:start');
const end = app.indexOf('// price-ui:end');
assert.ok(start >= 0 && end > start, 'price-ui block markers exist');
const api = new Function(app.slice(start, end) +
  ';return {extractedRows:()=>extractedRows,setLiveExtractedRows,' +
  'extractedLineReferences}')();

const liveRow = {
  ingredient: 'rice', seller: 'Live Seller', priceEgp: 40, pack: '1 kg',
  observedAt: '2026-12-26', validTo: null, productName: 'Rice 1kg',
  sourceUrl: 'https://seller.example/rice',
};

test('live rows replace the snapshot whole, with source kept', () => {
  const before = api.extractedRows().length;
  assert.ok(before > 1, 'snapshot present before live answer');
  assert.equal(api.setLiveExtractedRows([liveRow]), 1);
  const opts = api.extractedLineReferences(
    {ingredient: 'rice', need: 1000, unit: 'g'}, '2026-12-26');
  assert.equal(opts.length, 1);
  assert.equal(opts[0].seller, 'Live Seller');
  assert.equal(opts[0].sourceUrl, 'https://seller.example/rice');
  assert.equal(opts[0].packPiasters, 4000);
});

test('invalid or empty live answers never touch the current rows', () => {
  const current = api.extractedRows();
  for (const bad of [null, undefined, 'x', [], [
    {...liveRow, sourceUrl: 'javascript:alert(1)'},
    {...liveRow, priceEgp: 0},
    {...liveRow, observedAt: '26-12-2026'},
    {...liveRow, seller: '  '},
  ]]) assert.equal(api.setLiveExtractedRows(bad), 0);
  assert.equal(api.extractedRows(), current, 'rows untouched');
  // A mixed answer keeps only the provenance-complete rows.
  assert.equal(api.setLiveExtractedRows(
    [liveRow, {...liveRow, sourceUrl: null}]), 1);
});

test('UI wiring: health + prices on load, AI explain on tap, fallback labelled', () => {
  assert.match(app, /createPriceApiClient\(\{baseUrl:KAFFINI_API_BASE\}\)/);
  assert.match(app, /createAiLayer\(\{endpoint:KAFFINI_API_BASE\+'\/api\/ai'\}\)/);
  assert.match(app, /priceApi\.getHealth\(\)/);
  assert.match(app, /priceApi\.getPrices\(\{limit:500\}\)/);
  assert.match(app, /payload\?\.source==='api'\?setLiveExtractedRows/);
  assert.match(app, /aiLayer\.explainSuggestion\(/);
  assert.match(app, /ليه الاقتراح ده؟/);
  assert.match(app, /Why this suggestion\?/);
  assert.match(app, /أسعار البائعين من المصادر/);
  assert.match(app, /بنعرض النسخة المحفوظة/);
  assert.match(app, /showing the saved copy/);
  assert.match(html, /id="api-status"[^>]*role="status"/);
  assert.match(html, /id="api-retry"/);
  // Seller name links to its source only when a live row carries one.
  assert.match(app, /a\.rel='noopener noreferrer'/);
  // The service worker never intercepts the cross-origin API.
  assert.match(sw, /if \(url\.origin !== self\.location\.origin\) return;/);
  assert.match(sw, /const VERSION = 'v26';/);
  // Standalone demo carries the same wiring (offline = saved copy).
  assert.ok(demo.includes('kaffini-prices.ahmedgamalhq.workers.dev'));
  assert.ok(demo.includes('api-status'));
});

test('failed refresh keeps last good rows and their date visibly distinct from bundled copy',()=>{
 assert.match(app,/apiState=\{\.\.\.apiState,status:'fallback'\}/);
 assert.match(app,/hasApiCopy:true/);
 assert.match(app,/Last received copy, not live/);
 assert.match(app,/Refresh unavailable; this is the last received service copy/);
});
