import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {CATALOG} from '../src/catalog-data.mjs';
import {validateCatalog,catalogCandidates,RECIPE_PROVENANCE} from '../src/catalog-adapter.mjs';
const clone=()=>structuredClone(CATALOG);
const byId=id=>CATALOG.recipes.find(r=>r.id===id);
const invalidField=(catalog,code,field)=>assert.throws(()=>validateCatalog(catalog),
 e=>e.code==='catalog_invalid'&&e.issues.some(i=>i.code===code&&i.field===field),`${code}:${field}`);
const NEW=['white_bean_lemon_salad_bread','cheese_egg_tomato_skillet',
 'eggplant_okra_tomato_rice','carrot_red_lentil_rice'];
const ALL_EQUIPMENT=['stove','oven','fridge','food_thermometer'];

// Round 7 added 4 (32 -> 36); round 8 added 4 more (36 -> 40 recipes,
// 35 -> 39 mains, light stays 1, ingredients stay 33, existing only).
// Recipe-expansion lane then added 98 original drafts (60 -> 158 recipes,
// 59 -> 150 mains, 1 -> 8 light, 46 -> 82 ingredients). Counts current.
test('round7+8+expansion: 176 draft recipes (167 mains + 9 light) over 82 ingredients; mirror exact',()=>{
 const source=JSON.parse(fs.readFileSync(new URL('../data/recipes.json',import.meta.url)));
 assert.deepEqual(CATALOG,source);
 assert.equal(CATALOG.ingredients.length,82);
 assert.equal(CATALOG.recipes.length,176);
 assert.equal(CATALOG.recipes.filter(r=>r.recipeRole==='main').length,167);
 assert.equal(CATALOG.recipes.filter(r=>r.recipeRole==='light').length,9);
 assert.equal(validateCatalog(CATALOG),true);
 const ingredientIds=new Set(CATALOG.ingredients.map(i=>i.id));
 for(const id of NEW){
  const r=byId(id);
  assert.ok(r,id);
  assert.equal(r.recipeRole,'main',id);
  // Draft marking per existing convention: never kitchen-validated/priced.
  assert.equal(r.provenance,RECIPE_PROVENANCE,id);
  assert.equal(r.price,null,id);assert.equal(r.nutrition,null,id);
  assert.equal(r.leftoverDays,0,id);
  assert.equal(r.checkActualLabels,true,id);assert.equal(r.crossContactUnknown,true,id);
  assert.equal(r.containsFava,false,id);
  for(const item of r.items)assert.ok(ingredientIds.has(item.ingredient),`${id}:${item.ingredient}`);
 }
});

test('round7: new drafts close coverage gaps, not duplicates of existing plates',()=>{
 const mealCount=meal=>CATALOG.recipes.filter(r=>r.meals.includes(meal)).length;
 assert.equal(mealCount('breakfast'),57);
 assert.equal(mealCount('lunch'),117);
 assert.equal(mealCount('dinner'),169);
 // A no-equipment main that needs no unknown-allergen oil (14 such drafts now).
 assert.equal(CATALOG.recipes.filter(r=>r.equipment.length===0).length,14);
 assert.deepEqual(byId('white_bean_lemon_salad_bread').equipment,[]);
 assert.deepEqual(byId('white_bean_lemon_salad_bread').unknownAllergenIngredientIds,[]);
 // Every ingredient has a second use (lane C gave sugar a second use in
 // the sweet-potato bake; round 8 gave milk a main-course use).
 const uses=new Map(CATALOG.ingredients.map(i=>[i.id,0]));
 for(const r of CATALOG.recipes)for(const item of r.items)uses.set(item.ingredient,uses.get(item.ingredient)+1);
 for(const [id,count] of uses)
  assert.ok(count>=2,`${id} used ${count} times`);
 assert.equal(uses.get('cheese'),11);assert.equal(uses.get('milk'),12);assert.equal(uses.get('white_beans'),5);
 assert.equal(uses.get('eggplant'),9);assert.equal(uses.get('okra'),4);
 // Derived allergen fields of the new drafts, exactly.
 assert.deepEqual(byId('white_bean_lemon_salad_bread').knownAllergens,['gluten','wheat']);
 assert.deepEqual(byId('cheese_egg_tomato_skillet').knownAllergens,['egg','gluten','milk','wheat']);
 assert.deepEqual(byId('cheese_egg_tomato_skillet').unknownAllergenIngredientIds,['oil']);
 assert.deepEqual(byId('eggplant_okra_tomato_rice').knownAllergens,[]);
 assert.deepEqual(byId('carrot_red_lentil_rice').knownAllergens,[]);
 // All four are selectable mains with a full kitchen and no allergies,
 // and the oil-free salad stays eligible under a declared sesame allergy
 // while the cheese skillet is excluded for milk plus unknown oil.
 const plain=catalogCandidates(CATALOG,{equipment:ALL_EQUIPMENT,allergies:[],dislikes:[]});
 for(const id of NEW)assert.equal(plain.find(c=>c.recipe.id===id).eligible,true,id);
 const sesame=catalogCandidates(CATALOG,{equipment:[],allergies:['sesame'],dislikes:[]});
 assert.equal(sesame.find(c=>c.recipe.id==='white_bean_lemon_salad_bread').eligible,true);
 const milk=catalogCandidates(CATALOG,{equipment:ALL_EQUIPMENT,allergies:['milk'],dislikes:[]});
 const skillet=milk.find(c=>c.recipe.id==='cheese_egg_tomato_skillet');
 assert.equal(skillet.eligible,false);
 assert.ok(skillet.reasons.includes('declared_allergen')&&skillet.reasons.includes('unknown_allergen'));
 assert.deepEqual(skillet.known,['cheese']);assert.deepEqual(skillet.unknown,['oil']);
});

test('round7: every oven recipe states an oven temperature and every chicken recipe the 74°C check, both languages',()=>{
 for(const r of CATALOG.recipes){
  const temps=lang=>[...r.steps[lang].join(' ').matchAll(/(\d+(?:\.\d+)?)°C/g)].map(m=>m[1]);
  if(r.equipment.includes('oven'))
   for(const lang of ['ar','en'])
    assert.ok(temps(lang).some(t=>t!=='74'),`${r.id}:${lang} oven temperature`);
  if(r.items.some(i=>i.ingredient==='chicken'))
   for(const lang of ['ar','en'])
    assert.ok(temps(lang).includes('74'),`${r.id}:${lang} chicken 74°C`);
 }
 // The one inconsistency found in audit: this tray named no oven heat.
 assert.match(byId('oven_chicken_pasta_tomato').steps.ar.join(' '),/200°C/);
 assert.match(byId('oven_chicken_pasta_tomato').steps.en.join(' '),/200°C/);
});

test('round7 validation: dropping the chicken/oven temperature instruction is invalid data',()=>{
 for(const lang of ['ar','en']){
  const noChickenTemp=clone();
  const chicken=noChickenTemp.recipes.find(r=>r.id==='chicken_rice_onepot');
  chicken.steps[lang]=chicken.steps[lang].map(s=>s.replace('74°C',''));
  invalidField(noChickenTemp,'invalid_recipe','steps');
  const noOvenTemp=clone();
  const tray=noOvenTemp.recipes.find(r=>r.id==='oven_potato_peppers');
  tray.steps[lang]=tray.steps[lang].map(s=>s.replace('200°C',''));
  invalidField(noOvenTemp,'invalid_recipe','steps');
 }
 // 74 alone is the chicken check, never an oven temperature.
 const onlyChickenTemp=clone();
 const tray=onlyChickenTemp.recipes.find(r=>r.id==='chicken_potato_tray');
 tray.steps.ar=tray.steps.ar.map(s=>s.replace('200°C',''));
 tray.steps.en=tray.steps.en.map(s=>s.replace('200°C',''));
 invalidField(onlyChickenTemp,'invalid_recipe','steps');
});

test('round7 validation: steps are single-language, quantities whole, time at least a minute',()=>{
 const arabicInEnglish=clone();
 arabicInEnglish.recipes[0].steps.en[0]+=' فول';
 invalidField(arabicInEnglish,'invalid_recipe','steps');
 const latinInArabic=clone();
 latinInArabic.recipes[0].steps.ar[0]+=' fava';
 invalidField(latinInArabic,'invalid_recipe','steps');
 // ...but a temperature's °C unit in Arabic steps stays valid (shipped data).
 assert.equal(validateCatalog(clone()),true);
 const fractionalGrams=clone();
 fractionalGrams.recipes[0].items.find(i=>i.ingredient==='cumin').amount=0.5;
 assert.throws(()=>validateCatalog(fractionalGrams),
  e=>e.issues.some(i=>i.code==='invalid_quantity'&&i.ingredient==='cumin'));
 const zeroMinutes=clone();
 zeroMinutes.recipes[0].cookMinutesEstimate=0;
 invalidField(zeroMinutes,'invalid_recipe','cookMinutesEstimate');
});

test('round7 validation: allergen lists stay canonical even when derivation is skipped',()=>{
 // An unknown ingredient reference skips the derived cross-check (existing
 // per-recipe ineligibility), but a typo'd knownAllergens must not ride
 // through that gap as an unmatchable tag.
 const typo=clone();
 typo.recipes[0].items[0].ingredient='mystery_ingredient';
 typo.recipes[0].knownAllergens=['sesam'];
 invalidField(typo,'invalid_recipe','knownAllergens');
 const unsorted=clone();
 unsorted.recipes[0].knownAllergens=['wheat','fava','gluten'];
 invalidField(unsorted,'invalid_recipe','knownAllergens');
 // The unknown-allergen list may only name this recipe's own items.
 const stray=clone();
 stray.recipes[0].unknownAllergenIngredientIds=['oil','tuna'];
 invalidField(stray,'invalid_recipe','unknownAllergenIngredientIds');
});

test('round7 preferences: typo allergy/equipment fails closed, spelling variants still match',()=>{
 for(const preferences of [
  {equipment:ALL_EQUIPMENT,allergies:['sesam'],dislikes:[]},
  {equipment:ALL_EQUIPMENT,allergies:['peanuts'],dislikes:[]},
  {equipment:['stov'],allergies:[],dislikes:[]},
  {equipment:['microwave'],allergies:[],dislikes:[]},
 ])assert.throws(()=>catalogCandidates(CATALOG,preferences),
  e=>e.code==='invalid_catalog_preferences',JSON.stringify(preferences));
 // Normalised spellings of real vocabulary still work.
 const found=catalogCandidates(CATALOG,
  {equipment:['stove','food thermometer'],allergies:[' Sesame '],dislikes:[]});
 assert.ok(found.find(c=>c.recipe.id==='fava_tahini').reasons.includes('declared_allergen'));
 assert.ok(!found.find(c=>c.recipe.id==='chicken_rice_onepot').missingEquipment.includes('food_thermometer'));
 // Dislikes remain open ids: naming an ingredient outside this catalog is
 // a harmless preference, not malformed input.
 assert.doesNotThrow(()=>catalogCandidates(CATALOG,
  {equipment:ALL_EQUIPMENT,allergies:[],dislikes:['not_in_this_catalog']}));
});
