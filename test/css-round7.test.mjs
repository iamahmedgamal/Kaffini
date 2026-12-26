// Round-7 lane D CSS checks (new file; only web/style.css changed).
// Static, no browser and no screenshots: asserts the round-7 mechanisms
// in web/style.css and computes WCAG contrast from the variables
// actually declared there, for the pairs the new rules introduce.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const css = readFileSync(root + 'web/style.css', 'utf8');
const round7 = css.slice(css.indexOf('/* Round 7 lane D'));
assert.ok(round7.length > 1000, 'round-7 block missing');

// Every @media block body in the round-7 slice, in order.
function mediaBlocks(src = round7) {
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
const blockWith = needle => mediaBlocks().find(b => b.prelude.includes(needle))?.body ?? '';
// Forced-colours and 22.5em rules live inside the existing complete
// blocks (older tests read the last such block), so search the sheet.
const lastBlockWith = needle =>
  mediaBlocks(css).filter(b => b.prelude.includes(needle)).at(-1)?.body ?? '';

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

test('identity preserved, no masking hacks added', () => {
  for (const hex of ['#324B32', '#F9F2E3', '#B94135', '#20251D'])
    assert.ok(css.toUpperCase().includes(hex), `identity colour ${hex} missing`);
  assert.doesNotMatch(round7, /overflow-x:\s*hidden|forced-color-adjust:\s*none/);
  const screen = round7.slice(0, round7.indexOf('/* Print:'))
    .replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(screen, /#[0-9A-Fa-f]{6}/,
    'round 7 screen rules use theme variables only, no new hex colour');
});

test('recipe browse cards: two columns wide, calm copy, honest states', () => {
  const wide = blockWith('min-width:44em');
  assert.match(wide, /#catalog-rows\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/,
    'cards pair up only once each keeps ~310px');
  assert.match(round7, /\.recipe-copy\{display:grid;gap:2px/);
  assert.match(round7, /\.recipe-reason\{font-weight:650\}/,
    'ineligibility reason is weighted text, not colour alone');
  assert.match(round7, /\.recipe-choice:has\(>input:disabled\)\{background:var\(--cream\);cursor:not-allowed\}/);
  assert.match(round7, /\.recipe-choice:focus-within\{border-color:var\(--control-line\)\}/);
  assert.match(round7, /#catalog-count\{font-variant-numeric:tabular-nums\}/);
  assert.match(round7, /#catalog-search-clear\{color:var\(--accent\)\}/);
  // Card target floor from earlier rounds still stands.
  assert.match(css, /\.recipe-choice\{[^}]*min-height:48px/);
});

test('hover/active: fine-pointer only, filled surfaces keep contrast', () => {
  const hover = blockWith('(hover:hover) and (pointer:fine)');
  assert.ok(hover, 'hover must be guarded so touch gets no sticky hover');
  assert.match(hover, /button:not\(:disabled\):hover\{background:var\(--soft\);border-color:var\(--control-line\)\}/);
  assert.match(hover, /\.primary:not\(:disabled\):hover[^{]*\{[^}]*background:var\(--action-bg\);color:var\(--action-ink\)/,
    'primary hover must not wash cream text onto soft');
  assert.match(hover, /\.budget-ledger button:hover\{background:transparent;border-color:currentColor/,
    'ledger hover keeps its surface and boundary');
  assert.match(hover, /\.wizard-progress button\.active:hover[^{]*\{border-bottom-color:var\(--green\)\}/,
    'active tab keeps its olive rule on hover');
  assert.match(hover, /\.recipe-choice:not\(:has\(>input:disabled\)\):hover/,
    'disabled cards do not invite a tap');
  assert.match(round7, /button:not\(:disabled\):active\{box-shadow:inset 0 0 0 2px currentColor\}/);
});

test('motion: one calm fade, only under no-preference', () => {
  const motion = blockWith('prefers-reduced-motion:no-preference');
  assert.match(motion, /transition:background-color \.12s ease,border-color \.12s ease/);
  const outside = round7.replace(motion, '');
  assert.doesNotMatch(outside, /transition:|animation:/,
    'no motion may exist outside the no-preference guard');
  // The earlier reduced-motion kill switch still stands.
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\s*\*,\*::before,\*::after\{animation:none!important/);
});

test('progress bars carry identity in screen, ledger, forced and print', () => {
  assert.match(round7, /progress\{appearance:none;-webkit-appearance:none;background:var\(--soft\)/);
  assert.match(round7, /progress::-webkit-progress-value\{background:var\(--green\)\}/);
  assert.match(round7, /progress::-moz-progress-bar\{background:var\(--green\)\}/);
  assert.match(round7, /\.budget-ledger progress::-webkit-progress-value\{background:var\(--ledger-ink\)\}/);
  assert.match(round7, /\.budget-ledger\.over progress::-moz-progress-bar\{background:var\(--accent\)\}/);
  const forced = lastBlockWith('forced-colors:active');
  assert.match(forced, /progress::-webkit-progress-value\{background:Highlight\}/);
  assert.match(forced, /progress::-moz-progress-bar\{background:Highlight\}/);
  const print = blockWith('print');
  assert.match(print, /progress::-webkit-progress-value\{background:var\(--green\)\}/);
});

test('targets and native affordances stay >= 48px fields', () => {
  assert.match(round7, /input\[type=date\]::-webkit-calendar-picker-indicator\{\s*width:1\.5rem;height:1\.5rem;padding:\.5rem/);
  assert.match(round7, /input\[type=search\]::-webkit-search-cancel-button\{\s*width:1\.5rem;height:1\.5rem/);
  assert.match(css, /input:not\(\[type=checkbox\]\):not\(\[type=radio\]\),select\{font-size:1rem/,
    'fields stay >= 1rem (no focus auto-zoom)');
});

test('320px: full-width chips, physical safe-area insets', () => {
  const narrow = lastBlockWith('max-width:22.5em');
  assert.match(narrow, /#catalog-panel \.catalog-chips button\{flex:1 1 100%\}/,
    'chips are full-width targets at 320px, not squeezed pills');
  assert.match(narrow, /padding-left:max\(\.75rem,env\(safe-area-inset-left\)\)/);
  assert.match(round7, /header,main,footer\{\s*padding-left:max\(1rem,env\(safe-area-inset-left\)\);\s*padding-right:max\(1rem,env\(safe-area-inset-right\)\)\}/,
    'physical insets: inline-start flips with dir, the notch does not');
  assert.doesNotMatch(round7, /padding-inline[^;]*safe-area/);
});

test('forced colours: hover, active and scrollbar join the system palette', () => {
  const forced = lastBlockWith('forced-colors:active');
  assert.match(forced, /html\{scrollbar-color:auto\}/);
  assert.match(forced, /button:not\(:disabled\):hover\{background:ButtonFace;color:ButtonText;outline:2px solid Highlight;outline-offset:1px\}/);
  assert.match(forced, /\.primary:not\(:disabled\):hover[^{]*\{[^}]*background:Highlight;color:HighlightText;box-shadow:none\}/);
  assert.match(forced, /button:not\(:disabled\):active\{box-shadow:none;outline:2px solid Highlight;outline-offset:1px\}/);
  assert.match(forced, /\.recipe-choice:has\(>input:disabled\)\{background:Canvas\}/);
  assert.match(forced, /summary:hover\{color:LinkText\}/);
});

test('print: page numbers, olive progress, no hover residue', () => {
  assert.match(round7, /@page\{@bottom-center\{content:counter\(page\) " \/ " counter\(pages\)/);
  assert.match(css, /@page\{margin:12mm\}/, 'earlier page margin still stands');
  const print = blockWith('print');
  assert.match(print, /box-shadow:none!important/);
  assert.match(print, /progress\{background:var\(--cream\);border-color:var\(--control-line\)\}/);
});

test('round-7 pairs >= AA / 3:1 in both themes, measured', () => {
  const {light, dark} = themeVars();
  const pairs = [
    ['--green', '--soft', 4.5, 'secondary/tab hover text, progress value on track'],
    ['--ink', '--soft', 4.5, 'tick-row hover text'],
    ['--accent', '--paper', 4.5, 'clear-search text on card'],
    ['--muted', '--cream', 4.5, 'disabled recipe title on page colour'],
    ['--green', '--cream', 4.5, 'disabled recipe meta / summary hover on page'],
    ['--warn', '--cream', 4.5, 'ineligibility reason on page colour'],
    ['--action-ink', '--action-bg', 4.5, 'primary hover text and inset ring'],
    ['--ledger-ink', '--ledger-bg', 3, 'ledger progress value / hover ring'],
    ['--accent', '--warm', 3, 'over-budget progress value'],
    ['--control-line', '--soft', 3, 'hover/focus-within card boundary'],
    ['--control-line', '--cream', 3, 'primary hover boundary on page'],
  ];
  assertPairs('light', light, pairs);
  assertPairs('dark', dark, pairs);
});
