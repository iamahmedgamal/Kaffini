import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { priceFreshness, usablePrices, bestExtractedPrice, priceLabel } from '../src/price-extract.mjs';

const doc = JSON.parse(readFileSync(new URL('../data/extracted-prices.json', import.meta.url)));

test('extracted price book: rows carry seller, source and date', () => {
  assert.ok(doc.prices.length >= 200, `rows=${doc.prices.length}`);
  for (const r of doc.prices) {
    assert.ok(r.seller && r.ingredient && r.sourceUrl && r.observedAt, JSON.stringify(r));
    assert.ok(r.priceEgp > 0);
  }
  const sellers = new Set(doc.prices.map((r) => r.seller));
  for (const s of ['Carrefour Egypt', 'Spinneys Egypt', 'Breadfast', 'Rabbit',
    'Kheir Zaman', 'BIM Egypt', 'Kazyon', 'Seoudi Market', 'Metro Market Egypt']) {
    assert.ok(sellers.has(s), s);
  }
});

test('stale demotion: old crawl and expired flyer are not usable', () => {
  assert.equal(priceFreshness({ observedAt: '2026-12-26' }, '2026-12-27'), 'fresh');
  assert.equal(priceFreshness({ observedAt: '2026-01-01' }, '2026-12-27'), 'stale');
  assert.equal(priceFreshness({ observedAt: '2026-12-26', validTo: '2026-12-20' }, '2026-12-27'), 'stale');
  const fresh = usablePrices(doc.prices, '2026-12-27');
  assert.ok(fresh.length > 100 && fresh.length < doc.prices.length);
  assert.ok(!fresh.some((r) => r.seller === 'Amazon.eg'), 'amazon rows are old crawl');
});

test('best price falls back to null (fictional) when nothing fresh', () => {
  const rice = bestExtractedPrice(doc.prices, 'rice', '2026-12-27');
  assert.ok(rice && rice.priceEgp > 0 && rice.seller);
  assert.equal(bestExtractedPrice(doc.prices, 'no-such-ingredient', '2026-12-27'), null);
  assert.match(priceLabel(rice), /· 2026-/);
  assert.equal(priceLabel(null), 'سعر افتراضي');
});
