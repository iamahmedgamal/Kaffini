// Round-5 lane D CSS checks (append-only new file; lane C owns other tests).
// Static, no browser: asserts the round-5 mechanisms in web/style.css and
// computes WCAG contrast from the variables actually declared there, for
// the pairs round 4 did not cover, plus prefers-contrast and print palettes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const css = readFileSync(root + 'web/style.css', 'utf8');

// Body of the last @media block whose prelude contains `needle`.
function mediaBlock(needle) {
  let found = '';
  for (let i = css.indexOf('@media'); i !== -1; i = css.indexOf('@media', i + 1)) {
    const open = css.indexOf('{', i);
    if (!css.slice(i, open).includes(needle)) continue;
    let depth = 0;
    for (let j = open; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}' && --depth === 0) { found = css.slice(open + 1, j); break; }
    }
  }
  return found;
}

// Every @media block body, in order.
function mediaBlocks() {
  const blocks = [];
  for (let i = css.indexOf('@media'); i !== -1; i = css.indexOf('@media', i + 1)) {
    const open = css.indexOf('{', i);
    let depth = 0;
    for (let j = open; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}' && --depth === 0) {
        blocks.push({prelude: css.slice(i, open), body: css.slice(open + 1, j)});
        break;
      }
    }
  }
  return blocks;
}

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

test('identity palette preserved, no masking hacks', () => {
  for (const hex of ['#324B32', '#F9F2E3', '#B94135'])
    assert.ok(css.toUpperCase().includes(hex), `identity colour ${hex} missing`);
  assert.doesNotMatch(css, /overflow-x:\s*hidden/);
  assert.doesNotMatch(css, /forced-color-adjust:\s*none/);
  assert.doesNotMatch(css, /scroll-behavior:\s*smooth/);
});

test('focus ring covers the whole tick label, with :has fallback', () => {
  assert.match(css, /@supports selector\(:has\(\*\)\)/);
  for (const cls of ['check', 'recipe-choice', 'pickup'])
    assert.match(css, new RegExp(
      `label\\.${cls}:has\\(>input:focus-visible\\)[\\s\\S]{0,200}?outline:3px solid var\\(--focus\\)`),
      `${cls} label needs the focus ring`);
  // Inner ring suppressed only inside the @supports block.
  const supports = css.slice(css.indexOf('@supports selector(:has(*))'));
  assert.match(supports.slice(0, 600), /outline-color:transparent/);
  assert.match(css, /\.wizard-progress button:focus-visible\{outline-offset:-3px\}/,
    'wizard tab ring stays inside the strip');
  assert.match(css, /:is\(button,input,select,summary,a,\[tabindex\]\)\{scroll-margin-block:1rem\}/,
    'focused controls scroll clear of the viewport edge');
  assert.match(css, /\.skip-link:focus\{transform:none\}/);
  assert.match(css, /\.skip-link\{min-width:48px/);
  assert.doesNotMatch(css, /:focus-visible\{[^}]*outline:\s*(none|0)\b/);
});

test('targets: 48px floor in both dimensions, 24px tick boxes', () => {
  assert.match(css, /button,select\{min-width:3rem\}/);
  assert.match(css,
    /button,select,summary,\.check,\.recipe-choice,\.pickup,\s*input:not\(\[type=checkbox\]\):not\(\[type=radio\]\)\{min-height:48px\}/);
  assert.match(css, /\.check input,\.recipe-choice input,\.pickup input\{width:1\.5rem;height:1\.5rem\}/,
    'tick boxes are 24px inside their 48px labels');
  assert.match(css, /\.pickup\{min-width:48px\}/);
  assert.match(css, /input\[type=checkbox\],input\[type=radio\]\{accent-color:var\(--green\)\}/);
});

test('320px: 20em stack, 22.5em money rows, ledger facts fit two across', () => {
  const narrow = mediaBlock('max-width:20em');
  assert.ok(narrow, '20em (320px) breakpoint missing');
  assert.match(narrow, /\.header-actions \.appearance-label,\.header-actions button\{flex:1 1 100%\}/);
  assert.match(narrow, /\.budget-ledger,\.basket-receipt\{padding:\.85rem\}/);
  assert.match(narrow, /\.wizard-progress button,\.result-nav button\{font-size:\.82rem/);
  const mid = mediaBlock('max-width:22.5em');
  assert.ok(mid, '22.5em breakpoint missing');
  assert.match(mid, /\.metric-row bdi\{max-width:100%;margin-inline-start:auto\}/,
    'money wraps full-width instead of squeezing into 50%');
  assert.match(mid, /\.lot-row button\{flex:1 1 100%/);
  // Last ledger-facts declaration wins: 7.5rem floor = two facts at 320px.
  const floors = [...css.matchAll(/\.ledger-facts\{grid-template-columns:repeat\(auto-fit,minmax\(min\(([\d.]+)rem,100%\),1fr\)\)\}/g)];
  assert.ok(floors.length >= 1, 'ledger facts floor missing');
  assert.equal(floors.at(-1)[1], '7.5', 'final ledger-facts floor must be 7.5rem');
  assert.match(css, /\.ledger-head\{flex-wrap:wrap\}/);
});

test('dark parity: placeholder, autofill, scrollbar, print header', () => {
  assert.match(css, /::placeholder\{color:var\(--muted\);opacity:1\}/);
  assert.match(css, /input:-webkit-autofill\{-webkit-text-fill-color:var\(--ink\)/);
  assert.match(css, /box-shadow:0 0 0 1000px var\(--input\) inset/);
  assert.match(css, /html\{scrollbar-color:var\(--control-line\) var\(--cream\)\}/);
  const headers = [...unconditionalCss().matchAll(/\.print-header\{([^}]*)\}/g)];
  assert.match(headers.at(-1)[1], /background:var\(--paper\)/,
    'print header follows the theme on screen, not hardcoded white');
  assert.match(headers.at(-1)[1], /color:var\(--ink\)/);
});

test('forced colours: text roles, dividers and label ring use system colours', () => {
  const block = mediaBlock('forced-colors:active');
  for (const token of ['Canvas', 'CanvasText', 'ButtonFace', 'ButtonText',
                       'Field', 'FieldText', 'Highlight', 'HighlightText',
                       'LinkText', 'GrayText'])
    assert.ok(block.includes(token), `forced-colors must use ${token}`);
  assert.match(block, /\.brand-name,\.lab-tag,\.muted,small[^{]*\{color:CanvasText\}/);
  assert.match(block, /\.cart-row\.picked \.cart-item-info strong[^{]*\{color:CanvasText\}/,
    'picked rows are done (CanvasText + line-through), not disabled grey');
  assert.match(block, /header,form section[^{]*\{border-color:CanvasText\}/,
    'dividers handed to CanvasText');
  assert.match(block, /label\.check:has\(>input:focus-visible\)[^{]*\{[^}]*outline:3px solid Highlight/);
  assert.match(block, /::placeholder\{color:GrayText\}/);
  assert.match(block, /\.primary[^{]*\{[^}]*background:Highlight/);
  assert.match(block, /double CanvasText/);
});

test('reduced motion: complete guard incl. view transitions', () => {
  const block = mediaBlock('prefers-reduced-motion:reduce');
  assert.match(block, /\*,\*::before,\*::after\{animation:none!important;transition:none!important;scroll-behavior:auto!important\}/);
  assert.match(block, /::view-transition-group\(\*\)[^{]*\{animation:none!important\}/);
});

test('print: long receipt flows, details expand, links show address', () => {
  const print = mediaBlocks().filter(b => b.prelude.includes('print'))
    .map(b => b.body).join('\n');
  assert.match(print, /\.basket-receipt\{break-inside:auto\}/,
    'tall receipt must flow across pages, not be held on one');
  assert.match(print, /\.premium-meal[^{]*\{break-inside:avoid\}/);
  assert.match(print, /\.shopping-head,\.cart-title,\.ledger-head\{break-after:avoid\}/);
  assert.match(print, /details::details-content\{content-visibility:visible\}/,
    'closed recipe details expand on paper where supported');
  assert.match(print, /a\[href\^="http"\]::after\{content:" \(" attr\(href\) "\)"/);
  assert.match(print, /\.print-header\{background:#FFFFFF;color:#20251D/);
  assert.match(print, /--cream:#FFFFFF/, 'light palette still forced');
});

test('extra text/control pairs >= AA / 3:1 in both themes', () => {
  const {light, dark} = themeVars();
  const pairs = [
    ['--warn', '--paper', 4.5, 'ineligible recipe text on cards'],
    ['--warn', '--cream', 4.5, 'warning text on body'],
    ['--accent', '--paper', 4.5, 'tomato text on cards'],
    ['--green', '--soft', 4.5, 'olive text on soft panels'],
    ['--muted', '--soft', 4.5, 'small text on soft panels'],
    ['--muted', '--warm', 4.5, 'small text on warning panels'],
    ['--muted', '--input', 4.5, 'placeholder text'],
    ['--ink', '--input', 4.5, 'autofill / field text'],
    ['--focus', '--warm', 3, 'focus ring on warning panels'],
    ['--ledger-ink', '--ledger-bg', 3, 'focus ring inside ledger'],
    ['--warn', '--warm', 3, 'focus ring inside warning ledger'],
    ['--control-line', '--cream', 3, 'scrollbar thumb / control boundary'],
  ];
  assertPairs('light', light, pairs);
  assertPairs('dark', dark, pairs);
});

test('prefers-contrast palette also passes AA / 3:1', () => {
  const {light, dark} = themeVars();
  const block = mediaBlock('prefers-contrast:more');
  assert.ok(block, 'prefers-contrast block missing');
  const lightPc = {...light, ...varsIn(block.match(/:root\{([^}]*)\}/)[1])};
  const darkPc = {...dark, ...varsIn(block.match(/:root\[data-theme=dark\]\{([^}]*)\}/)[1])};
  const pairs = [
    ['--muted', '--cream', 4.5, 'muted text'],
    ['--muted', '--paper', 4.5, 'muted text on cards'],
    ['--control-line', '--cream', 3, 'control boundary'],
    ['--control-line', '--paper', 3, 'control boundary on cards'],
    ['--control-line', '--soft', 3, 'control boundary on soft'],
    ['--control-line', '--warm', 3, 'control boundary on warning'],
  ];
  assertPairs('light prefers-contrast', lightPc, pairs);
  assertPairs('dark prefers-contrast', darkPc, pairs);
});

test('print palette passes AA / 3:1 on paper', () => {
  const print = mediaBlocks().find(b =>
    b.prelude.includes('print') && b.body.includes('--cream:#FFFFFF'));
  assert.ok(print, 'print palette block missing');
  const vars = varsIn(print.body.match(/:root[^{]*\{([^}]*)\}/)[1]);
  assertPairs('print', vars, [
    ['--ink', '--cream', 4.5, 'body text'],
    ['--muted', '--cream', 4.5, 'small text'],
    ['--green', '--cream', 4.5, 'olive text'],
    ['--warn', '--cream', 4.5, 'warning text'],
    ['--accent', '--cream', 4.5, 'tomato text'],
    ['--control-line', '--cream', 3, 'receipt/badge borders'],
  ]);
});
