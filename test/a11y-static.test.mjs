// Round-4 lane D static accessibility checks for web/index.html + web/style.css.
// No browser: these assert the markup contract (skip link, landmarks, wizard
// state, zoomable viewport), the CSS mechanisms (focus ring, 48px targets,
// narrow/large-text stacking, forced colours, reduced motion, print), and
// computed WCAG contrast for every text/control colour pair in both themes.
// Contrast is computed from the variables actually declared in style.css, so
// a palette edit that drops a pair below AA text / 3:1 controls fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const html = readFileSync(root + 'web/index.html', 'utf8');
const css = readFileSync(root + 'web/style.css', 'utf8');

// ---- helpers ---------------------------------------------------------------

// Body of the last @media block whose prelude contains `needle` (later
// rounds override earlier ones), brace-matched so nested rules do not
// truncate it.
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

// style.css with every @media block removed (screen, unconditional rules).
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

// Merged custom properties from :root (light) and :root[data-theme=dark],
// in declaration order, ignoring conditional (@media) overrides.
function themeVars() {
  const plain = unconditionalCss();
  const collect = selector => {
    const vars = {};
    const re = new RegExp(selector.replace(/[[\]=]/g, '\\$&') + '\\{([^}]*)\\}', 'g');
    for (const [, body] of plain.matchAll(re))
      for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g))
        vars[name] = value.trim();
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

// ---- markup contract --------------------------------------------------------

test('skip link is the first focusable element and targets a focusable main', () => {
  const body = html.slice(html.indexOf('<body'));
  const first = body.match(/<(a|button|input|select|summary)\b[^>]*>/);
  assert.ok(first, 'no focusable element in body');
  assert.match(first[0], /class="skip-link"/, 'first focusable element is not the skip link');
  assert.match(first[0], /href="#main"/);
  // Bilingual without a dict key: app.mjs localises [data-ar]/[data-en] text.
  assert.match(first[0], /data-ar="[^"]*[\u0600-\u06FF][^"]*"/, 'skip link needs Arabic text');
  assert.match(first[0], /data-en="Skip to planner"/, 'skip link needs English text');
  assert.match(html, /<main id="main" tabindex="-1">/, 'skip target main#main must be focusable');
});

test('landmarks: header/main/footer present, planner aside is not complementary', () => {
  assert.match(html, /<header>/);
  assert.match(html, /<main\b/);
  assert.match(html, /<footer\b/);
  // The planner form is primary content inside main; an unnamed complementary
  // landmark nested in main only adds noise to landmark navigation.
  assert.match(html, /<aside role="none">/);
  assert.match(html, /<nav class="wizard-progress"[^>]*aria-label=/);
});

test('wizard steps: hidden is a real attribute, initial tab state is honest', () => {
  assert.doesNotMatch(html, />>/, 'stray ">" text in markup');
  assert.doesNotMatch(html, />\s*hidden>/, '"hidden" leaked as page text');
  assert.match(html, /id="wizard-step-1"[^>]*\bhidden>/, 'step 2 must start hidden');
  assert.match(html, /id="wizard-step-2"[^>]*\bhidden>/, 'step 3 must start hidden');
  assert.doesNotMatch(html, /id="wizard-step-0"[^>]*\bhidden>/, 'step 1 must start visible');
  assert.match(html, /id="wizard-tab-0"[^>]*aria-current="step"/);
  assert.match(html, /id="wizard-tab-1"[^>]*\bdisabled>/, 'unreached step 2 starts disabled');
  assert.match(html, /id="wizard-tab-2"[^>]*\bdisabled>/, 'unreached step 3 starts disabled');
});

test('result is focus-managed, not a live region re-announcing every keystroke', () => {
  // app.mjs focuses #result after calculating and re-renders the pending
  // panel on each planner input; aria-live here would announce both.
  assert.match(html, /<article id="result" tabindex="-1"><\/article>/);
  assert.doesNotMatch(html, /aria-live/);
  assert.match(html, /<p id="form-error"[^>]*role="alert"/, 'errors still announce');
});

test('viewport allows zoom; colour scheme and input modes are declared', () => {
  const viewport = html.match(/<meta name="viewport" content="([^"]*)">/)[1];
  assert.match(viewport, /width=device-width/);
  assert.doesNotMatch(viewport, /maximum-scale|user-scalable\s*=\s*no/,
    'pinch zoom must not be disabled');
  assert.match(html, /<meta name="color-scheme" content="light dark">/);
  assert.match(html, /<input id="people"[^>]*inputmode="numeric"/);
  assert.match(html, /<input id="budget"[^>]*inputmode="decimal"/);
  assert.match(html, /<input id="people"[^>]*aria-describedby="household-help household-serving-rule"/);
  assert.match(html, /<p class="muted" id="household-help"/);
  assert.match(html, /<html lang="ar" dir="rtl">/);
});

// ---- CSS mechanisms ----------------------------------------------------------

test('identity palette is preserved', () => {
  for (const hex of ['#324B32', '#F9F2E3', '#B94135'])
    assert.ok(css.toUpperCase().includes(hex), `identity colour ${hex} missing`);
});

test('skip link is off-screen until focused, then a full-size target', () => {
  assert.match(css, /\.skip-link\{[^}]*transform:translateY\(-200%\)/);
  assert.match(css, /\.skip-link\{[^}]*min-height:48px/);
  assert.match(css, /\.skip-link:focus-visible\{[^}]*transform:none/);
});

test('focus is visible everywhere, including programmatic targets', () => {
  assert.match(css, /:focus-visible\{outline:3px solid var\(--focus\);outline-offset:2px\}/);
  assert.match(css, /main:focus-visible\{outline:3px/);
  assert.match(css, /#result:focus-visible\{outline:3px/);
  assert.doesNotMatch(css, /:focus-visible\{[^}]*outline:\s*(none|0)\b/,
    'a :focus-visible rule must never remove the ring');
  assert.match(css, /\[tabindex="-1"\]\{scroll-margin-top:/);
});

test('touch targets are at least 44px (48px as built)', () => {
  const rule = css.match(/button,select,summary,\.check,\.recipe-choice,\.pickup,\s*input:not\(\[type=checkbox\]\):not\(\[type=radio\]\)\{min-height:(\d+)px\}/);
  assert.ok(rule, 'blanket target-size rule missing');
  assert.ok(Number(rule[1]) >= 44, `target height ${rule[1]}px < 44px`);
  assert.match(css, /\.pickup\{min-width:48px\}/, 'pickup tick target needs width too');
  assert.match(css, /touch-action:manipulation/);
});

test('disabled step names stay readable (no opacity dimming)', () => {
  assert.match(css, /button:disabled,\.wizard-progress button:disabled\{opacity:1;color:var\(--muted\)/);
  assert.doesNotMatch(css.slice(css.lastIndexOf('Round 4')), /button:disabled\{[^}]*opacity:0?\./);
});

test('320px / zoom / large-text layout stacks instead of squeezing', () => {
  const narrow = mediaBlock('max-width:24em');
  assert.ok(narrow, 'em-based narrow breakpoint missing (must respond to text resize)');
  assert.match(narrow, /\.header-title,\.header-actions\{flex:1 1 100%\}/,
    'header actions stack full-width instead of a fixed 108px column');
  assert.match(narrow, /\.fields\{grid-template-columns:minmax\(0,1fr\)\}/,
    'people/budget fields stack');
  assert.match(narrow, /\.result-nav\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/,
    'result tabs go 2x2');
  assert.match(narrow, /\.lot-entry button\{width:100%/);
  assert.match(narrow, /flex-wrap:wrap/);
  assert.match(css, /\.ledger-facts\{grid-template-columns:repeat\(auto-fit,minmax\(min\(8\.5rem,100%\),1fr\)\)\}/,
    'ledger facts floor scales with text and never exceeds the card');
  assert.match(css, /button,summary\{overflow-wrap:anywhere|summary\{overflow-wrap:anywhere/);
  assert.match(css, /body\{overflow-wrap:break-word\}/);
  assert.doesNotMatch(css, /overflow-x:\s*hidden/,
    'horizontal overflow must be fixed by layout, not masked');
});

test('text resize: small text and inputs scale with the user font size', () => {
  assert.match(css, /\.badge\{font-size:\.78rem/);
  assert.match(css, /input:not\(\[type=checkbox\]\):not\(\[type=radio\]\),select\{font-size:1rem/,
    'inputs >= 1rem prevent focus auto-zoom and scale with text settings');
  assert.match(css, /text-size-adjust:100%/);
});

test('reduced motion guard covers pseudo-elements', () => {
  const block = mediaBlock('prefers-reduced-motion:reduce');
  assert.match(block, /\*,\*::before,\*::after/);
  assert.match(block, /animation:none!important/);
  assert.match(block, /transition:none!important/);
  assert.match(block, /scroll-behavior:auto!important/);
  assert.doesNotMatch(css, /scroll-behavior:\s*smooth/,
    'no smooth scrolling to have to undo');
});

test('forced colours: system colours carry surfaces, states and focus', () => {
  const block = mediaBlock('forced-colors:active');
  assert.ok(block, 'forced-colors block missing');
  for (const token of ['Canvas', 'CanvasText', 'ButtonFace', 'ButtonText',
                       'Field', 'FieldText', 'Highlight', 'HighlightText',
                       'LinkText', 'GrayText'])
    assert.ok(block.includes(token), `forced-colors block must use ${token}`);
  assert.match(block, /\.primary[^{]*\{[^}]*background:Highlight/,
    'primary action must not rely on the olive fill');
  assert.match(block, /button\.active[^{]*\{[^}]*border-bottom:3px solid Highlight/,
    'active tab must not rely on colour alone');
  assert.match(block, /:focus-visible[^{]*\{[^}]*outline:3px solid Highlight/);
  assert.match(block, /double CanvasText/, 'warnings need a non-colour cue');
  assert.doesNotMatch(css, /forced-color-adjust:\s*none/,
    'nothing may opt out of the user forced-colour palette');
});

test('prefers-contrast strengthens boundaries and focus', () => {
  const block = mediaBlock('prefers-contrast:more');
  assert.ok(block, 'prefers-contrast block missing');
  assert.match(block, /border-width:2px/);
  assert.match(block, /outline-width:4px/);
});

test('print: content not controls, rows do not split, light palette forced', () => {
  assert.match(css, /@page\{margin:12mm\}/);
  const blocks = [...css.matchAll(/@media print\{/g)];
  assert.ok(blocks.length >= 2, 'expected the palette and layout print blocks');
  assert.match(css, /\.skip-link,aside,button,input,select,\.wizard-progress\{display:none!important\}/,
    'planner form and controls stay off paper');
  assert.match(css, /\.cart-row[^{]*\{break-inside:avoid\}/);
  assert.match(css, /h2,h3\{break-after:avoid\}/);
  assert.match(css, /orphans:3;widows:3/);
  assert.match(css, /@media print\{[\s\S]*?--cream:#FFFFFF/,
    'print forces the light palette whatever the screen theme');
});

// ---- computed contrast --------------------------------------------------------

test('every text pair is >= AA and every control boundary >= 3:1, both themes', () => {
  const {light, dark} = themeVars();
  // [foreground var, background var, minimum ratio, what it is]
  const pairs = [
    ['--ink', '--cream', 4.5, 'body text'],
    ['--ink', '--paper', 4.5, 'card text'],
    ['--muted', '--cream', 4.5, 'small/muted text'],
    ['--muted', '--paper', 4.5, 'small text on cards'],
    ['--green', '--cream', 4.5, 'olive text/links'],
    ['--green', '--paper', 4.5, 'olive text on cards'],
    ['--accent', '--cream', 4.5, 'tomato lab tag (small bold text)'],
    ['--warn', '--warm', 4.5, 'warning text'],
    ['--soft-ink', '--soft', 4.5, 'hint/badge text'],
    ['--action-ink', '--action-bg', 4.5, 'primary button text'],
    ['--ledger-ink', '--ledger-bg', 4.5, 'ledger text'],
    ['--control-line', '--cream', 3, 'control boundary on body'],
    ['--control-line', '--paper', 3, 'control boundary on cards'],
    ['--control-line', '--input', 3, 'control boundary on inputs'],
    ['--control-line', '--soft', 3, 'control boundary on soft panels'],
    ['--control-line', '--warm', 3, 'control boundary on warning panels'],
    ['--focus', '--cream', 3, 'focus ring on body'],
    ['--focus', '--paper', 3, 'focus ring on cards'],
    ['--focus', '--soft', 3, 'focus ring on soft panels'],
    ['--accent', '--input', 3, 'invalid-field border'],
  ];
  for (const [themeName, vars] of [['light', light], ['dark', dark]])
    for (const [fg, bg, min, what] of pairs) {
      assert.match(vars[fg] ?? '', /^#[0-9A-Fa-f]{6}$/, `${themeName} ${fg} not a hex colour`);
      assert.match(vars[bg] ?? '', /^#[0-9A-Fa-f]{6}$/, `${themeName} ${bg} not a hex colour`);
      const ratio = contrast(vars[fg], vars[bg]);
      assert.ok(ratio >= min,
        `${themeName} ${what}: ${fg} ${vars[fg]} on ${bg} ${vars[bg]} = ${ratio.toFixed(2)}:1 < ${min}:1`);
    }
});
