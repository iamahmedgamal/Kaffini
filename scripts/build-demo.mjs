// Regenerates meal-budget-demo.html: the same demo as one self-contained
// offline file. Modules are concatenated in dependency order with their
// import/export syntax stripped; no bundler and no network involved.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=rel=>fs.readFile(path.join(root,rel),'utf8');

function stripModuleSyntax(source,rel){
  const out=source
    .replace(/^import\s[^;]*;\s*$/gm,'')
    .replace(/^export\s+(?=(?:const|let|var|function|class)\s)/gm,'');
  if(/^\s*(?:import|export)\s/m.test(out))throw new Error('unhandled module syntax in '+rel);
  return out;
}

const modules=[
  'src/engine.mjs',
  'src/fixtures.mjs',
  'src/catalog-data.mjs',
  'src/catalog-adapter.mjs',
  'src/share-list.mjs',
  'src/share-plan.mjs',
  'src/cost-breakdown.mjs',
  'web/app.mjs',
];
const bundle=(await Promise.all(modules.map(async rel=>
  '// ---- '+rel+' ----\n'+stripModuleSyntax(await read(rel),rel)))).join('\n');
if(bundle.includes('</script'))throw new Error('bundle would break out of its script tag');

const [html,css]=await Promise.all([read('web/index.html'),read('web/style.css')]);
const standalone=html
  .replace('<link rel="stylesheet" href="./style.css">','<style>\n'+css+'\n</style>')
  .replace('<script type="module" src="./app.mjs"></script>','<script type="module">\n'+bundle+'\n</script>');
if(standalone===html||standalone.includes('./style.css')||standalone.includes('./app.mjs'))
  throw new Error('standalone demo still references external files');
await fs.writeFile(path.join(root,'meal-budget-demo.html'),standalone);
console.log('meal-budget-demo.html regenerated:',standalone.length,'bytes');
