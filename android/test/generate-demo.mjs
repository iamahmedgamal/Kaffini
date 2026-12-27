import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]??'.'), out=path.resolve(process.argv[3]??'android/app/build/generated/demoAssets');
const pins={'src/engine.mjs':'7e31f681abfe2e6cc7eaca3db29aa4c76fc5456f','src/fixtures.mjs':'a0e049c828c9ccbb5ad08d158757fc6350a28055','data/recipes.json':'db9eed1ff6ede97478ff2dc60b4d7373bd6264d2'};
function blob(data){return createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex')}
for(const [name,sha] of Object.entries(pins)){const data=fs.readFileSync(path.join(root,name));assert.equal(blob(data),sha,'Review asset provenance drift: '+name)}
const {demoInput,INGREDIENTS,RECIPES}=await import(pathToFileURL(root+'/src/fixtures.mjs'));const {solveMealBudget}=await import(pathToFileURL(root+'/src/engine.mjs'));
const scenarios=[['base',{}],['gap',{budgetPiasters:100}],['unknown',{stores:[]}]].map(([id,overrides])=>{let input=demoInput(overrides);return {id,input,result:solveMealBudget(input)}});
const [a,b,c]=scenarios.map(x=>x.result);
assert.equal(a.status,'within_budget');assert.equal(a.minimumFeasiblePiasters,15800);assert.equal(a.best.plan.length,4);assert.equal(a.requestedSlots.length,4);assert.equal(b.status,'over_budget');assert.equal(b.budgetGapPiasters,15700);assert.equal(c.status,'no_priced_plan');assert.equal(c.minimumFeasiblePiasters,null);assert.equal(c.classification,'not_computable');
const catalog=JSON.parse(fs.readFileSync(root+'/data/recipes.json'));assert.equal(catalog.recipes.length,158);assert.equal(catalog.ingredients.length,82);assert.ok(catalog.recipes.every(x=>x.nutrition===null&&x.price===null&&x.leftoverDays===0));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'demo.json'),JSON.stringify({base:'c251b46c1323e9731a97bce8e7f4fb7b2abeee6d',dataMode:'synthetic_only',ingredients:INGREDIENTS,recipes:RECIPES,scenarios},null,2)+'\n');
fs.copyFileSync(root+'/data/recipes.json',path.join(out,'catalog.json'));console.log('PASS three current JS goldens + 158 exact catalog drafts; no retailer data included');
