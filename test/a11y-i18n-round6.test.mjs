// Round-6 lane D: accessibility / i18n / RTL audit fixes.
// app.mjs needs a DOM, so it is read as text; the pure search normaliser
// is extracted and exercised for real (same pattern as catalog-search).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
const arabic = /[\u0600-\u06ff]/;

const match = app.match(/const normalizeSearchText=([\s\S]*?);\n/);
assert.ok(match, 'normalizeSearchText not found in app.mjs');
const normalizeSearchText = eval(match[1]);

test('search normaliser folds digits, Persian letters and standalone hamza', () => {
  // Arabic-Indic and Eastern Arabic digits typed on Arabic keyboards
  // must find the same rows as Latin digits.
  assert.equal(normalizeSearchText('١٢٣'), '123');
  assert.equal(normalizeSearchText('۱۲۳'), '123');
  assert.equal(normalizeSearchText('وصفة ٣'), normalizeSearchText('وصفه 3'));
  // Persian yeh/kaf from some keyboards fold to Arabic ي/ك.
  assert.equal(normalizeSearchText('يوم'), normalizeSearchText('یوم'));
  assert.equal(normalizeSearchText('كتاب'), normalizeSearchText('کتاب'));
  // Standalone hamza joins instead of splitting the word, so the common
  // hamza-less typing still matches.
  assert.equal(normalizeSearchText('قراءة'), normalizeSearchText('قراه'));
  assert.equal(normalizeSearchText('الجزء'), normalizeSearchText('الجز'));
  // Earlier folds still hold.
  assert.equal(normalizeSearchText('مصفّى'), normalizeSearchText('مصفي'));
  assert.equal(normalizeSearchText('إفطار'), normalizeSearchText('افطار'));
});

test('language toggle is tagged with the language it names', () => {
  // Visible text is the *other* language; without lang= a screen reader
  // pronounces "English" with an Arabic voice (and vice versa).
  assert.match(html, /<button id="lang" type="button" lang="en" aria-label="[^"]*[\u0600-\u06ff][^"]*">English<\/button>/);
  assert.match(app, /\$\('lang'\)\.lang=lang==='ar'\?'en':'ar'/);
  assert.match(app, /setAttribute\('aria-label',phrase\('التبديل إلى الإنجليزية','Switch to Arabic'\)\)/);
});

test('meta description exists, is fictional-labelled and localises', () => {
  const meta = html.match(/<meta name="description" content="([^"]*)">/);
  assert.ok(meta, 'meta description missing');
  assert.match(meta[1], arabic);
  assert.match(meta[1], /خيالية/, 'Arabic description must label the trial plan fictional');
  assert.match(meta[1], /لقطات بتاريخها/, 'seller prices are dated snapshots');
  assert.match(app, /querySelector\('meta\[name="description"\]'\)\.content=phrase\('[^']*خيالية[^']*','[^']*fictional[^']*'\)/);
  assert.doesNotMatch(app, /no purchases or real stores/);
});

test('pre-JS markup is Arabic-first, matching lang/dir', () => {
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /<title>[^<]*[\u0600-\u06ff][^<]*<\/title>/);
  // The wizard nav label must not start in English on the Arabic page;
  // app.mjs then keeps it in the active language.
  assert.match(html, /id="wizard-progress" aria-label="خطوات التخطيط"/);
  assert.match(app, /wizard-progress'\)\.setAttribute\('aria-label',phrase\('خطوات التخطيط','Planner steps'\)\)/);
});

test('document title describes the current view and restores when editing', () => {
  assert.match(app, /document\.title=heading\+' · '\+phrase\('كفّيني','Kaffini'\)/);
  assert.match(app, /function renderPending\(\)\{editing=true;document\.title=phrase\('كفّيني · تجربة داخلية','Kaffini · Internal lab'\)/);
  assert.match(app, /function labels\(\)\{document\.title=phrase\('كفّيني · تجربة داخلية','Kaffini · Internal lab'\);document\.documentElement\.lang=lang;document\.documentElement\.dir=lang==='ar'\?'rtl':'ltr'/);
});

test('recipe checkbox name is the title only; meta/reason are the description', () => {
  assert.match(app, /cb\.setAttribute\('aria-label',phrase\(c\.recipe\.ar,c\.recipe\.en\)\)/);
  assert.match(app, /cb\.setAttribute\('aria-describedby',meta\.id\+' '\+preview\.id\+' '\+reason\.id\)/);
});

test('result tab activation keeps focus on the tab (APG); navigation still focuses heading', () => {
  assert.match(app, /const button=action\(label,\(\)=>switchView\(k,false\)\)/);
  // Arrow/Home/End move focus to the newly selected tab.
  assert.match(app, /switchView\(next,false\);buttons\[next\]\.focus\(\)/);
  assert.match(app, /e\.key==='Home'/);
  assert.match(app, /e\.key==='End'/);
  // In-page navigation action still lands on the panel heading.
  assert.match(app, /action\(phrase\('قائمة التسوق','Shopping list'\),\(\)=>switchView\('shopping'\),'ledger-primary'\)/);
  assert.match(app, /if\(focus\)\{screens\[v\]\.querySelector\('h2'\)\?\.focus\(\)\}/);
});

test('copy fallback restores focus and stays out of the a11y tree', () => {
  assert.match(app, /const restore=document\.activeElement/);
  assert.match(app, /ta\.setAttribute\('aria-hidden','true'\);ta\.tabIndex=-1/);
  assert.match(app, /ta\.remove\(\);if\(restore\?\.isConnected\)restore\.focus\(\)/);
});

test('clearing errors also strips stale form-error descriptions', () => {
  // add-lot's tooManyLots path describes the button by #form-error
  // without aria-invalid; clearing must remove that token too, or the
  // button keeps pointing at a hidden/unrelated error.
  assert.match(app, /querySelectorAll\('\[aria-invalid="true"\],\[aria-describedby~="form-error"\]'\)/);
});

test('progress bars announce values, not only a bare percent', () => {
  assert.match(app, /bar\.setAttribute\('aria-valuetext',money\(r\.minimumFeasiblePiasters\)\+' \/ '\+money\(r\.budgetPiasters\)\)/);
  assert.match(app, /bar\.setAttribute\('aria-valuetext',pickedCount\.textContent\)/);
});

test('invalid checkbox/radio has a visible outline, incl. forced colours', () => {
  assert.match(css, /input\[type=checkbox\]\[aria-invalid="true"\],input\[type=radio\]\[aria-invalid="true"\]\{\s*outline:3px solid var\(--accent\)/);
  assert.match(css, /input\[type=checkbox\]\[aria-invalid="true"\]:focus-visible,[\s\S]*?outline:3px solid var\(--focus\)/);
  const forced = css.slice(css.lastIndexOf('@media(forced-colors:active)'));
  assert.match(forced, /input\[type=checkbox\]\[aria-invalid="true"\][\s\S]*?outline:3px solid CanvasText/);
});

test('accent (invalid outline) is >= 3:1 on paper and cream, both themes', () => {
  const luminance = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  // Final declared screen values (later :root blocks override earlier
  // ones; @media blocks -- print palette included -- are stripped).
  let plain = '', i = 0;
  while (i < css.length) {
    const at = css.indexOf('@media', i);
    if (at === -1) { plain += css.slice(i); break; }
    plain += css.slice(i, at);
    let depth = 0, j = css.indexOf('{', at);
    for (; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}' && --depth === 0) { j++; break; }
    }
    i = j;
  }
  const vars = selector => {
    const out = {};
    for (const [, body] of plain.matchAll(new RegExp(selector.replace(/[[\]=]/g, '\\$&') + '\\{([^}]*)\\}', 'g')))
      for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*(#[0-9A-Fa-f]{6})/g))
        out[name] = value;
    return out;
  };
  const light = vars(':root');
  const dark = {...light, ...vars(':root[data-theme=dark]')};
  for (const [theme, v] of [['light', light], ['dark', dark]])
    for (const bg of ['--paper', '--cream', '--input']) {
      const ratio = contrast(v['--accent'], v[bg]);
      assert.ok(ratio >= 3, `${theme} --accent on ${bg} = ${ratio.toFixed(2)}:1 < 3:1`);
    }
});

test('offline fallback is a titled bilingual document', () => {
  assert.match(sw, /<html lang="ar" dir="rtl">/);
  assert.match(sw, /<title>[^<]*[\u0600-\u06ff][^<]*<\/title>/);
  assert.match(sw, /Kaffini is offline and no saved shell/);
  assert.match(sw, /<p lang="en" dir="ltr">Kaffini is offline/);
  assert.match(sw, /'Content-Type': 'text\/html; charset=utf-8'/);
  assert.match(sw, /status: 503/);
});

test('no dead dictionary keys and every check() pair is bilingual', () => {
  const dict = app.slice(app.indexOf('const dict={'), app.indexOf('\n};'));
  const keys = [...dict.matchAll(/(?:^|[,{]\s*)(\w+):\[/g)].map(m => m[1]);
  const used = new Set([
    ...[...html.matchAll(/data-i18n="(\w+)"/g)].map(m => m[1]),
    ...[...app.matchAll(/\bt\('(\w+)'\)/g)].map(m => m[1]),
    // cityLabels/storeLabels value maps feed t() indirectly.
    ...[...app.slice(app.indexOf('const cityLabels'),
                      app.indexOf('const messages')).matchAll(/:'(\w+)'/g)].map(m => m[1]),
  ]);
  assert.deepEqual(keys.filter(k => !used.has(k)), [], 'dead dict keys');
  assert.deepEqual([...used].filter(k => !keys.includes(k)), [], 'missing dict keys');
  // Equipment/allergy/slot checkbox label pairs built outside the dict.
  const pairs = [...app.matchAll(/\['\w+','([^']*)','([^']*)'(?:,|\])/g),
    // Allergy labels live in the allergyLabels map (audit lane H).
    ...app.matchAll(/\w+:\['([^']*)','([^']*)'\]/g)]
    .filter(([, ar]) => arabic.test(ar));
  assert.ok(pairs.length >= 10, `expected equipment/allergy pairs, got ${pairs.length}`);
  for (const [, ar, en] of pairs) {
    assert.match(ar, arabic);
    assert.doesNotMatch(en, arabic, `Arabic leaked into EN label: ${en}`);
    assert.match(en, /[A-Za-z]/);
  }
  // data-ar/data-en pairs in markup (skip link).
  for (const [, ar, en] of html.matchAll(/data-ar="([^"]*)" data-en="([^"]*)"/g)) {
    assert.match(ar, arabic);
    assert.doesNotMatch(en, arabic);
  }
});
