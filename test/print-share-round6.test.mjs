// Round 6 lane E: print completeness + fictional warning travel, share
// titles, and manifest/SW allowlist existence. Static checks only (no
// browser on this VM): they prove the print header and handlers are wired
// outside the shopping screen and the best/no-best branch, not that a
// real browser's print preview renders them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(path.join(root, rel), 'utf8');
const app = read('web/app.mjs');
const css = read('web/style.css');
const sw = read('web/sw.js');
const manifest = JSON.parse(read('web/manifest.webmanifest'));

test('print header is on #result, not inside the shopping basket', () => {
  // Regression: the header used to be basket.prepend(...) inside the
  // shopping screen's best-only branch, so printing the plan/pantry/
  // settings tab — or any no-feasible-basket result — dropped the
  // fictional warning from paper entirely.
  assert.doesNotMatch(app, /basket\.prepend\(printHeader\)/);
  assert.match(app, /result\.append\(printHeader\)/);
  const headerAt = app.indexOf('result.append(printHeader)');
  const screensAt = app.indexOf('result.append(screen)');
  assert.ok(headerAt >= 0 && screensAt > headerAt,
    'header precedes the result screens in print order');
});

test('print handlers register unconditionally, before the best branch', () => {
  const registerAt = app.indexOf("addEventListener('beforeprint'");
  const noBestAt = app.indexOf('if(!best){');
  assert.ok(registerAt >= 0 && noBestAt > registerAt,
    'beforeprint is wired even when there is no computable basket');
  assert.equal(app.match(/addEventListener\('beforeprint'/g).length, 1,
    'exactly one beforeprint registration site');
  assert.equal(app.match(/addEventListener\('afterprint'/g).length, 1,
    'exactly one afterprint registration site');
});

test('print header carries the fictional warning in both languages', () => {
  assert.match(app,
    /تحذير: الأسعار والمخزون خياليين للتجربة الداخلية، مش أسعار سوق حقيقية\./);
  assert.match(app,
    /Warning: prices and inventory are fictional for this internal lab, not real market prices\./);
  // Generic internal-lab title: the same header now tops every result
  // tab, so it must not claim to be a shopping receipt on the plan tab.
  assert.match(app, /كفّيني — تجربة داخلية/);
  assert.match(app, /Kaffini — internal lab/);
});

test('beforeprint completes the paper copy; afterprint restores the screen', () => {
  // Remaining-only filter lifted for print, restored from the checkbox.
  assert.match(app, /screens\.shopping\.classList\.remove\('remaining-only'\)/);
  assert.match(app,
    /querySelector\('#remaining-only'\)\?\.checked\)screens\.shopping\.classList\.add\('remaining-only'\)/);
  // Collapsed details (ingredients/alternatives/scenarios) open for
  // print and return to their exact prior state afterwards.
  assert.match(app, /printDetails=\[\.\.\.result\.querySelectorAll\('details'\)\]/);
  assert.match(app, /for\(const \[d\] of printDetails\)d\.open=true/);
  assert.match(app, /for\(const \[d,wasOpen\] of printDetails\)d\.open=wasOpen/);
  // A stale handler after editing starts must not unhide a detached header.
  assert.match(app, /if\(!printHeader\.isConnected\)return/);
});

test('print CSS keeps every cart row and labels its tick state', () => {
  const printBlocks = [...css.matchAll(/@media print\{([\s\S]*?)\n\}/g)]
    .map(m => m[1]).join('\n');
  // Remaining-only must never shrink the printed receipt (round 3 rule).
  assert.match(printBlocks,
    /\.remaining-only \.cart-row\.picked\{display:flex!important\}/);
  // Checkboxes stay off paper; the ☑/☐ state prints instead, matching
  // the shared text.
  assert.match(printBlocks,
    /\.cart-row \.cart-item-info strong::before\{content:"☐ "\}/);
  assert.match(printBlocks,
    /\.cart-row\.picked \.cart-item-info strong::before\{content:"☑ "\}/);
});

test('share titles carry the fictional label, not only the share text', () => {
  // Some share targets surface the title apart from the body text.
  assert.match(app, /خطة وجبات كفّيني — أسعار افتراضية/);
  assert.match(app, /Kaffini meal plan — fictional prices/);
  assert.match(app, /قائمة شراء كفّيني — أسعار افتراضية/);
  assert.match(app, /Kaffini shopping list — fictional prices/);
});

test('manifest icons and SW allowlist entries exist on disk', () => {
  // icons is deliberately [] pending an Ahmed-approved mark (asserted in
  // pwa.test.mjs); this guards the day icons land: every declared icon
  // must be a real same-origin file, and precached so it works offline.
  assert.ok(Array.isArray(manifest.icons));
  const precache = [...sw.match(/const PRECACHE = \[([\s\S]*?)\];/)[1]
    .matchAll(/'([^']+)'/g)].map(m => m[1]);
  for (const icon of manifest.icons) {
    assert.doesNotMatch(icon.src, /^(https?:)?\/\//, 'no external icon');
    assert.ok(existsSync(path.normalize(path.join(root, 'web', icon.src))),
      `icon exists: ${icon.src}`);
    assert.ok(precache.includes(icon.src),
      `icon precached in the SW allowlist: ${icon.src}`);
  }
  for (const entry of precache) {
    assert.ok(existsSync(path.normalize(path.join(root, 'web', entry))),
      `allowlisted shell file exists: ${entry}`);
  }
});
