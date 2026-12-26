// Round-8 lane E CSS checks (new file; only web/style.css changed).
// Static, no browser and no screenshots: asserts the round-8 mechanisms
// in web/style.css and computes WCAG contrast from the variables
// actually declared there, for the pairs the new rules introduce.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const css = readFileSync(root + 'web/style.css', 'utf8');
assert.ok(css.includes('Round 8 lane E'), 'round-8 block missing');

function mediaBlocks(src = css) {
  const blocks = [];
  for (let i = src.indexOf('@media'); i !== -1; i = src.indexOf('@media', i + 1)) {
    const open = src.indexOf('{', i);
    let depth = 0;
    for (let j = open; j < src.length; j++) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}' && --depth === 0) {
        blocks.push({prelude: src.slice(i, open), body: src.slice(open + 1, j)});
        break;
      }
    }
  }
  return blocks;
}
const lastBlockWith = needle =>
  mediaBlocks().filter(b => b.prelude.includes(needle)).at(-1)?.body ?? '';

function unconditionalCss() {
  let out = '', i = 0;
  while (i < css.length) {
    const at = css.indexOf('@media', i);
    if (at === -1) { out += css.slice(i); break; }
    out += css.slice(i, at);
    let depth = 0, j = css.indexOf('{', at);
    for (; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}' && --depth === 0) { j++; break; }
    }
    i = j;
  }
  return out;
}
const varsIn = body => Object.fromEntries(
  [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)].map(([, n, v]) => [n, v.trim()]));
function themeVars() {
  const plain = unconditionalCss();
  const collect = selector => {
    const vars = {};
    const re = new RegExp(selector.replace(/[[\]=]/g, '\\$&') + '\\{([^}]*)\\}', 'g');
    for (const [, body] of plain.matchAll(re)) Object.assign(vars, varsIn(body));
    return vars;
  };
  const light = collect(':root');
  return {light, dark: {...light, ...collect(':root[data-theme=dark]')}};
}
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
function assertPairs(themeName, vars, pairs) {
  for (const [fg, bg, min, what] of pairs) {
    assert.match(vars[fg] ?? '', /^#[0-9A-Fa-f]{6}$/, `${themeName} ${fg} not hex`);
    assert.match(vars[bg] ?? '', /^#[0-9A-Fa-f]{6}$/, `${themeName} ${bg} not hex`);
    const ratio = contrast(vars[fg], vars[bg]);
    assert.ok(ratio >= min,
      `${themeName} ${what}: ${fg} ${vars[fg]} on ${bg} ${vars[bg]} = ${ratio.toFixed(2)}:1 < ${min}:1`);
  }
}

test('identity preserved, no masking hacks', () => {
  for (const hex of ['#324B32', '#F9F2E3', '#B94135', '#20251D'])
    assert.ok(css.toUpperCase().includes(hex), `identity colour ${hex} missing`);
  assert.doesNotMatch(css, /overflow-x:\s*hidden|forced-color-adjust:\s*none/);
});

test('system dark before/without JS: screen-only, explicit choice wins, no drift', () => {
  const block = mediaBlocks().find(b =>
    b.prelude.includes('prefers-color-scheme:dark') &&
    !b.prelude.includes('prefers-contrast'));
  assert.ok(block, 'system-dark block missing');
  assert.match(block.prelude, /@media screen and/,
    'screen-only so print palette forcing is never outranked');
  assert.match(block.body, /:root:not\(\[data-theme\]\)\{color-scheme:dark;/,
    'explicit light/dark choice (data-theme) must win over system');
  assert.match(block.body, /:root:not\(\[data-theme\]\) \.primary\{border-color:var\(--control-line\)\}/,
    'dark primary boundary carried by border, as in data-theme dark');
  const system = varsIn(block.body.match(/:root:not\(\[data-theme\]\)\{([^}]*)\}/)[1]);
  const {dark} = themeVars();
  for (const [name, value] of Object.entries(system))
    assert.equal(value.toUpperCase(), (dark[name] ?? '').toUpperCase(),
      `system-dark ${name} drifted from dark theme`);
  assert.equal(system['--control-line'].toUpperCase(), '#7E9377');
  // Prefers-contrast dark shades reach the no-JS sheet too.
  const pc = mediaBlocks().find(b =>
    b.prelude.includes('prefers-color-scheme:dark') &&
    b.prelude.includes('prefers-contrast:more'));
  assert.ok(pc, 'system-dark prefers-contrast block missing');
  const pcVars = varsIn(pc.body.match(/:root:not\(\[data-theme\]\)\{([^}]*)\}/)[1]);
  assert.deepEqual(pcVars,
    {'--muted': '#DCE8D2', '--control-line': '#B9D2A8', '--line': '#7E9377'});
});

test('badge and tool-card borders use the measured control boundary', () => {
  assert.match(css, /\.catalog-tools\{border-color:var\(--control-line\)\}/);
  assert.match(css, /\.badge\{border:1px solid var\(--control-line\)\}/);
  assert.match(css, /\.badge\.warning\{border-color:var\(--accent\)\}/);
});

test('focus ring paints above neighbours, skip link stays absolute', () => {
  assert.match(css,
    /button:focus-visible,input:focus-visible,select:focus-visible,\s*summary:focus-visible,a:not\(\.skip-link\):focus-visible,\s*\[tabindex\]:focus-visible\{position:relative;z-index:1\}/);
  assert.match(css, /\.skip-link\{position:absolute/,
    'skip link positioning untouched');
  assert.doesNotMatch(css, /:focus-visible\{[^}]*outline:\s*(none|0)\b/);
});

test('320px/large text: tabs size to column, meal money wraps', () => {
  const narrow = lastBlockWith('max-width:24em');
  assert.match(narrow, /\.wizard-progress button,\.result-nav button\{min-width:0\}/,
    '3rem floor is 96px/tab at 200% text and must not blow out 320px');
  assert.match(narrow, /\.meal-row bdi\{white-space:normal;overflow-wrap:anywhere;text-align:end;min-width:0\}/,
    'last nowrap money value wraps instead of widening the row');
  assert.match(narrow, /\.meal-row>div\{flex:1 1 10rem\}/);
  // 48px target floors from earlier rounds still stand.
  assert.match(css, /button,select\{min-width:3rem\}/);
  assert.match(css, /\.pickup\{min-width:48px\}/);
});

test('forced colours: new borders, wizard rule, autofill use system colours', () => {
  const forced = lastBlockWith('forced-colors:active');
  assert.match(forced, /\.catalog-tools,\.badge\.warning\{border-color:CanvasText\}/);
  assert.match(forced, /\.wizard-actions\{border-top-color:CanvasText\}/);
  assert.match(forced, /input:-webkit-autofill\{-webkit-text-fill-color:FieldText;box-shadow:0 0 0 1000px Field inset\}/);
});

test('print pending sheet carries the fictional-pricing label, both languages', () => {
  const print = mediaBlocks().filter(b => b.prelude.includes('print'))
    .map(b => b.body).join('\n');
  assert.match(print, /main\[data-state="pending"\]::before\{content:"[^"]*خياليين[^"]*"/,
    'Arabic pending print must label prices fictional');
  assert.match(print,
    /html\[lang="en"\] main\[data-state="pending"\]::before\{content:"[^"]*fictional[^"]*not real market prices\."}/,
    'English pending print must label prices fictional');
  assert.match(print, /\.ledger-facts>div,\.hint\{break-inside:avoid\}/);
  assert.match(css, /--cream:#FFFFFF/, 'light print palette still forced');
});

test('round-8 pairs >= AA / 3:1 in both themes, measured', () => {
  const {light, dark} = themeVars();
  const pairs = [
    ['--control-line', '--cream', 3, 'badge/tool-card border on page'],
    ['--control-line', '--paper', 3, 'badge border on cards'],
    ['--control-line', '--soft', 3, 'badge border on soft panels'],
    ['--accent', '--cream', 3, 'warning badge border on page'],
    ['--accent', '--warm', 3, 'warning badge border on warning fill'],
    ['--focus', '--soft', 3, 'focus ring inside catalog tools'],
    ['--ink', '--cream', 4.5, 'body text (system-dark sheet included)'],
    ['--muted', '--cream', 4.5, 'small text (system-dark sheet included)'],
    ['--green', '--cream', 4.5, 'olive text (system-dark sheet included)'],
  ];
  assertPairs('light', light, pairs);
  assertPairs('dark/system-dark', dark, pairs);
});

test('print-pending banner pairs pass on paper, measured', () => {
  const print = mediaBlocks().find(b =>
    b.prelude.includes('print') && b.body.includes('--cream:#FFFFFF'));
  assert.ok(print, 'print palette block missing');
  const vars = varsIn(print.body.match(/:root[^{]*\{([^}]*)\}/)[1]);
  assertPairs('print', vars, [
    ['--ink', '--cream', 4.5, 'pending banner text'],
    ['--accent', '--cream', 3, 'pending banner tomato rule'],
  ]);
});
