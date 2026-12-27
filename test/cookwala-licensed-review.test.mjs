import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {importRecord,SOURCE_COMMIT} from '../scripts/import-cookwala-review.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
const folder=new URL('../data/cookwala-licensed/',import.meta.url);
const read=n=>fs.readFileSync(new URL(n,folder));
const manifest=JSON.parse(read('manifest.json'));
const rows=manifest.shards.flatMap(s=>JSON.parse(read(s.name)));
const canonical=new Map(CATALOG.ingredients.map(i=>[i.id,i]));
const hash=b=>createHash('sha256').update(b).digest('hex');
const raw={id:'sample',license:'CC-BY-4.0',source:{collection:'archive',name:'Dr. Fatma Alkawokgy family archive, fifi.cooking',citation:'Family archive',url:'https://fifi.cooking/recipe/sample/'},verification:{level:'V0'},dish:{names:{ar:'اختبار',en:'Test'},course:'main'},yield:{servings:2},text:{ar:{legacySteps:['خطوة']},en:{legacySteps:['Step']}},ingredients:[{ref:'rice',ingredientId:'cw.ing.rice',qty:{value:0.25,unit:'kg'},display:{ar:'ربع كيلو',en:'0.25 kg'}}],equipment:[],safety:{allergens:{eu14:[], 'x-status':'none_found'}}};
const get=doc=>importRecord(doc,'a'.repeat(64),'archive',canonical);

test('384 actual CC BY sources, exact shard hashes and unique source ids',()=>{
 assert.equal(manifest.accepted,384);assert.deepEqual(manifest.counts,{archive:334,kids:50});assert.deepEqual(manifest.rejected,[]);assert.equal(rows.length,384);assert.equal(new Set(rows.map(r=>r.id)).size,384);
 for(const s of manifest.shards){const b=read(s.name);assert.equal(b.length,s.bytes);assert.equal(hash(b),s.sha256);assert.equal(JSON.parse(b).length,s.records)}
});
test('per-record provenance, exact two allowed collections, no offsite image or raw medical/price claim',()=>{
 for(const r of rows){assert.equal(r.provenance.license,'CC-BY-4.0');assert.equal(r.provenance.repositoryCommit,SOURCE_COMMIT);assert.match(r.provenance.sha256,/^[a-f0-9]{64}$/);assert.ok(r.provenance.author&&r.provenance.citation);assert.equal(new URL(r.provenance.sourceUrl).hostname,'fifi.cooking');assert.equal(r.price,null);assert.equal(r.nutrition,null);assert.equal(r.images,undefined);assert.equal(r.safety.actualLabelsRequired,true);assert.equal(r.safety.crossContactUnknown,true);assert.equal(r.safety.childrenAdultSupervision,r.sourceCollection==='kids');}
});
test('Arabic and English human-readable source steps present, safety status always review-only',()=>{
 for(const r of rows){assert.ok(r.sourceTitle.ar&&r.sourceTitle.en);assert.ok(r.steps.ar.length&&r.steps.en.length);assert.ok(r.ingredients.length);assert.equal(r.plannerEligible,false);assert.ok(r.plannerBlockers.includes('human_safety_and_slot_review_required'));}
 assert.equal(manifest.quantitativeCandidates,0);assert.equal(rows.filter(r=>r.plannerEligible).length,0);
});
test('nonlicensed, wrong source and impostor records rejected',()=>{
 for(const f of [r=>r.license='LicenseRef-source-credited',r=>r.license='MIT',r=>r.source.name='Other collection',r=>r.source.collection='abuhaty',r=>r.source.url='https://example.com/',r=>r.verification.level='V1',r=>r.text.ar.legacySteps=[]]){
  const r=structuredClone(raw);f(r);assert.throws(()=>get(r));
 }
});
test('same unit family only: kg->g exact but still unapproved',()=>{
 let r=get(raw);assert.deepEqual(r.ingredients[0].candidateCanonicalQuantity,{ingredient:'rice',amount:250,unit:'g'});assert.equal(r.plannerEligible,false);
 for(const [unit,value,expected] of [['cup',1,'unsupported_unit'],['pcs',1,'unit_family_mismatch'],['g',0,'unspecified_quantity']]){
  const doc=structuredClone(raw);doc.ingredients[0].qty={unit,value};r=get(doc);assert.equal(r.ingredients[0].candidateCanonicalQuantity,null);assert.ok(r.ingredients[0].blockers.includes(expected));
 }
});
test('unsupported form and fractional item count are never converted',()=>{
 const d=structuredClone(raw);d.ingredients[0].ref='whole_chicken';d.ingredients[0].qty={unit:'kg',value:1};let r=get(d);assert.equal(r.ingredients[0].candidateCanonicalQuantity,null);
 d.ingredients[0].ref='egg';d.ingredients[0].qty={unit:'pcs',value:0.5};r=get(d);assert.equal(r.ingredients[0].candidateCanonicalQuantity,null);assert.ok(r.ingredients[0].blockers.includes('fractional_count'));
});
test('original source quantities including unmeasured rows are preserved, not reinterpreted as zero cost',()=>{
 assert.equal(rows.flatMap(r=>r.ingredients).filter(i=>i.quantity.value===0).length,623);
 for(const i of rows.flatMap(r=>r.ingredients).filter(i=>i.quantity.value===0))assert.equal(i.candidateCanonicalQuantity,null);
 assert.deepEqual(manifest.courses,{bread:15,drink:14,dessert:123,main:146,salad:11,soup:5,side:51,snack:11,breakfast:8});
});
