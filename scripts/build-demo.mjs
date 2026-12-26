// Regenerates meal-budget-demo.html: the same demo as one self-contained
// offline file. Modules are concatenated in dependency order with their
// import/export syntax stripped; no bundler and no network involved.
//
//   node scripts/build-demo.mjs           regenerate the tracked demo
//   node scripts/build-demo.mjs --check   exit 1 if the tracked demo has
//                                         drifted from web/ + src/ (no write)
//
// The build fails loudly rather than emitting a broken standalone file:
// unhandled module syntax, dynamic import()/import.meta (would need the
// network or a server), colliding exported names, an unparseable
// bundle, </script or </style breakouts, missing/duplicated placeholders
// in web/index.html, and any surviving external reference are all errors.
// Writes are atomic (temp file + rename) so a failed build never truncates
// the tracked demo.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=rel=>fs.readFile(path.join(root,rel),'utf8');

const args=process.argv.slice(2);
let checkOnly=false,outPath=null;
for(let i=0;i<args.length;i++){
  if(args[i]==='--check'&&!checkOnly&&!outPath)checkOnly=true;
  else if(args[i]==='--out'&&args[i+1]&&!checkOnly&&!outPath)outPath=args[++i];
  else{console.error('usage: node scripts/build-demo.mjs [--check | --out <path>]');process.exit(2)}
}

function stripModuleSyntax(source,rel){
  const out=source
    .replace(/^import\s[^;]*;\s*$/gm,'')
    .replace(/^export\s+(?=(?:const|let|var|function|class)\s)/gm,'');
  if(/^\s*(?:import|export)\s/m.test(out))throw new Error('unhandled module syntax in '+rel);
  if(/\bimport\s*\(|\bimport\.meta\b/.test(out))
    throw new Error('dynamic import()/import.meta cannot work in the offline standalone file: '+rel);
  return out;
}

// Each module is wrapped in its own scope and only its exports are lifted
// into the shared scope. Plain concatenation broke the standalone file:
// modules reuse private top-level names (fail, isRecord, MEALS, quantity,
// validate), which is legal across ES modules but a SyntaxError in one
// script -- the tracked demo did not parse at all. Exported names, however,
// must stay unique across modules, exactly as imports would require.
function exportedNames(source,rel){
  const names=[...source.matchAll(
    /^export\s+(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm)].map(m=>m[1]);
  const declared=[...source.matchAll(/^export\s/gm)].length;
  if(names.length!==declared)
    throw new Error('unhandled export form in '+rel+' (only single-name declarations are bundled)');
  return names;
}
function wrapModule({rel,code,exports}){
  if(!exports.length)return '// ---- '+rel+' ----\n(()=>{\n'+code+'\n})();';
  return '// ---- '+rel+' ----\nconst {'+exports.join(',')+'}=(()=>{\n'+code
    +'\nreturn {'+exports.join(',')+'};\n})();';
}

const modules=[
  'src/engine.mjs',
  'src/fixtures.mjs',
  'src/catalog-data.mjs',
  'src/catalog-adapter.mjs',
  'src/share-list.mjs',
  'src/share-plan.mjs',
  'src/cost-breakdown.mjs',
  'src/budget-scenarios.mjs',
  'web/app.mjs',
];
const parts=await Promise.all(modules.map(async rel=>{
  const source=await read(rel);
  return {rel,code:stripModuleSyntax(source,rel),exports:exportedNames(source,rel)};
}));
const exportOwner=new Map();
for(const {rel,exports} of parts)for(const name of exports){
  if(exportOwner.has(name))
    throw new Error(`export "${name}" is declared by both ${exportOwner.get(name)} and ${rel}`);
  exportOwner.set(name,rel);
}
const bundle=parts.map(wrapModule).join('\n');
// Parse gate: a bundle that does not parse must never be written or pass
// --check. (Parsing only; nothing is executed, browser globals untouched.)
try{new vm.Script(bundle)}catch(e){throw new Error('bundled demo does not parse: '+e.message)}
if(/<\/script/i.test(bundle))throw new Error('bundle would break out of its script tag');

const [html,css]=await Promise.all([read('web/index.html'),read('web/style.css')]);
if(/<\/style/i.test(css))throw new Error('web/style.css would break out of its style tag');
if(/@import\b|url\(\s*['"]?(?:https?:)?\/\//i.test(css))
  throw new Error('web/style.css references an external resource; the standalone file must be self-contained');

// Each placeholder must occur exactly once, so a markup change fails here
// with a clear message instead of silently shipping a half-inlined file.
function assertOnce(source,needle,label){
  const count=source.split(needle).length-1;
  if(count!==1)throw new Error(`expected exactly one ${label} in web/index.html, found ${count}`);
}
// The standalone file must stay self-contained: the PWA manifest link and
// the service-worker registration only make sense served over http(s), so
// both are stripped here (registration is also protocol-guarded in the
// page itself, so file:// would never register even if this regressed).
assertOnce(html,'<link rel="manifest" href="./manifest.webmanifest">','manifest link');
assertOnce(html,'<link rel="stylesheet" href="./style.css">','stylesheet link');
assertOnce(html,'<script type="module" src="./app.mjs"></script>','app module script');
let standalone=html
  .replace('<link rel="manifest" href="./manifest.webmanifest">','')
  .replace(/<script id="kaffini-sw-register">[\s\S]*?<\/script>/,'')
  .replace('<link rel="stylesheet" href="./style.css">','<style>\n'+css+'\n</style>')
  // Function replacer: the bundle may contain $& / $' sequences that a
  // string replacement would interpret.
  .replace('<script type="module" src="./app.mjs"></script>',
    () => '<script type="module">\n'+bundle+'\n</script>');
if(standalone.includes('kaffini-sw-register'))
  throw new Error('service-worker registration script was not stripped');
if(/<link[^>]+rel="(?:stylesheet|manifest)"/.test(standalone)
  ||/<script[^>]+\bsrc=/.test(standalone)
  ||standalone.includes('./style.css')||standalone.includes('./app.mjs')
  ||standalone.includes('manifest.webmanifest')||standalone.includes('serviceWorker.register'))
  throw new Error('standalone demo still references external files');

const target=outPath?path.resolve(outPath):path.join(root,'meal-budget-demo.html');
const bytes=Buffer.byteLength(standalone,'utf8');
if(checkOnly){
  const current=await fs.readFile(target,'utf8').catch(()=>null);
  if(current!==standalone){
    console.error('meal-budget-demo.html has drifted from web/ + src/; run: npm run build:demo');
    process.exit(1);
  }
  console.log('meal-budget-demo.html is in sync with web/ + src/:',bytes,'bytes');
}else{
  const tmp=target+'.tmp';
  await fs.writeFile(tmp,standalone);
  await fs.rename(tmp,target);
  console.log(path.basename(target)+' regenerated:',bytes,'bytes');
}
