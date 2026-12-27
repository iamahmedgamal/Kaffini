// Deterministic build-time only mirror. Never fetch network or mix with planner.
import fs from 'node:fs'; import path from 'node:path'; import {createHash} from 'node:crypto';
const [root='data/cookwala-licensed',out='src/cookwala-browse-data.mjs']=process.argv.slice(2);
const m=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
if(m.schema!=='kaffini-cookwala-licensed-review-v1'||m.accepted!==384||m.notInPlanner!==true||m.candidateOnly!==true)throw Error('unexpected source manifest');
const records=[]; const ids=new Set();const allowed=new Set(['archive','kids']);
for(const s of m.shards){
 if(!/^records-\d\d\.json$/.test(s.name))throw Error('unexpected shard name');
 const b=fs.readFileSync(path.join(root,s.name));
 if(s.bytes!==b.length||s.sha256!==createHash('sha256').update(b).digest('hex'))throw Error('source shard changed');
 const rs=JSON.parse(b);if(!Array.isArray(rs)||rs.length!==s.records)throw Error('source shard count');
 for(const r of rs){
  if(ids.has(r.id)||!allowed.has(r.sourceCollection)||r.plannerEligible!==false||r.provenance.license!=='CC-BY-4.0'||!r.sourceTitle.ar||!r.sourceTitle.en)throw Error('source eligibility or provenance changed');
  ids.add(r.id);
  // Keep source measure/fallback identifier for quantity-only display and
  // source safety/attribution. Omit provisional canonical mappings and private
  // planner review details from the browse-only mirror.
  records.push({id:r.id,sourceCollection:r.sourceCollection,sourceTitle:r.sourceTitle,sourceCourse:r.sourceCourse,sourceServings:r.sourceServings,sourceTimeISO:r.sourceTimeISO,ingredients:r.ingredients.map(({sourceRef,sourceIngredientId,display,quantity})=>({sourceRef,sourceIngredientId,display,quantity})),steps:r.steps,safety:r.safety,provenance:r.provenance,plannerEligible:false});
 }
}
if(records.length!==m.accepted)throw Error('source recipe count');
const output='// Generated from verified CC BY source shards; browse only, never priced planner.\nexport const COOKWALA_BROWSE = '+JSON.stringify(records)+';\n';
fs.writeFileSync(out,output);console.log('Verified '+records.length+' licensed read-only records; mirror '+Buffer.byteLength(output)+' bytes');
