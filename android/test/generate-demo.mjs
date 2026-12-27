import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]??'.'), out=path.resolve(process.argv[3]??'android/app/build/generated/demoAssets');
const pins={'src/engine.mjs':'b20668e01e121dbfc9d67cd676f6ab7ff8aac5f3','src/fixtures.mjs':'a0e049c828c9ccbb5ad08d158757fc6350a28055','data/recipes.json':'4ec6a416f0993c777d2629048210c3a86b726cf2'};
function blob(data){return createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex')}
for(const [name,sha] of Object.entries(pins)){const data=fs.readFileSync(path.join(root,name));assert.equal(blob(data),sha,'Review asset provenance drift: '+name)}
const {demoInput,INGREDIENTS,RECIPES}=await import(pathToFileURL(root+'/src/fixtures.mjs'));const {solveMealBudget}=await import(pathToFileURL(root+'/src/engine.mjs'));
const scenarios=[['base',{}],['gap',{budgetPiasters:100}],['unknown',{stores:[]}]].map(([id,overrides])=>{let input=demoInput(overrides);return {id,input,result:solveMealBudget(input)}});
const [a,b,c]=scenarios.map(x=>x.result);
assert.equal(a.status,'within_budget');assert.equal(a.minimumFeasiblePiasters,15800);assert.equal(a.best.plan.length,4);assert.equal(a.requestedSlots.length,4);assert.equal(b.status,'over_budget');assert.equal(b.budgetGapPiasters,15700);assert.equal(c.status,'no_priced_plan');assert.equal(c.minimumFeasiblePiasters,null);assert.equal(c.classification,'not_computable');
const catalog=JSON.parse(fs.readFileSync(root+'/data/recipes.json'));assert.equal(catalog.recipes.length,176);assert.equal(catalog.ingredients.length,82);assert.ok(catalog.recipes.every(x=>x.nutrition===null&&x.price===null&&x.leftoverDays===0));assert.equal(new Set(catalog.recipes.map(x=>x.id)).size,176);assert.equal(new Set(catalog.ingredients.map(x=>x.id)).size,82);
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'demo.json'),JSON.stringify({base:'c251b46c1323e9731a97bce8e7f4fb7b2abeee6d',dataMode:'synthetic_only',ingredients:INGREDIENTS,recipes:RECIPES,scenarios},null,2)+'\n');
fs.copyFileSync(root+'/data/recipes.json',path.join(out,'catalog.json'));console.log('PASS three current JS goldens + 176 exact original catalog drafts; no retailer data included');

// The separately licensed browse-only Cookwala data is intentionally NOT imported or packaged here.
// Canonical shared Web photo resources, not independently duplicated in source.
const photoDir=path.join(root,'web/photos'), photoManifest=path.join(photoDir,'manifest.json');
const target=path.join(out,'photos');
assert.ok(target.startsWith(out+path.sep));
fs.rmSync(target,{recursive:true,force:true});
fs.mkdirSync(target,{recursive:true});
if(fs.existsSync(photoManifest)){
 const p=JSON.parse(fs.readFileSync(photoManifest,'utf8'));assert.equal(p.schemaVersion,'kaffini-photography-1');assert.ok(Array.isArray(p.assets)&&p.assets.length<=100);
 const byId=new Map();for(const a of p.assets){assert.match(a.id,/^[a-z0-9-]+$/);assert.equal(a.file,'./photos/'+a.id+'.webp');assert.ok(!byId.has(a.id));assert.ok(a.author&&a.license&&a.sourcePage&&a.altAr&&a.altEn);
 if(a.sourceType==='project_generated_illustration'){
   assert.equal(a.kind,'device');assert.equal(a.author,'Kaffini project');assert.equal(a.licenseUrl,null);assert.equal(a.generatedSource?.file,'docs/brand/studio-appliance-sheet.png');assert.equal(a.generatedSource?.generated,true);
   assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root,a.generatedSource.file))).digest('hex'),a.generatedSource.sha256);
 }else assert.ok(a.licenseUrl);
 const bytes=fs.readFileSync(path.join(photoDir,a.id+'.webp'));assert.equal(createHash('sha256').update(bytes).digest('hex'),a.sha256);assert.equal(bytes.length,a.bytes);assert.ok(bytes.length>0&&bytes.length<=500000);assert.equal(bytes.subarray(0,4).toString(),'RIFF');assert.equal(bytes.subarray(8,12).toString(),'WEBP');
 fs.writeFileSync(path.join(target,a.id+'.webp'),bytes);byId.set(a.id,a);}
 for(const [id,photo] of Object.entries(p.maps.recipes??{})){assert.ok(catalog.recipes.some(r=>r.id===id));assert.equal(byId.get(photo)?.catalogMapping?.kind,'recipes');assert.equal(byId.get(photo)?.catalogMapping?.id,id);assert.equal(byId.get(photo)?.representativeImage,true);}
 for(const [id,photo] of Object.entries(p.maps.ingredients??{})){assert.ok(catalog.ingredients.some(r=>r.id===id));assert.equal(byId.get(photo)?.catalogMapping?.kind,'ingredients');assert.equal(byId.get(photo)?.catalogMapping?.id,id);}
 fs.writeFileSync(path.join(out,'photos.json'),JSON.stringify(p,null,2)+'\n');console.log('PASS exact canonical photos '+p.assets.length+' / recipe maps '+Object.keys(p.maps.recipes??{}).length);
}else{fs.writeFileSync(path.join(out,'photos.json'),JSON.stringify({schemaVersion:'kaffini-photography-1',maps:{recipes:{},ingredients:{}},assets:[]})+'\n');console.log('No canonical photo manifest: hide photos, no placeholder or network.');}
