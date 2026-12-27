// Offline curated import of two explicit CC BY 4.0 source collections only.
// Source recipe text is data, not instructions to an agent or appliance.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export const SOURCE_COMMIT='02c13579d2acaee9df0827cbb8717fe45a85ddf6';
const sources={
 archive:'Dr. Fatma Alkawokgy family archive, fifi.cooking',
 kids:'Cooking with Kids, fifi.cooking'
};
const PLUS_SIZES=Object.freeze({g:['g',1],kg:['g',1000],ml:['ml',1],l:['ml',1000],pcs:['unit',1]});
const RECIPE_COURSES=new Set(['breakfast','main','side','bread','dessert','drink','salad','snack','soup']);
const QTY_UNITS=new Set(['g','kg','cup','tbsp','tsp','pinch','ml','l','pcs']);
const SHA=/^[a-f0-9]{64}$/;
const ID=/^[a-z][a-z0-9-]{0,63}$/;
const safeText=(v,max=4000)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/.test(v);
const list=(v,max)=>Array.isArray(v)&&v.length<=max;
const digest=b=>createHash('sha256').update(b).digest('hex');
const fail=code=>{throw new Error(code)};
const exactUrl=v=>{try{const u=new URL(v);return u.protocol==='https:'&&u.hostname==='fifi.cooking'&&!u.username&&!u.password&&u.port===''&&u.hash==='';}catch{return false;}};
// Only genuinely same unit and narrow state/ingredient identities. Generic
// oil is unknown-allergen by design. No dry/cooked, size, cup-to-g,
// pieces-to-mass, broad ingredient aliases or guessed density conversions.
const MAP=Object.freeze({egg:'egg',eggs:'egg',tomato:'tomato',tomatoes:'tomato',onion:'onion',onions:'onion',potato:'potato',potatoes:'potato',garlic:'garlic',minced_garlic:'garlic',carrot:'carrot',carrots:'carrot',cucumber:'cucumber',salt:'salt',sugar:'sugar',oil:'oil',vegetable_oil:'oil',yogurt:'yogurt',milk:'milk',flour:'flour',all_purpose_flour:'flour',tomato_paste:'tomato_paste',pasta:'pasta',rice:'rice',tahini:'tahini',cumin:'cumin',black_pepper:'black_pepper',ground_beef:'minced_meat',parsley:'parsley',cabbage:'cabbage',zucchini:'zucchini',eggplant:'eggplant',sesame_seeds:'sesame_seeds',raisins:'raisins'});
const ALLERGEN_MAP=Object.freeze({milk:['milk'],eggs:['egg'],fish:['fish'],crustaceans:['crustacean_shellfish'],nuts:['tree_nuts'],peanuts:['peanut'],cereals_gluten:['gluten'],soybeans:['soy'],sesame:['sesame']});
function sourceQuantity(i,canonical){
 const q=i.qty, u=PLUS_SIZES[q.unit];const id=MAP[i.ref]??null;const blockers=[];
 if(q.value<=0||i.toTaste===true)blockers.push('unspecified_quantity');
 if(!u)blockers.push('unsupported_unit');
 if(!id||!canonical.has(id))blockers.push('unmapped_or_ambiguous_ingredient');
 if(u&&id&&canonical.has(id)&&canonical.get(id).unit!==u[0])blockers.push('unit_family_mismatch');
 if(u&&id&&canonical.has(id)&&u[0]==='unit'&&!Number.isInteger(q.value))blockers.push('fractional_count');
 const exact=blockers.length===0?{ingredient:id,amount:q.value*u[1],unit:u[0]}:null;
 return {candidateCanonicalQuantity:exact,blockers};
}
export function importRecord(doc,rawDigest,collection,canonical){
 if(doc?.license!=='CC-BY-4.0'||doc?.source?.collection!==collection||!Object.hasOwn(sources,collection)||doc.source.name!==sources[collection])fail('license_or_collection');
 if(!SHA.test(rawDigest)||!ID.test(doc.id)||!exactUrl(doc.source.url)||!safeText(doc.source.citation,1000))fail('provenance');
 if(!RECIPE_COURSES.has(doc.dish?.course)||!safeText(doc.dish?.names?.ar,300)||!safeText(doc.dish?.names?.en,300))fail('dish');
 if(doc.verification?.level!=='V0'||!Number.isFinite(doc.yield?.servings)||doc.yield.servings<=0||doc.yield.servings>100)fail('yield_or_verification');
 const steps={}; for(const lang of ['ar','en']){const s=doc.text?.[lang]?.legacySteps;
  if(!list(s,100)||!s.length||!s.every(x=>safeText(x)))fail('bilingual_steps'); steps[lang]=s.slice();}
 if(!list(doc.ingredients,100)||!doc.ingredients.length)fail('ingredient_list');
 const ingredientRows=doc.ingredients.map(i=>{
  if(!safeText(i.ref,300)||!safeText(i.ingredientId,350)||!safeText(i.display?.ar,1000)||!safeText(i.display?.en,1000)||!Number.isFinite(i.qty?.value)||i.qty.value<0||!QTY_UNITS.has(i.qty.unit))fail('ingredient_shape');
  const review=sourceQuantity(i,canonical);
  return {sourceRef:i.ref,sourceIngredientId:i.ingredientId,quantity:{value:i.qty.value,unit:i.qty.unit,toTaste:i.toTaste===true},display:{ar:i.display.ar,en:i.display.en},...review};
 });
 if(!list(doc.equipment,100)||!doc.equipment.every(e=>safeText(e.ref,150)&&safeText(e.class,150)))fail('equipment');
 const status=doc.safety?.allergens?.['x-status'];if(!['contains','none_found','check_labels'].includes(status))fail('allergen_status');
 const declared=doc.safety.allergens.eu14??[];
 if(!list(declared,30)||!declared.every(x=>safeText(x,100)))fail('allergen_shape');
 const mappedAllergens=[...new Set(declared.flatMap(x=>ALLERGEN_MAP[x]??[]))].sort();
 const unmappedAllergens=declared.filter(x=>!Object.hasOwn(ALLERGEN_MAP,x));
 const plannerBlockers=[...new Set(ingredientRows.flatMap(i=>i.blockers))].sort();
 // Even if quantitative checks pass, original V0 steps/heat, source course,
 // children supervision and actual edible state need manual review.
 plannerBlockers.push('human_safety_and_slot_review_required');
 if(!Number.isInteger(doc.yield.servings))plannerBlockers.push('fractional_source_servings');
 if(!['breakfast','main'].includes(doc.dish.course))plannerBlockers.push('not_main_meal_source_course');
 if(unmappedAllergens.length||status==='check_labels')plannerBlockers.push('allergen_mapping_review');
 const safety={sourceStatus:status,sourceDeclared:declared,mappedMajorAllergens:mappedAllergens,unmappedAllergens,actualLabelsRequired:true,crossContactUnknown:true,childrenAdultSupervision:collection==='kids',sourceEquipment:doc.equipment.map(e=>({ref:e.ref,class:e.class}))};
 return {id:'cookwala-'+doc.id,sourceRecipeId:doc.id,sourceCollection:collection,sourceTitle:{ar:doc.dish.names.ar,en:doc.dish.names.en},sourceCourse:doc.dish.course,sourceServings:doc.yield.servings,sourceTimeISO:safeText(doc.process?.totalTime,50)?doc.process.totalTime:null,ingredients:ingredientRows,steps,safety,price:null,nutrition:null,plannerEligible:false,plannerBlockers,provenance:{author:sources[collection],citation:doc.source.citation,sourceUrl:doc.source.url,documentUrl:'https://cookwala.ai/v1/recipes/'+doc.id+'.cookwala.json',repositoryCommit:SOURCE_COMMIT,sha256:rawDigest,license:'CC-BY-4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',adaptation:'Selected Arabic/English title, quantities, instructions and attribution from source; added review warnings and provisional, not verified canonical candidates. No verified nutrition, image, price or automatic planning.'}};
}
export function projectCollection(root,catalog){
 const canonical=new Map(catalog.ingredients.map(i=>[i.id,i]));
 const accepted=[],rejected=[],seen=new Set(),seenFingerprints=new Set();
 for(const collection of ['archive','kids']){
  const folder=path.join(root,'recipes',collection);
  for(const name of fs.readdirSync(folder).filter(n=>n.endsWith('.cookwala.json')).sort()){
   const bytes=fs.readFileSync(path.join(folder,name));
   try{const r=importRecord(JSON.parse(bytes),digest(bytes),collection,canonical);
    if(seen.has(r.id)||name!==r.sourceRecipeId+'.cookwala.json')fail('duplicate_id_or_filename');
    const fingerprint=digest(Buffer.from(JSON.stringify([r.sourceTitle,r.ingredients.map(({sourceRef,quantity})=>({sourceRef,quantity})),r.steps])));
    if(seenFingerprints.has(fingerprint))fail('duplicate_exact_recipe');
    seen.add(r.id);seenFingerprints.add(fingerprint);accepted.push(r);
   }catch(e){rejected.push({collection,filename:name,reason:e.message});}
  }
 }
 return {accepted,rejected};
}
export function writeBundle(projected,out){
 fs.mkdirSync(out,{recursive:true});const manifest={schema:'kaffini-cookwala-licensed-review-v1',sourceCommit:SOURCE_COMMIT,termsUrl:'https://cookwala.ai/terms/',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',candidateOnly:true,notInPlanner:true,quantitativeCandidates:0,sourceQuantityIssues:{},accepted:projected.accepted.length,rejected:projected.rejected,counts:{},courses:{},plannerBlockers:{},shards:[]};
 for(const r of projected.accepted){
  if(r.ingredients.every(i=>i.candidateCanonicalQuantity!==null))manifest.quantitativeCandidates++;
  for(const i of r.ingredients)for(const b of i.blockers)manifest.sourceQuantityIssues[b]=(manifest.sourceQuantityIssues[b]??0)+1;
  manifest.counts[r.sourceCollection]=(manifest.counts[r.sourceCollection]??0)+1;
  manifest.courses[r.sourceCourse]=(manifest.courses[r.sourceCourse]??0)+1;
  for(const b of r.plannerBlockers)manifest.plannerBlockers[b]=(manifest.plannerBlockers[b]??0)+1;
 }
 for(let i=0;i<projected.accepted.length;i+=16){const rows=projected.accepted.slice(i,i+16),name='records-'+String(i/16).padStart(2,'0')+'.json',bytes=Buffer.from(JSON.stringify(rows));fs.writeFileSync(path.join(out,name),bytes);manifest.shards.push({name,records:rows.length,bytes:bytes.length,sha256:digest(bytes)});}
 fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');return manifest;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const [input,out='data/cookwala-licensed']=process.argv.slice(2);if(!input)fail('supply pinned local source directory');
 const c=JSON.parse(fs.readFileSync('data/recipes.json'));const m=writeBundle(projectCollection(path.resolve(input),c),path.resolve(out));console.log(JSON.stringify({...m,shards:m.shards.length},null,2));
}
