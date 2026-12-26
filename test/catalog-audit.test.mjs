import test from 'node:test';
import assert from 'node:assert/strict';
import {CATALOG} from '../src/catalog-data.mjs';
import {validateCatalog,CATALOG_DATA_MODE,CATALOG_SCHEMA_VERSION,RECIPE_PROVENANCE} from '../src/catalog-adapter.mjs';
const clone=()=>structuredClone(CATALOG);
const invalidField=(catalog,code,field)=>assert.throws(()=>validateCatalog(catalog),
 e=>e.code==='catalog_invalid'&&e.issues.some(i=>i.code===code&&i.field===field),`${code}:${field}`);

test('shipped catalog is draft-marked at every level, never kitchen-validated or priced',()=>{
 assert.equal(CATALOG.schemaVersion,CATALOG_SCHEMA_VERSION);
 assert.equal(CATALOG.dataMode,'original_draft_not_kitchen_validated');
 assert.equal(CATALOG_DATA_MODE,CATALOG.dataMode);
 for(const r of CATALOG.recipes){
  assert.equal(r.provenance,RECIPE_PROVENANCE,r.id);
  assert.match(r.provenance,/draft_not_kitchen_validated/);
  assert.equal(r.price,null,r.id);assert.equal(r.nutrition,null,r.id);
  assert.equal(r.leftoverDays,0,r.id);
  assert.equal(r.checkActualLabels,true,r.id);assert.equal(r.crossContactUnknown,true,r.id);
 }
});

test('draft/safety marking cannot be dropped, upgraded or relaxed by an edit',()=>{
 const mutations=[
  [c=>{delete c.dataMode},'invalid_catalog','dataMode'],
  [c=>{c.dataMode='kitchen_validated_real_prices'},'invalid_catalog','dataMode'],
  [c=>{delete c.schemaVersion},'invalid_catalog','schemaVersion'],
  [c=>{c.schemaVersion='kaffini-recipe-catalog-9.9'},'invalid_catalog','schemaVersion'],
  [c=>{c.language=['en']},'invalid_catalog','language'],
  [c=>{delete c.policy},'invalid_catalog','policy'],
  [c=>{delete c.policy.allergens},'invalid_catalog','policy.allergens'],
  [c=>{delete c.sources},'invalid_catalog','sources'],
  [c=>{delete c.sources.g6pd},'invalid_catalog','sources.g6pd'],
  [c=>{c.sources.allergens='https://example.com/allergies'},'invalid_catalog','sources.allergens'],
  [c=>{c.ingredients=[]},'invalid_catalog','ingredients'],
  [c=>{c.recipes=[]},'invalid_catalog','recipes'],
  [c=>{delete c.recipes[0].provenance},'invalid_recipe','provenance'],
  [c=>{c.recipes[0].provenance='chef_tested'},'invalid_recipe','provenance'],
  [c=>{delete c.recipes[0].price},'invalid_recipe','price'],
  [c=>{delete c.recipes[0].nutritionStatus},'invalid_recipe','nutritionStatus'],
  [c=>{delete c.recipes[0].checkActualLabels},'invalid_recipe','checkActualLabels'],
  [c=>{delete c.recipes[0].crossContactUnknown},'invalid_recipe','crossContactUnknown'],
  [c=>{delete c.recipes[0].cookMinutesEstimate},'invalid_recipe','cookMinutesEstimate'],
  [c=>{delete c.recipes[0].waterMl},'invalid_recipe','waterMl'],
  // 1 would switch on automatic leftover reuse in the engine.
  [c=>{c.recipes[0].leftoverDays=1},'invalid_recipe','leftoverDays'],
  [c=>{c.recipes[0].leftoverPolicy='auto_reuse'},'invalid_recipe','leftoverPolicy'],
  [c=>{delete c.recipes[0].steps},'invalid_recipe','steps'],
  [c=>{c.recipes[0].steps.ar=c.recipes[0].steps.en},'invalid_recipe','steps'],
  [c=>{c.recipes[0].steps.en=c.recipes[0].steps.ar},'invalid_recipe','steps'],
 ];
 for(const [mutate,code,field] of mutations){const c=clone();mutate(c);invalidField(c,code,field)}
});

test('closed vocabularies: typo allergen, equipment or state is invalid, not an unmatchable tag',()=>{
 const allergen=clone();allergen.ingredients.find(i=>i.id==='tahini').allergens=['sesam'];
 invalidField(allergen,'invalid_allergens',undefined);
 const equipment=clone();equipment.recipes[0].equipment=['stov'];
 invalidField(equipment,'invalid_recipe','equipment');
 const state=clone();state.ingredients[0].state='cooked';
 invalidField(state,'invalid_ingredient','state');
 const noState=clone();delete noState.ingredients[0].state;
 invalidField(noState,'invalid_ingredient','state');
 const noLabel=clone();delete noLabel.ingredients[0].packageLabelRequired;
 invalidField(noLabel,'invalid_ingredient','packageLabelRequired');
 // Unknown allergens without a required label check would be a silent pass.
 const unknownNoLabel=clone();unknownNoLabel.ingredients.find(i=>i.id==='oil').packageLabelRequired=false;
 invalidField(unknownNoLabel,'invalid_ingredient','packageLabelRequired');
});

test('allergen derivation: fava tag on any ingredient forces containsFava; chicken forces thermometer',()=>{
 const tagged=clone();tagged.ingredients.find(i=>i.id==='chickpeas').allergens=['fava'];
 for(const r of tagged.recipes)if(r.items.some(i=>i.ingredient==='chickpeas'))
  r.knownAllergens=[...new Set([...r.knownAllergens,'fava'])].sort();
 assert.throws(()=>validateCatalog(tagged),
  e=>e.issues.some(i=>i.code==='allergen_derived_mismatch'&&i.field==='containsFava'&&i.expected===true));
 for(const r of tagged.recipes)if(r.items.some(i=>i.ingredient==='chickpeas'))r.containsFava=true;
 assert.equal(validateCatalog(tagged),true);
 const noThermometer=clone();
 const chicken=noThermometer.recipes.find(r=>r.id==='chicken_rice_onepot');
 chicken.equipment=chicken.equipment.filter(x=>x!=='food_thermometer');
 invalidField(noThermometer,'invalid_recipe','equipment');
});

test('names are single-language and folded duplicates collide',()=>{
 const mixedAr=clone();mixedAr.ingredients[0].ar='فول fava';
 invalidField(mixedAr,'invalid_ingredient','ar');
 const mixedEn=clone();mixedEn.recipes[0].en='Fava فول';
 invalidField(mixedEn,'invalid_recipe','en');
 // ة/ه and punctuation variants of one name are one name.
 const folded=clone();folded.ingredients.find(i=>i.id==='tomato').ar='جبنه بيضا ساده';
 invalidField(folded,'duplicate_ingredient_name','ar');
 const punctuated=clone();punctuated.recipes[1].en=punctuated.recipes[0].en+'!';
 invalidField(punctuated,'duplicate_recipe_name','en');
});

test('countable items come in whole units',()=>{
 const halfEgg=clone();
 halfEgg.recipes.find(r=>r.id==='shakshuka_pan').items.find(i=>i.ingredient==='egg').amount=0.5;
 assert.throws(()=>validateCatalog(halfEgg),
  e=>e.issues.some(i=>i.code==='invalid_quantity'&&i.ingredient==='egg'));
});

test('shipped names: unknown oil is named unknown; EN keeps what AR promises',()=>{
 const oil=CATALOG.ingredients.find(i=>i.id==='oil');
 assert.equal(oil.allergens,null);
 assert.match(oil.en,/not specified/);assert.match(oil.ar,/غير محدد/);
 const en=id=>CATALOG.recipes.find(r=>r.id===id).en;
 assert.equal(en('fava_lemon_plate'),'Fava beans with lemon and tomato');
 assert.equal(en('fava_tahini'),'Fava with tahini and bread');
 assert.equal(en('cheese_cucumber'),'White cheese, cucumber and bread');
 assert.equal(en('chickpea_stew'),'Chickpea tomato stew with bread');
 assert.equal(en('baladi_flatbread_yogurt'),'Skillet flatbread with yogurt and cucumber');
 assert.equal(en('milk_rice_pudding'),'Home-style rice pudding');
 for(const x of [...CATALOG.ingredients,...CATALOG.recipes]){
  assert.doesNotMatch(x.ar,/[A-Za-z]/,x.id);
  assert.doesNotMatch(x.en,/\p{Script=Arabic}/u,x.id);
 }
});

test('steps mention the oil, salt, cumin and water the items/waterMl count',()=>{
 const mention={oil:[/زيت/,/oil/i],salt:[/ملح/,/salt/i],cumin:[/كمون/,/cumin/i],water:[/ميه|ماء/,/water/i]};
 for(const r of CATALOG.recipes){
  const ar=r.steps.ar.join(' '),en=r.steps.en.join(' ');
  for(const key of ['oil','salt','cumin'])
   if(r.items.some(i=>i.ingredient===key))
    assert.ok(mention[key][0].test(ar)&&mention[key][1].test(en),`${r.id}:${key}`);
  if(r.waterMl>0)assert.ok(mention.water[0].test(ar)&&mention.water[1].test(en),`${r.id}:water`);
  if(r.waterMl===0)assert.ok(!mention.water[0].test(ar)&&!mention.water[1].test(en),`${r.id}:water0`);
 }
});
