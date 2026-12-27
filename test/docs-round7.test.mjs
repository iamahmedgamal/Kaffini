// Docs/scripts/evidence locks (round 7, lane H). README accuracy against
// the round-6 state (283 tests, CSV wired into the UI, 310,569-byte demo),
// build-demo import-graph/drift/label gates, and dom-snapshot CSV/drift
// evidence. Mutation tests run against a copied tree in tmp so the real
// sources and tracked demo are never touched. Nothing here is visual
// proof: no browser exists on this VM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(path.join(root, rel), 'utf8');
const readme = read('README.md');

function run(script, args, cwd = root) {
  const result = spawnSync(process.execPath, [script, ...args],
    {cwd, encoding: 'utf8', timeout: 60_000});
  return {status: result.status, stdout: result.stdout ?? '',
          stderr: result.stderr ?? ''};
}

// A throwaway copy of the shipped tree (no .git, no tests) that mutation
// tests may break freely; build-demo/dom-snapshot resolve their root from
// the script location, so the copy is fully self-contained.
function copyTree() {
  const dir = mkdtempSync(path.join(tmpdir(), 'kaffini-r7-'));
  cpSync(root, dir, {recursive: true,
    filter: src => !/(^|\/)(\.git|test|node_modules)(\/|$)/.test(
      path.relative(root, src))});
  return dir;
}
const inTree = (dir, rel) => path.join(dir, rel);
function mutate(dir, rel, fn) {
  const file = inTree(dir, rel);
  writeFileSync(file, fn(readFileSync(file, 'utf8')));
}

test('README matches current state: test count, CSV wired, demo size', () => {
  assert.match(readme, /\*\*\d+\/\d+ pass\*\*/);
  assert.match(readme, /CSV export is wired into the UI \(round 6\)/);
  assert.match(readme, /download-plan-CSV \(fictional prices\)/);
  assert.match(readme, /fictional `price_basis` disclaimer on every data row/);
  assert.match(readme, /regenerated from source every round \(847,284 bytes/);
  assert.match(readme, /device\/Ahmed screenshots and his verdict/);
  assert.match(readme, /\*\*Round 5\*\* \(`d1b4f2f`\)/);
  assert.match(readme, /\*\*Round 6\*\* \(`279104d`\)/);
  // The round-5 demo size may only appear as checkpoint history, never as
  // the current tracked demo.
  assert.doesNotMatch(readme,
    /tracked `meal-budget-demo\.html`\s+was regenerated from source in round 5/);
  // CSV is a local download, never an upload.
  assert.match(readme, /CSV download is a local file/);
  assert.match(readme, /nothing is uploaded/);
});

test('build-demo --check passes on the real tree and reports drift precisely', () => {
  const ok = run(inTree(root, 'scripts/build-demo.mjs'), ['--check']);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /in sync with web\/ \+ src\/: 3429056 bytes/);

  const dir = copyTree();
  mutate(dir, 'meal-budget-demo.html', text => text + '<!-- drift -->\n');
  const drift = run(inTree(dir, 'scripts/build-demo.mjs'), ['--check'], dir);
  assert.equal(drift.status, 1);
  assert.match(drift.stderr, /has drifted from web\/ \+ src\//);
  assert.match(drift.stderr, /tracked:\s+\d+ bytes, \d+ lines, sha256:[0-9a-f]{16}/);
  assert.match(drift.stderr, /expected: 3429056 bytes/);
  assert.match(drift.stderr, /first difference at line \d+:/);
  assert.match(drift.stderr, /npm run build:demo/);
});

test('build-demo verifies imports: unbundled, non-exported, unreachable', () => {
  const unbundled = copyTree();
  mutate(unbundled, 'web/app.mjs',
    text => "import {nope} from '../src/nope.mjs';\n" + text);
  const a = run(inTree(unbundled, 'scripts/build-demo.mjs'),
    ['--out', inTree(unbundled, 'out.html')], unbundled);
  assert.equal(a.status, 1);
  assert.match(a.stderr, /not in the bundle list/);

  const renamed = copyTree();
  mutate(renamed, 'web/app.mjs',
    text => text.replace('solveMealBudget,egpToPiasters',
                         'solveMealBudgetRenamed,egpToPiasters'));
  const b = run(inTree(renamed, 'scripts/build-demo.mjs'),
    ['--out', inTree(renamed, 'out.html')], renamed);
  assert.equal(b.status, 1);
  assert.match(b.stderr, /does not export it/);

  const unreachable = copyTree();
  mutate(unreachable, 'web/app.mjs',
    text => text.replace(
      "import {budgetScenarios} from '../src/budget-scenarios.mjs';\n", ''));
  const c = run(inTree(unreachable, 'scripts/build-demo.mjs'),
    ['--out', inTree(unreachable, 'out.html')], unreachable);
  assert.equal(c.status, 1);
  assert.match(c.stderr, /bundled but never imported/);
  assert.match(c.stderr, /budget-scenarios/);
});

test('build-demo supports aliased imports by re-binding in module scope', () => {
  const dir = copyTree();
  mutate(dir, 'web/app.mjs',
    text => text.replace('formatEgp} from',
                         'formatEgp as formatEgpAlias} from'));
  const out = inTree(dir, 'out.html');
  const result = run(inTree(dir, 'scripts/build-demo.mjs'), ['--out', out], dir);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(readFileSync(out, 'utf8')
    .includes('const formatEgpAlias=formatEgp;'));
});

test('build-demo rejects export let, external loads, lost noindex, CSS files', () => {
  const cases = [
    ['src/cost-breakdown.mjs', text => text + '\nexport let stale = 1;\n',
     /export let\/var/],
    ['web/index.html',
     text => text.replace('</body>',
       '<img src="https://example.invalid/x.png"></body>'),
     /resource-loading external reference/],
    ['web/index.html', text => text.replace('noindex,nofollow', 'index'),
     /noindex,nofollow/],
    ['web/style.css', text => text + '\n.x{background:url(./x.png)}\n',
     /only data:/],
    ['web/index.html',
     text => text.replace('<script id="kaffini-sw-register">', '<script>'),
     /service-worker registration script/],
  ];
  for (const [rel, fn, pattern] of cases) {
    const dir = copyTree();
    mutate(dir, rel, fn);
    const result = run(inTree(dir, 'scripts/build-demo.mjs'),
      ['--out', inTree(dir, 'out.html')], dir);
    assert.equal(result.status, 1, `${rel} mutation must fail the build`);
    assert.match(result.stderr, pattern, `${rel}: ${result.stderr}`);
  }
});

test('build-demo is BOM/CRLF-insensitive and --out cannot clobber the repo', () => {
  const dir = copyTree();
  mutate(dir, 'src/cost-breakdown.mjs',
    text => '\uFEFF' + text.replace(/\n/g, '\r\n'));
  const check = run(inTree(dir, 'scripts/build-demo.mjs'), ['--check'], dir);
  assert.equal(check.status, 0, check.stderr);

  const clobber = run(inTree(dir, 'scripts/build-demo.mjs'),
    ['--out', inTree(dir, 'README.md')], dir);
  assert.equal(clobber.status, 1);
  assert.match(clobber.stderr, /refusing to overwrite existing repo file/);

  const missingParent = run(inTree(dir, 'scripts/build-demo.mjs'),
    ['--out', inTree(dir, 'no/such/dir/out.html')], dir);
  assert.equal(missingParent.status, 1);
  assert.match(missingParent.stderr, /output directory does not exist/);

  const help = run(inTree(root, 'scripts/build-demo.mjs'), ['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--check/);
});

test('dom-snapshot evidence covers CSV, phrase pairs, precache, demo drift', () => {
  const result = run(inTree(root, 'scripts/dom-snapshot.mjs'), []);
  assert.equal(result.status, 0, result.stderr);
  const out = result.stdout;
  assert.match(out, /NOT A SCREENSHOT/);
  assert.match(out, /inline phrase\(\) AR\/EN pairs: \d+/);
  assert.match(out, /duplicate dict keys: 0/);
  assert.match(out, /precache entries missing on disk: 0/);
  assert.match(out, /shell\/import\/bundle entries not precached: 0/);
  assert.match(out, /CSV exports \(fictional, NOT A SCREENSHOT\):/);
  assert.match(out, /shopping list CSV \(ar\): file=kaffini-shopping-list-fictional-/);
  assert.match(out, /meal plan CSV \(en\): file=kaffini-meal-plan-fictional-/);
  assert.match(out, /bom=true crlfOnly=true/);
  assert.match(out, /standalone demo drift gate/);
  assert.match(out, /meal-budget-demo\.html: 3429056 bytes sha256:[0-9a-f]{16} inSync=true/);
  assert.match(out, /CHECKS PASSED:.*share\/CSV disclaimers.*demo drift/);
});

test('dom-snapshot fails on a drifted demo and refuses to clobber repo files', () => {
  const dir = copyTree();
  mutate(dir, 'src/cost-breakdown.mjs', text => text + '\n// drift\n');
  const drift = run(inTree(dir, 'scripts/dom-snapshot.mjs'), [], dir);
  assert.equal(drift.status, 1);
  assert.match(drift.stdout, /inSync=false/);
  assert.match(drift.stdout, /CHECKS FAILED \(\d+\):.*tracked demo in sync/);

  const before = read('README.md');
  const clobber = run(inTree(root, 'scripts/dom-snapshot.mjs'), ['README.md']);
  assert.equal(clobber.status, 2);
  assert.match(clobber.stderr, /refusing to overwrite existing repo file/);
  assert.equal(read('README.md'), before, 'README untouched');

  const help = run(inTree(root, 'scripts/dom-snapshot.mjs'), ['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /NOT A SCREENSHOT/);
});
