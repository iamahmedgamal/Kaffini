// Regenerates meal-budget-demo.html: the same demo as one self-contained
// offline file. Modules are concatenated in dependency order with their
// import/export syntax stripped; no bundler and no network involved.
//
//   node scripts/build-demo.mjs           regenerate the tracked demo
//   node scripts/build-demo.mjs --check   exit 1 if the tracked demo has
//                                         drifted from web/ + src/ (no write)
//   node scripts/build-demo.mjs --out <path>
//                                         write the standalone file elsewhere
//   node scripts/build-demo.mjs --help    usage
//
// The build fails loudly rather than emitting a broken standalone file:
// unhandled module syntax, dynamic import()/import.meta (would need the
// network or a server), colliding exported names, an unparseable
// bundle, </script or </style breakouts, missing/duplicated placeholders
// in web/index.html, and any surviving external reference are all errors.
// Writes are atomic (temp file + rename) so a failed build never truncates
// the tracked demo.
//
// Round 7 hardening (lane H): imports are verified, not just stripped --
// every import must resolve to a module earlier in the bundle list and
// every imported name must really be exported there, so adding a module
// to web/app.mjs without bundling it (or importing a renamed export)
// fails here instead of as a ReferenceError in the browser. Bundled but
// unreachable modules, `export let/var` (the lifted binding would be a
// stale snapshot, not a live binding), non-data: CSS url()/@import,
// resource-loading external references, and a standalone file that lost
// its fictional-data labels (AR or EN) or its noindex are also errors.
// Sources are read BOM/CRLF-normalized so the generated file is identical
// on every platform; --check compares line-ending-normalized text and,
// on drift, reports sizes, hashes and the first differing line.
//
// Round 8 hardening (lane H): the served PWA surface is gated here too,
// even though the standalone file strips it -- a manifest that stopped
// parsing, invented an icon, lost its fictional labelling, or pointed
// start_url/scope outside the shell, and a service-worker precache that
// no longer covers every bundled module, fail this build instead of
// shipping behind a green demo. Resource-loading references that used
// to slip the scan (srcset, formaction, poster, meta refresh, inline
// style url()) are errors, an --out value that looks like a flag is a
// usage error (never a file named "--check"), and --out refuses any
// existing repo directory entry, including a broken symlink.
import fs from 'node:fs/promises';
import {createHash, randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const normalize = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
async function read(rel) {
  try {
    return normalize(await fs.readFile(path.join(root, rel), 'utf8'));
  } catch (e) {
    throw new Error(`cannot read ${rel}: ${e.code ?? e.message}`);
  }
}

const USAGE = 'usage: node scripts/build-demo.mjs [--check | --out <path>]';
const args = process.argv.slice(2);
let checkOnly = false, outPath = null;
for (let i = 0; i < args.length; i++) {
  if ((args[i] === '--help' || args[i] === '-h') && args.length === 1) {
    console.log(USAGE + '\n  (no args)      regenerate meal-budget-demo.html'
      + '\n  --check        fail if the tracked demo has drifted (no write)'
      + '\n  --out <path>   write the standalone file to <path> instead');
    process.exit(0);
  } else if (args[i] === '--check' && !checkOnly && !outPath) checkOnly = true;
  // An --out value starting with '-' is a mistyped flag, not a filename:
  // writing a file literally named "--check" would hide the mistake.
  // (A real dash-named file can still be spelled ./-name.)
  else if (args[i] === '--out' && args[i + 1] && !args[i + 1].startsWith('-')
      && !checkOnly && !outPath) outPath = args[++i];
  else { console.error(USAGE); process.exit(2); }
}

// Parse the import statements of one module. Only the forms the bundle
// can honour exactly are accepted: named imports (aliases are re-bound
// inside the importing module's scope) and side-effect imports of an
// already-bundled module. Default/namespace imports and bare specifiers
// (packages, node:, URLs) cannot work in the offline file and are errors
// here, not silently dropped lines.
function parseImports(source, rel) {
  const imports = [];
  const spans = [];
  const named = /^import\s+([\s\S]*?)\s+from\s+(['"])([^'"]+)\2\s*;?/gm;
  for (const m of source.matchAll(named)) {
    const clause = m[1].trim();
    const braced = clause.match(/^\{([\s\S]*)\}$/);
    if (!braced)
      throw new Error(`unsupported import form in ${rel}: "import ${clause} from ..." `
        + '(only named imports are bundled; no default/namespace imports)');
    const names = braced[1].split(',').map(s => s.trim()).filter(Boolean).map(part => {
      const alias = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (alias) return {name: alias[1], local: alias[2]};
      if (/^[A-Za-z_$][\w$]*$/.test(part)) return {name: part, local: part};
      throw new Error(`unsupported import specifier "${part}" in ${rel}`);
    });
    if (!names.length) throw new Error(`empty named import in ${rel}`);
    imports.push({specifier: m[3], names});
    spans.push([m.index, m.index + m[0].length]);
  }
  const sideEffect = /^import\s+(['"])([^'"]+)\1\s*;?/gm;
  for (const m of source.matchAll(sideEffect)) {
    imports.push({specifier: m[2], names: []});
    spans.push([m.index, m.index + m[0].length]);
  }
  // Resolve each specifier against the importing module's directory,
  // repo-relative with forward slashes, exactly as the bundle list spells it.
  for (const imp of imports) {
    if (!imp.specifier.startsWith('./') && !imp.specifier.startsWith('../'))
      throw new Error(`non-relative import "${imp.specifier}" in ${rel} `
        + 'cannot work in the offline standalone file');
    imp.resolved = path.posix.normalize(
      path.posix.join(path.posix.dirname(rel), imp.specifier));
  }
  return {imports, spans};
}

function stripModuleSyntax(source, rel, spans) {
  let out = '';
  let last = 0;
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    out += source.slice(last, start);
    last = end;
  }
  out = (out + source.slice(last))
    .replace(/^export\s+(?=(?:const|function|class)\s)/gm, '');
  if (/^\s*(?:import|export)\s/m.test(out))
    throw new Error('unhandled module syntax in ' + rel
      + ' (only single-name export const/function/class declarations are bundled)');
  if (/\bimport\s*\(|\bimport\.meta\b/.test(out))
    throw new Error('dynamic import()/import.meta cannot work in the offline standalone file: ' + rel);
  return out;
}

// Each module is wrapped in its own scope and only its exports are lifted
// into the shared scope. Plain concatenation broke the standalone file:
// modules reuse private top-level names (fail, isRecord, MEALS, quantity,
// validate), which is legal across ES modules but a SyntaxError in one
// script -- the tracked demo did not parse at all. Exported names, however,
// must stay unique across modules, exactly as imports would require.
function exportedNames(source, rel) {
  if (/^export\s+(?:let|var)\s/m.test(source))
    throw new Error(`export let/var in ${rel} cannot be bundled: the lifted `
      + 'binding would be a stale snapshot, not a live binding (use export const)');
  const names = [...source.matchAll(
    /^export\s+(?:const|function|class)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
  const declared = [...source.matchAll(/^export\s/gm)].length;
  if (names.length !== declared)
    throw new Error('unhandled export form in ' + rel
      + ' (only single-name export const/function/class declarations are bundled)');
  if (new Set(names).size !== names.length)
    throw new Error('duplicate exported name in ' + rel);
  return names;
}
function wrapModule({rel, code, exports, aliases}) {
  const aliasCode = aliases.length
    ? aliases.map(a => `const ${a.local}=${a.name};`).join('') + '\n' : '';
  if (!exports.length) return '// ---- ' + rel + ' ----\n(()=>{\n' + aliasCode + code + '\n})();';
  return '// ---- ' + rel + ' ----\nconst {' + exports.join(',') + '}=(()=>{\n'
    + aliasCode + code + '\nreturn {' + exports.join(',') + '};\n})();';
}

async function main() {
  const modules = [
    'src/engine.mjs',
    'src/fixtures.mjs',
    'src/catalog-data.mjs',
    'src/cookwala-browse-data.mjs',
    'src/catalog-adapter.mjs',
    'src/share-list.mjs',
    'src/share-plan.mjs',
    'src/cost-breakdown.mjs',
    'src/budget-scenarios.mjs',
    'src/suggest-meal.mjs',
    'src/recipe-shopping.mjs',
    'src/recipe-filters.mjs',
    'src/cheaper-swap.mjs',
    'src/core-flow.mjs',
    'src/price-book.mjs',
    'src/receipt-price-import.mjs',
    'src/source-average.mjs',
    'src/price-api-core.mjs',
    'src/price-api-client.mjs',
    'src/ai-layer.mjs',
    'src/nutrition.mjs',
    'src/nutrition-data.mjs',
    'src/photo-calories.mjs',
    'src/calories-ui.mjs',
    'src/photo-assets.mjs',
    'web/app.mjs',
  ];
  if (new Set(modules).size !== modules.length)
    throw new Error('duplicate module in the bundle list');
  const photoManifest=JSON.parse(await read('web/photos/manifest.json'));
  const photoData=new Map();
  let photoBytes=0;
  for(const item of photoManifest.assets){
    if(!/^\.\/photos\/[a-z0-9-]+\.webp$/.test(item.file)||photoData.has(item.file))throw new Error('invalid photo asset path');
    const bytes=await fs.readFile(path.join(root,'web',item.file.slice(2)));
    if(bytes.length!==item.bytes||createHash('sha256').update(bytes).digest('hex')!==item.sha256||bytes.subarray(8,12).toString()!=='WEBP')throw new Error('photo bytes or hash drifted: '+item.file);
    photoBytes+=bytes.length;photoData.set(item.file,'data:image/webp;base64,'+bytes.toString('base64'));
  }
  if(photoData.size!==43||photoBytes>500000)throw new Error('photo asset coverage or size budget exceeded');
  const stepArt=JSON.parse(await read('docs/brand/step-hero-art.json'));const stepArtData=new Map();let stepArtBytes=0;
  if(stepArt.source!=='docs/brand/step-hero-art-source.png'||!stepArt.generated||createHash('sha256').update(await fs.readFile(path.join(root,stepArt.source))).digest('hex')!==stepArt.sourceSha256)throw new Error('step artwork source mismatch');
  for(const a of stepArt.assets){if(!/^\.\/illustrations\/(budget|kitchen|pantry)\.webp$/.test(a.file)||stepArtData.has(a.file)||a.sourceType!=='project_generated_generic_illustration')throw new Error('invalid step artwork');const bytes=await fs.readFile(path.join(root,'web',a.file.slice(2)));if(bytes.length!==a.bytes||bytes.subarray(8,12).toString()!=='WEBP'||createHash('sha256').update(bytes).digest('hex')!==a.sha256)throw new Error('step artwork hash mismatch');stepArtBytes+=bytes.length;stepArtData.set(a.file,'data:image/webp;base64,'+bytes.toString('base64'))}if(stepArtData.size!==3||stepArtBytes>120000)throw new Error('step-art coverage or size budget exceeded');

  const parts = await Promise.all(modules.map(async rel => {
    const source = await read(rel);
    const {imports, spans} = parseImports(source, rel);
    // Exports first, so export let/var gets its specific error instead of
    // the generic unhandled-syntax one from stripping.
    const exports = exportedNames(source, rel);
    return {rel, imports, exports, aliases: [],
            code: rel==='src/photo-assets.mjs' ? [...photoData].reduce((code,[file,data])=>code.replaceAll(JSON.stringify(file),JSON.stringify(data)),stripModuleSyntax(source,rel,spans)) : stripModuleSyntax(source, rel, spans)};
  }));

  // Verify the import graph against the bundle list, in order: a module
  // may only import modules bundled before it (its scope runs after
  // theirs), and every imported name must be a real export of the target.
  const byRel = new Map(parts.map((part, i) => [part.rel, {...part, index: i}]));
  const reachable = new Set(['web/app.mjs']);
  for (const [i, part] of parts.entries()) {
    for (const imp of part.imports) {
      const target = byRel.get(imp.resolved);
      if (!target)
        throw new Error(`${part.rel} imports "${imp.specifier}" (${imp.resolved}), `
          + 'which is not in the bundle list in scripts/build-demo.mjs; '
          + 'add it there (and to the service-worker precache) or remove the import');
      if (target.index >= i)
        throw new Error(`${part.rel} imports ${imp.resolved}, which is bundled `
          + 'after it; the bundle list must stay in dependency order');
      for (const {name, local} of imp.names) {
        if (!target.exports.includes(name))
          throw new Error(`${part.rel} imports {${name}} from ${imp.resolved}, `
            + `but that module does not export it (exports: ${target.exports.join(', ') || 'none'})`);
        if (local !== name) part.aliases.push({name, local});
      }
      reachable.add(imp.resolved);
    }
  }
  // Reachability is transitive through src modules, not just app imports.
  let grew = true;
  while (grew) {
    grew = false;
    for (const part of parts)
      if (reachable.has(part.rel))
        for (const imp of part.imports)
          if (!reachable.has(imp.resolved)) { reachable.add(imp.resolved); grew = true; }
  }
  const unreachable = modules.filter(rel => !reachable.has(rel));
  if (unreachable.length)
    throw new Error('bundled but never imported (dead code in the standalone '
      + `file): ${unreachable.join(', ')}; wire the import or drop the module `
      + 'from the bundle list');

  const exportOwner = new Map();
  for (const {rel, exports} of parts) for (const name of exports) {
    if (exportOwner.has(name))
      throw new Error(`export "${name}" is declared by both ${exportOwner.get(name)} and ${rel}`);
    exportOwner.set(name, rel);
  }
  const bundle = parts.map(wrapModule).join('\n');
  // Parse gate: a bundle that does not parse must never be written or pass
  // --check. (Parsing only; nothing is executed, browser globals untouched.)
  try { new vm.Script(bundle); }
  catch (e) { throw new Error('bundled demo does not parse: ' + e.message); }
  if (/<\/script/i.test(bundle)) throw new Error('bundle would break out of its script tag');
  if (bundle.includes('<!--'))
    throw new Error('bundle contains "<!--", which can flip the HTML parser '
      + 'into script-data-escaped state inside the standalone file');

  const [html, css] = await Promise.all([read('web/index.html'), read('web/style.css')]);
  if (/<\/style/i.test(css)) throw new Error('web/style.css would break out of its style tag');
  if (/@import\b/i.test(css))
    throw new Error('web/style.css uses @import; the standalone file must be self-contained');
  for (const m of css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi))
    if (!/^data:/i.test(m[2].trim()))
      throw new Error(`web/style.css references url(${m[2].trim()}); only data: `
        + 'URIs are self-contained in the standalone file');

  // Served-PWA gate (round 8): the standalone file strips the manifest
  // link and worker registration, but this build is the release gate for
  // the whole shell, so a broken manifest or a precache that drifted
  // from the bundle must fail here, not behind a green demo. Identity
  // values are pinned exactly as test/pwa.test.mjs pins them; changing
  // one is a deliberate change to manifest + build + tests together.
  // Icons stay []: no logo is invented in this lane, and an icon entry
  // appearing without Ahmed-approved artwork (and precache entries for
  // it) is an error, not a silent installability claim.
  const manifestRaw = await read('web/manifest.webmanifest');
  let manifest;
  try { manifest = JSON.parse(manifestRaw); }
  catch (e) {
    throw new Error('web/manifest.webmanifest is not valid JSON: ' + e.message);
  }
  const manifestKeys = Object.keys(manifest).sort().join(',');
  if (manifestKeys !== 'background_color,description,dir,display,icons,id,'
      + 'lang,name,scope,short_name,start_url,theme_color')
    throw new Error('web/manifest.webmanifest keys drifted from the '
      + `allowlist (found: ${manifestKeys}); a share_target/shortcuts/`
      + 'file_handlers surface must be a deliberate, reviewed addition');
  const expectedIcons = [
    {src:'./brand/launcher-192.png',sizes:'192x192',type:'image/png'},
    {src:'./brand/launcher-512.png',sizes:'512x512',type:'image/png'},
    {src:'./brand/launcher-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'},
  ];
  if (JSON.stringify(manifest.icons)!==JSON.stringify(expectedIcons))
    throw new Error('web/manifest.webmanifest icons must be the exact approved launcher set');
  if (manifest.lang !== 'ar' || manifest.dir !== 'rtl'
      || manifest.display !== 'standalone'
      || manifest.start_url !== './index.html' || manifest.scope !== './'
      || manifest.id !== './index.html' || manifest.short_name !== 'كفّيني')
    throw new Error('web/manifest.webmanifest identity drifted: expected '
      + 'lang=ar dir=rtl display=standalone start_url/id=./index.html '
      + 'scope=./ short_name=كفّيني');
  if (!/كفّيني/.test(manifest.name ?? '')
      || !/(?:خيالي|افتراضي)/.test(manifest.name ?? '')
      || !/(?:خيالي|افتراضي)/.test(manifest.description ?? '')
      || !/fictional/i.test(manifest.description ?? ''))
    throw new Error('web/manifest.webmanifest lost its fictional-data '
      + 'labelling (Arabic in name/description, English in description)');
  if (/https?:\/\//.test(manifestRaw))
    throw new Error('web/manifest.webmanifest references an external URL');
  // Colours come from the existing identity in web/style.css, not new ones.
  if (manifest.theme_color !== css.match(/--green:(#[0-9A-Fa-f]{6})/)?.[1]
      || manifest.background_color !== css.match(/--cream:(#[0-9A-Fa-f]{6})/)?.[1])
    throw new Error('web/manifest.webmanifest theme/background colours '
      + 'drifted from --green/--cream in web/style.css');

  const sw = await read('web/sw.js');
  if (!/const VERSION = 'v\d+';/.test(sw))
    throw new Error("web/sw.js VERSION is not a 'v<number>' cache version");
  const precacheBlock = sw.match(/const PRECACHE = \[([\s\S]*?)\];/)?.[1];
  if (precacheBlock === undefined)
    throw new Error('web/sw.js PRECACHE list not found; keep it a plain '
      + 'array literal so build/snapshot/tests can cross-check it');
  const precache = [...precacheBlock.matchAll(/'([^']+)'/g)].map(m => m[1]);
  if (new Set(precache).size !== precache.length)
    throw new Error('web/sw.js PRECACHE contains duplicate entries');
  for (const entry of precache) {
    if (!/^(\.\/(index\.html|style\.css|app\.mjs|manifest\.webmanifest|brand\/(?:mark-inverse-192|launcher-192|launcher-512|launcher-maskable-512)\.png|photos\/[a-z0-9-]+\.webp|illustrations\/(?:budget|kitchen|pantry)\.webp)|\.\.\/src\/[a-z-]+\.mjs)$/
        .test(entry))
      throw new Error(`web/sw.js PRECACHE entry is not a shell file: ${entry} `
        + '(no query/fragment, no data/export files, not the worker itself)');
    const onDisk = path.normalize(path.join(root, 'web', entry));
    if (!await fs.stat(onDisk).catch(() => null))
      throw new Error(`web/sw.js PRECACHE entry does not exist: ${entry}`);
  }
  const precacheRequired = ['./index.html', './style.css', './app.mjs',
    './manifest.webmanifest', './brand/mark-inverse-192.png',
    ...expectedIcons.map(i=>i.src), ...photoData.keys(), ...stepArtData.keys(),
    ...modules.map(mod => mod.startsWith('src/') ? '../' + mod : './app.mjs')];
  const precacheMissing = [...new Set(precacheRequired)]
    .filter(entry => !precache.includes(entry));
  if (precacheMissing.length)
    throw new Error('web/sw.js PRECACHE does not cover the shell/bundle: '
      + precacheMissing.join(', ')
      + '; precache it (and bump VERSION) or drop it from the bundle');

  // Each placeholder must occur exactly once, so a markup change fails here
  // with a clear message instead of silently shipping a half-inlined file.
  function assertOnce(source, needle, label) {
    const count = source.split(needle).length - 1;
    if (count !== 1) throw new Error(`expected exactly one ${label} in web/index.html, found ${count}`);
  }
  // The standalone file must stay self-contained: the PWA manifest link and
  // the service-worker registration only make sense served over http(s), so
  // both are stripped here (registration is also protocol-guarded in the
  // page itself, so file:// would never register even if this regressed).
  assertOnce(html, '<link rel="manifest" href="./manifest.webmanifest">', 'manifest link');
  assertOnce(html, '<link rel="stylesheet" href="./style.css">', 'stylesheet link');
  assertOnce(html, '<script type="module" src="./app.mjs"></script>', 'app module script');
  assertOnce(html, '<script id="kaffini-sw-register">', 'service-worker registration script');
  const markTag='<img class="brand-mark" src="./brand/mark-inverse-192.png" width="192" height="162" alt="" aria-hidden="true">';
  assertOnce(html,markTag,'approved local logo file');
  const markBytes=await fs.readFile(path.join(root,'web/brand/mark-inverse-192.png'));
  if(markBytes.length>20000||markBytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw new Error('invalid approved logo PNG');
  const inlineMarkTag=markTag.replace('./brand/mark-inverse-192.png','data:image/png;base64,'+markBytes.toString('base64'));
  let standalone = html.replace(markTag,inlineMarkTag)
    .replace('<link rel="manifest" href="./manifest.webmanifest">','')
    .replace(/<script id="kaffini-sw-register">[\s\S]*?<\/script>/, '')
    .replace('<link rel="stylesheet" href="./style.css">', '<style>\n' + css + '\n</style>')
    // Function replacer: the bundle may contain $& / $' sequences that a
    // string replacement would interpret.
    .replace('<script type="module" src="./app.mjs"></script>',
      () => '<script type="module">\n' + bundle + '\n</script>');
  if (standalone.includes('kaffini-sw-register'))
    throw new Error('service-worker registration script was not stripped');
  if (/<link[^>]+rel="(?:stylesheet|manifest)"/.test(standalone)
    || /<script[^>]+\bsrc=/.test(standalone)
    || standalone.includes('./style.css') || standalone.includes('./app.mjs')
    || standalone.includes('manifest.webmanifest') || standalone.includes('serviceWorker.register'))
    throw new Error('standalone demo still references external files');
  // No resource-loading reference may survive inlining. Bare https URLs
  // inside catalog citation strings are text, not loads, and stay allowed;
  // src=/data=/action= attributes and external link hrefs are loads.
  const inlineArtTags=[];for(const [file,data] of stepArtData){const tag='<img src="'+file+'" alt="" aria-hidden="true" width="384" height="384">';assertOnce(standalone,tag,'approved step art');const embedded=tag.replace(file,data);standalone=standalone.replace(tag,embedded);inlineArtTags.push(embedded)}
  const loadScan=inlineArtTags.reduce((text,tag)=>text.replace(tag,''),standalone.replace(inlineMarkTag,''));
  if (/\bsrc\s*=\s*['"]?(?:https?:)?\/\//i.test(loadScan)
    || /<(?:img|iframe|source|video|audio|embed|track|object|form|base|input)\b[^>]*(?:\bsrc|\bdata|\baction|\bhref)\s*=/i.test(loadScan)
    || /<link\b[^>]*\bhref\s*=/i.test(loadScan)
    // Round 8: loads that used to slip this scan. srcset/formaction/
    // poster fetch or submit to another resource, a meta refresh
    // navigates away from the standalone file, and an inline style
    // url() outside web/style.css (already scanned above) is a load
    // unless it is a data: URI.
    || /\b(?:srcset|formaction|poster)\s*=/i.test(loadScan)
    || /<meta\b[^>]*http-equiv\s*=\s*['"]?refresh/i.test(loadScan)
    // Lowercase only: the JS URL constructor (new URL(...)) is not a
    // CSS load, and web/style.css itself is scanned case-insensitively.
    || [...loadScan.matchAll(/\burl\(\s*(['"]?)([^'")]+)\1\s*\)/g)]
      .some(m => !/^data:/i.test(m[2].trim())))
    throw new Error('standalone demo contains a resource-loading external reference');
  const scriptTags = (standalone.match(/<script\b/g) ?? []).length;
  const styleTags = (standalone.match(/<style\b/g) ?? []).length;
  if (scriptTags !== 1 || styleTags !== 1)
    throw new Error(`standalone demo must contain exactly one <script> and one `
      + `<style>, found ${scriptTags} script / ${styleTags} style`);
  // The fictional-data labelling and the internal-lab noindex are part of
  // the product contract: a build that lost them must never ship, even if
  // every module still parses.
  if (!/fictional/i.test(standalone))
    throw new Error('standalone demo lost its English fictional-data label');
  if (!/(?:خيالي|افتراضي)/.test(standalone))
    throw new Error('standalone demo lost its Arabic fictional-data label (خيالي/افتراضي)');
  if (!standalone.includes('noindex,nofollow'))
    throw new Error('standalone demo lost its noindex,nofollow robots meta');

  const target = outPath ? path.resolve(outPath) : path.join(root, 'meal-budget-demo.html');
  const bytes = Buffer.byteLength(standalone, 'utf8');
  const sha = text => createHash('sha256').update(text).digest('hex').slice(0, 16);

  if (checkOnly) {
    let current = null;
    try { current = normalize(await fs.readFile(target, 'utf8')); }
    catch (e) {
      if (e.code !== 'ENOENT') throw new Error(`cannot read ${target}: ${e.code ?? e.message}`);
    }
    if (current === null) {
      console.error('meal-budget-demo.html is missing; run: npm run build:demo');
      process.exit(1);
    }
    if (current !== standalone) {
      const currentLines = current.split('\n');
      const expectedLines = standalone.split('\n');
      let line = 0;
      while (line < Math.min(currentLines.length, expectedLines.length)
             && currentLines[line] === expectedLines[line]) line++;
      const snippet = s => JSON.stringify((s ?? '<end of file>').slice(0, 120));
      console.error('meal-budget-demo.html has drifted from web/ + src/; run: npm run build:demo');
      console.error(`  tracked:  ${Buffer.byteLength(current, 'utf8')} bytes, `
        + `${currentLines.length} lines, sha256:${sha(current)}`);
      console.error(`  expected: ${bytes} bytes, ${expectedLines.length} lines, sha256:${sha(standalone)}`);
      console.error(`  first difference at line ${line + 1}:`);
      console.error(`    tracked:  ${snippet(currentLines[line])}`);
      console.error(`    expected: ${snippet(expectedLines[line])}`);
      process.exit(1);
    }
    console.log('meal-budget-demo.html is in sync with web/ + src/:', bytes, 'bytes');
    return;
  }

  // Refuse to clobber an existing repo file other than the demo itself:
  // --out is for evidence copies, never for overwriting source or docs.
  const demoTarget = path.join(root, 'meal-budget-demo.html');
  if (target !== demoTarget && target.startsWith(root + path.sep)) {
    // lstat, not stat: an existing symlink (even a broken one, or one
    // pointing at a repo source file) is an existing repo directory
    // entry and is refused, never silently replaced by the rename.
    const existing = await fs.lstat(target).catch(() => null);
    if (existing)
      throw new Error(`refusing to overwrite existing repo file ${path.relative(root, target)}; `
        + 'choose a new path or a path outside the repo');
  }
  const parent = path.dirname(target);
  const parentStat = await fs.stat(parent).catch(() => null);
  if (!parentStat?.isDirectory())
    throw new Error(`output directory does not exist: ${parent}`);
  const targetStat = await fs.stat(target).catch(() => null);
  if (targetStat?.isDirectory())
    throw new Error(`output path is a directory: ${target}`);
  const tmp = target + '.tmp-' + process.pid + '-' + randomUUID();
  try {
    await fs.writeFile(tmp, standalone);
    await fs.rename(tmp, target);
  } catch (e) {
    await fs.rm(tmp, {force: true}).catch(() => {});
    throw new Error(`cannot write ${target}: ${e.code ?? e.message}`);
  }
  console.log(path.basename(target) + ' regenerated:', bytes, 'bytes');
}

main().catch(e => {
  console.error('build-demo: ' + e.message);
  process.exit(1);
});
