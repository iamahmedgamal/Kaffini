import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {CATALOG} from '../src/catalog-data.mjs';
import {catalogCandidates,catalogScope,applyCatalogScope,validateCatalog,MAX_CANDIDATES} from '../src/catalog-adapter.mjs';
import {solveMealBudget} from '../src/engine.mjs';
import {demoInput} from '../src/fixtures.mjs';
const source=JSON.parse(fs.readFileSync(new URL('../data/recipes.json',import.meta.url)));
const fixtures=JSON.parse(fs.readFileSync(new URL('../data/synthetic-fixtures.json',import.meta.url)));
const equipment=['stove','oven','fridge','food_thermometer'];
const slot=(meal,date='2026-12-26')=>({date,meal});
const prefs={equipment,allergies:[],dislikes:[]};
const find=(c,id)=>c.find(x=>x.recipe.id===id);
test('JS mirror exact original 158 recipe/82 ingredient JSON; 150 mains and 8 light; no price/nutrition/yield claims',()=>{
 assert.deepEqual(CATALOG,source);assert.equal(CATALOG.ingredients.length,82);assert.equal(CATALOG.recipes.length,158);
 assert.equal(CATALOG.recipes.filter(x=>x.recipeRole==='main').length,150);assert.equal(CATALOG.recipes.filter(x=>x.recipeRole==='light').length,8);
 for(const r of CATALOG.recipes){assert.equal(r.price,null);assert.equal(r.nutrition,null);assert.equal(r.leftoverDays,0);assert.ok(r.checkActualLabels&&r.crossContactUnknown)}
});
test('exact explicit 12 accepted, 13 rejected without truncation or silently selecting recipes',()=>{
 const ids=CATALOG.recipes.filter(x=>x.recipeRole==='main').slice(0,12).map(x=>x.id);
 const base=demoInput({slots:[slot('breakfast'),slot('lunch')],equipment});const r=applyCatalogScope(base,CATALOG,ids);
 assert.equal(MAX_CANDIDATES,12);assert.deepEqual(r.model.recipes.map(x=>x.id),ids);assert.equal(r.scope.count,12);assert.equal(r.scope.mainCount,150);
 const too=[...ids,CATALOG.recipes.filter(x=>x.recipeRole==='main')[12].id];assert.throws(()=>applyCatalogScope(base,CATALOG,too),e=>e.code==='catalog_scope_invalid'&&e.report.count===13);
 assert.throws(()=>applyCatalogScope(base,CATALOG,[]),/catalog_scope_invalid/);
});
test('light recipe cannot fulfill main, unknown/duplicate IDs rejected not silently discarded',()=>{
 const base=demoInput({slots:[slot('breakfast')],equipment});
 for(const ids of [['milk_rice_pudding'],['cheese_cucumber','bogus'],['cheese_cucumber','cheese_cucumber']])assert.throws(()=>applyCatalogScope(base,CATALOG,ids),/catalog_scope_invalid/);
 assert.ok(find(catalogCandidates(CATALOG,prefs),'milk_rice_pudding').reasons.includes('light_not_full_meal'));
});
test('missing equipment, fava ingredient exclusion, declared allergy and unknown oil checks',()=>{
 const c=catalogCandidates(CATALOG,{equipment:['stove'],allergies:['sesame'],dislikes:['fava']});
 assert.ok(find(c,'chicken_rice_onepot').missingEquipment.includes('food_thermometer'));
 assert.ok(find(c,'oven_potato_peppers').reasons.includes('missing_equipment'));
 assert.ok(find(c,'fava_tahini').reasons.includes('disliked_ingredient'));
 assert.ok(find(c,'fava_tahini').reasons.includes('declared_allergen'));
 assert.ok(find(c,'shakshuka_pan').reasons.includes('unknown_allergen'));assert.ok(find(c,'shakshuka_pan').unknown.includes('oil'));
 assert.ok(find(c,'boiled_eggs_salad').eligible);
 const fish=catalogCandidates(CATALOG,{equipment,allergies:['fish']});assert.ok(find(fish,'tuna_pasta_tomato').known.includes('tuna'));
});
test('uncovered requested meals reported individually; no meal-count change',()=>{
 const slots=[slot('breakfast'),slot('lunch'),slot('lunch','2026-12-27')];
 const s=catalogScope(CATALOG,['cheese_cucumber'],prefs,slots);assert.equal(s.ok,false);assert.deepEqual(s.uncovered,slots.slice(1));
 assert.throws(()=>applyCatalogScope(demoInput({slots,equipment}),CATALOG,['cheese_cucumber']),e=>e.report.uncovered.length===2);
});
test('expanded mode never mixes old synthetic price catalog; all requested slots and restrictions retained, no priced result or pantry-only zero when fully covered',()=>{
 const slots=[slot('breakfast'),slot('lunch')],base=demoInput({slots,equipment,allergies:[],dislikes:[],people:3,budgetPiasters:20000});
 const r=applyCatalogScope(base,CATALOG,['cheese_cucumber','lentil_rice_onions']);assert.deepEqual(r.model.stores,[]);assert.equal(r.model.allowTwoStores,false);assert.deepEqual(r.model.slots,slots);assert.equal(r.model.people,3);assert.equal(r.model.budgetPiasters,20000);assert.deepEqual(r.model.pantry,base.pantry);
 const unpriced=solveMealBudget(r.model);assert.equal(unpriced.classification,'not_computable');assert.equal(unpriced.minimumFeasiblePiasters,null);assert.equal(unpriced.requestedSlots.length,2);
 const chosen=CATALOG.recipes.find(x=>x.id==='cheese_cucumber');
 const fully=applyCatalogScope(demoInput({people:2,budgetPiasters:0,slots:[slot('breakfast')],equipment,pantry:chosen.items.map(x=>({...x,expiresOn:'2026-12-26'}))}),CATALOG,[chosen.id]);
 const zero=solveMealBudget(fully.model);assert.equal(zero.minimumFeasiblePiasters,0);assert.equal(zero.best.carts.length,0);assert.equal(zero.best.plan.length,1);
});
for(const f of fixtures.cases)test('independent original synthetic fixture: '+f.name,()=>{
 assert.equal(fixtures.dataMode,'synthetic_only_no_market_prices');const actual=solveMealBudget(f.model);
 for(const [key,value] of Object.entries(f.expected))assert.deepEqual(actual[key],value);
 if(f.name==='no auto reuse second day')assert.ok(actual.best.plan.every(p=>p.reusedServings===0));
});
const clone=()=>structuredClone(CATALOG);
const invalid=(catalog,code,id)=>assert.throws(()=>validateCatalog(catalog),e=>e.code==='catalog_invalid'&&e.issues.some(i=>i.code===code&&(id===undefined||i.id===id)));
test('shipped catalog validates; no orphan ingredients; parsley used, unspecified spice_mix removed everywhere in catalog data',()=>{
 assert.equal(validateCatalog(CATALOG),true);
 const used=new Set(CATALOG.recipes.flatMap(r=>r.items.map(i=>i.ingredient)));
 assert.deepEqual(CATALOG.ingredients.filter(i=>!used.has(i.id)),[]);
 assert.equal(CATALOG.ingredients.some(i=>i.id==='spice_mix'),false);
 assert.deepEqual(CATALOG.recipes.find(r=>r.id==='boiled_eggs_salad').items.find(i=>i.ingredient==='parsley'),{ingredient:'parsley',amount:20,unit:'g'});
 for(const f of fixtures.cases){
  assert.equal(f.model.ingredients.some(i=>i.id==='spice_mix'),false);
  assert.ok(f.model.stores.every(s=>s.id==='synthetic_only'));
 }
 assert.equal(fixtures.dataMode,'synthetic_only_no_market_prices');
});
test('duplicate ingredient/recipe/item ids throw one stable catalog_invalid error, never last-wins',()=>{
 const dupIngredient=clone();dupIngredient.ingredients.push({...dupIngredient.ingredients[0],en:'Shadow fava'});
 assert.throws(()=>catalogCandidates(dupIngredient,prefs),e=>e.code==='catalog_invalid'&&e.message==='catalog_invalid:duplicate_ingredient_id:fava'&&e.issues.length===1);
 const dupRecipe=clone();dupRecipe.recipes.push(structuredClone(dupRecipe.recipes[0]));
 invalid(dupRecipe,'duplicate_recipe_id','fava_lemon_plate');
 const dupItem=clone();const recipe=dupItem.recipes.find(r=>r.id==='cheese_cucumber');recipe.items.push({...recipe.items[0]});
 invalid(dupItem,'duplicate_recipe_item','cheese_cucumber');
 // Same malformed input, same error: stable across calls.
 const messages=new Set();for(let n=0;n<3;n++){try{validateCatalog(dupIngredient)}catch(e){messages.add(e.message+JSON.stringify(e.issues))}}
 assert.equal(messages.size,1);
});
test('servings must be a positive integer and quantities finite numbers above zero',()=>{
 for(const servings of [0,-1,1.5,'2',null,undefined,NaN]){
  const c=clone();c.recipes[0].servings=servings;invalid(c,'invalid_servings',c.recipes[0].id);
 }
 for(const amount of [0,-5,'400',null,undefined,NaN,Infinity]){
  const c=clone();c.recipes[0].items[0].amount=amount;invalid(c,'invalid_quantity',c.recipes[0].id);
 }
 const empty=clone();empty.recipes[0].items=[];invalid(empty,'invalid_items',empty.recipes[0].id);
});
test('allergen derived fields cross-checked against ingredients actually used',()=>{
 const dropped=clone();const tahini=dropped.recipes.find(r=>r.id==='fava_tahini');
 tahini.knownAllergens=tahini.knownAllergens.filter(a=>a!=='sesame');
 assert.throws(()=>validateCatalog(dropped),e=>e.code==='catalog_invalid'&&e.issues.some(i=>i.code==='allergen_derived_mismatch'&&i.field==='knownAllergens'&&i.expected.includes('sesame')));
 const hiddenUnknown=clone();hiddenUnknown.recipes.find(r=>r.id==='shakshuka_pan').unknownAllergenIngredientIds=[];
 assert.throws(()=>validateCatalog(hiddenUnknown),e=>e.issues.some(i=>i.code==='allergen_derived_mismatch'&&i.field==='unknownAllergenIngredientIds'&&i.expected.includes('oil')));
 const favaFlag=clone();favaFlag.recipes.find(r=>r.id==='fava_lemon_plate').containsFava=false;
 assert.throws(()=>validateCatalog(favaFlag),e=>e.issues.some(i=>i.code==='allergen_derived_mismatch'&&i.field==='containsFava'&&i.expected===true));
 const invented=clone();invented.recipes.find(r=>r.id==='cheese_cucumber').knownAllergens.push('peanut');
 invalid(invented,'allergen_derived_mismatch','cheese_cucumber');
 // Changing an ingredient's allergens without updating recipes is caught too.
 const relabelled=clone();relabelled.ingredients.find(i=>i.id==='tahini').allergens=[];
 invalid(relabelled,'allergen_derived_mismatch');
});
test('unknown ingredient reference stays per-recipe ineligible, not a catalog throw',()=>{
 const c=clone();c.recipes.find(r=>r.id==='cheese_cucumber').items.push({ingredient:'mystery',amount:10,unit:'g'});
 assert.equal(validateCatalog(c),true);
 assert.ok(find(catalogCandidates(c,prefs),'cheese_cucumber').reasons.includes('invalid_ingredient'));
});
import {INGREDIENTS as FIXTURE_INGREDIENTS,RECIPES as FIXTURE_RECIPES} from '../src/fixtures.mjs';
const invalidField=(catalog,code,field)=>assert.throws(()=>validateCatalog(catalog),e=>e.code==='catalog_invalid'&&e.issues.some(i=>i.code===code&&i.field===field),`${code}:${field}`);
const throwsCode=(fn,code)=>assert.throws(fn,e=>e.code===code&&e.message===code,code);
test('unknown fields and prototype-pollution keys are rejected at every catalog level',()=>{
 const top=clone();top.evil=1;invalidField(top,'unknown_field','evil');
 const ingredient=clone();ingredient.ingredients[0].evil=1;invalidField(ingredient,'unknown_field','evil');
 const recipe=clone();recipe.recipes[0].evil=1;invalidField(recipe,'unknown_field','evil');
 const itemExtra=clone();itemExtra.recipes[0].items[0].evil=1;invalidField(itemExtra,'unknown_field','evil');
 const steps=clone();steps.recipes[0].steps.fr=[];invalidField(steps,'unknown_field','fr');
 const policy=clone();policy.policy.evil='x';invalidField(policy,'unknown_field','evil');
 const pollutedRecipe=clone();pollutedRecipe.recipes[0]={...pollutedRecipe.recipes[0],...JSON.parse('{"__proto__":{"polluted":1}}')};
 invalidField(pollutedRecipe,'forbidden_key','__proto__');
 const pollutedIngredient=clone();pollutedIngredient.ingredients[0]={...pollutedIngredient.ingredients[0],...JSON.parse('{"constructor":{"polluted":1}}')};
 invalidField(pollutedIngredient,'forbidden_key','constructor');
 const pollutedTop={...clone(),...JSON.parse('{"prototype":{"polluted":1}}')};
 invalidField(pollutedTop,'forbidden_key','prototype');
 assert.equal({}.polluted,undefined);assert.equal(Object.prototype.polluted,undefined);
 const arrayExtra=clone();arrayExtra.ingredients.extra=1;invalidField(arrayExtra,'unknown_field','ingredients');
 const symbolKey=clone();symbolKey.recipes[0][Symbol('evil')]=1;invalidField(symbolKey,'unknown_field','symbol');
});
test('reserved and malformed ids are rejected for ingredients, recipes, items and allergens',()=>{
 for(const id of ['constructor','prototype','__proto__','Fava','a b','-x','x'.repeat(41),123,null]){
  const c=clone();c.ingredients[0].id=id;invalid(c,'invalid_ingredient_id');
  const r=clone();r.recipes[0].id=id;invalid(r,'invalid_recipe_id');
 }
 const allergen=clone();allergen.ingredients[0].allergens=['constructor'];invalid(allergen,'invalid_allergens','fava');
 const itemId=clone();itemId.recipes[0].items[0].ingredient='Bad Id';invalidField(itemId,'invalid_item','ingredient');
});
test('duplicate Arabic and English names are rejected after normalization, per collection',()=>{
 const enIngredient=clone();enIngredient.ingredients[1].en=enIngredient.ingredients[0].en.toUpperCase().replace(' ','  ');
 invalidField(enIngredient,'duplicate_ingredient_name','en');
 const arIngredient=clone();const ar=arIngredient.ingredients[0].ar;
 arIngredient.ingredients[1].ar=ar[0]+'\u0640\u064b'+ar.slice(1);
 invalidField(arIngredient,'duplicate_ingredient_name','ar');
 const enRecipe=clone();enRecipe.recipes[1].en=enRecipe.recipes[0].en.toUpperCase().replace(' ','  ');
 invalidField(enRecipe,'duplicate_recipe_name','en');
 const arRecipe=clone();const recipeAr=arRecipe.recipes[0].ar;
 arRecipe.recipes[1].ar=recipeAr[0]+'\u0640'+recipeAr.slice(1);
 invalidField(arRecipe,'duplicate_recipe_name','ar');
 // Same name across collections is not a duplicate: shipped catalog still validates.
 assert.equal(validateCatalog(CATALOG),true);
});
test('ingredient and recipe field types, enums and ranges are enforced',()=>{
 const mutations=[
  [c=>{c.ingredients[0].unit='kg'},'invalid_ingredient','unit'],
  [c=>{delete c.ingredients[0].unit},'invalid_ingredient','unit'],
  [c=>{c.ingredients[0].ar=''},'invalid_ingredient','ar'],
  [c=>{c.ingredients[0].ar='Tomatoes'},'invalid_ingredient','ar'],
  [c=>{c.ingredients[0].en='طماطم'},'invalid_ingredient','en'],
  [c=>{c.ingredients[0].ar='ف'.repeat(121)},'invalid_ingredient','ar'],
  [c=>{c.ingredients[0].en='Fava\u202e beans'},'invalid_ingredient','en'],
  [c=>{c.ingredients[0].state='Bad State'},'invalid_ingredient','state'],
  [c=>{c.ingredients[0].packageLabelRequired='yes'},'invalid_ingredient','packageLabelRequired'],
  [c=>{c.recipes[0].recipeRole='side'},'invalid_recipe','recipeRole'],
  [c=>{delete c.recipes[0].recipeRole},'invalid_recipe','recipeRole'],
  [c=>{c.recipes[0].meals=[]},'invalid_recipe','meals'],
  [c=>{c.recipes[0].meals=['brunch']},'invalid_recipe','meals'],
  [c=>{c.recipes[0].meals=['lunch','lunch']},'invalid_recipe','meals'],
  [c=>{c.recipes[0].meals='lunch'},'invalid_recipe','meals'],
  [c=>{c.recipes[0].equipment=['stove','stove']},'invalid_recipe','equipment'],
  [c=>{c.recipes[0].equipment=[123]},'invalid_recipe','equipment'],
  [c=>{c.recipes[0].equipment=Array.from({length:17},(_,i)=>'tool_'+i)},'invalid_recipe','equipment'],
  [c=>{c.recipes[0].cookMinutesEstimate=1441},'invalid_recipe','cookMinutesEstimate'],
  [c=>{c.recipes[0].cookMinutesEstimate=1.5},'invalid_recipe','cookMinutesEstimate'],
  [c=>{c.recipes[0].waterMl=-1},'invalid_recipe','waterMl'],
  [c=>{c.recipes[0].waterMl=100001},'invalid_recipe','waterMl'],
  [c=>{c.recipes[0].leftoverDays=2},'invalid_recipe','leftoverDays'],
  [c=>{c.recipes[0].price=100},'invalid_recipe','price'],
  [c=>{c.recipes[0].nutrition={kcal:1}},'invalid_recipe','nutrition'],
  [c=>{c.recipes[0].priceStatus='real'},'invalid_recipe','priceStatus'],
  [c=>{c.recipes[0].nutritionStatus='estimated'},'invalid_recipe','nutritionStatus'],
  [c=>{c.recipes[0].checkActualLabels=false},'invalid_recipe','checkActualLabels'],
  [c=>{c.recipes[0].crossContactUnknown=false},'invalid_recipe','crossContactUnknown'],
  [c=>{c.recipes[0].knownAllergens='milk'},'invalid_recipe','knownAllergens'],
  [c=>{c.recipes[0].containsFava='yes'},'invalid_recipe','containsFava'],
  [c=>{c.recipes[0].steps.en.pop()},'invalid_recipe','steps'],
  [c=>{c.recipes[0].steps.ar[0]=''},'invalid_recipe','steps'],
  [c=>{delete c.recipes[0].steps.en},'invalid_recipe','steps'],
  [c=>{c.recipes[0].items[0].unit='kg'},'invalid_item','unit'],
  [c=>{c.schemaVersion=123},'invalid_catalog','schemaVersion'],
  [c=>{c.dataMode='Real Prices'},'invalid_catalog','dataMode'],
  [c=>{c.language=['fr']},'invalid_catalog','language'],
  [c=>{c.policy.price=123},'invalid_catalog','policy.price'],
  [c=>{c.sources.allergens='http://example.com'},'invalid_catalog','sources.allergens'],
  [c=>{c.sources.allergens='javascript:alert(1)'},'invalid_catalog','sources.allergens'],
 ];
 for(const [mutate,code,field] of mutations){const c=clone();mutate(c);invalidField(c,code,field)}
 const servings=clone();servings.recipes[0].servings=13;invalid(servings,'invalid_servings',servings.recipes[0].id);
 const amount=clone();amount.recipes[0].items[0].amount=1_000_001;invalid(amount,'invalid_quantity',amount.recipes[0].id);
 const allergens=clone();allergens.ingredients[0].allergens=['milk','milk'];invalid(allergens,'invalid_allergens','fava');
 const manyAllergens=clone();manyAllergens.ingredients[0].allergens=Array.from({length:33},(_,i)=>'allergen_'+i);
 invalid(manyAllergens,'invalid_allergens','fava');
 const nullItem=clone();nullItem.recipes[0].items[0]=null;invalid(nullItem,'invalid_item',nullItem.recipes[0].id);
 const manyItems=clone();manyItems.recipes[0].items=Array.from({length:51},()=>({...manyItems.recipes[0].items[0]}));
 invalid(manyItems,'invalid_items',manyItems.recipes[0].id);
});
test('huge catalogs are bounded and the issue list is capped deterministically',()=>{
 const manyIngredients=clone();
 manyIngredients.ingredients=Array.from({length:501},(_,i)=>({id:'ingredient_'+i,ar:'مكون '+i,en:'Ingredient '+i,unit:'g',allergens:[],state:'dry',packageLabelRequired:false}));
 assert.throws(()=>validateCatalog(manyIngredients),e=>e.code==='catalog_invalid'&&e.issues.length===1&&e.issues[0].code==='catalog_too_large'&&e.issues[0].field==='ingredients');
 const manyRecipes=clone();
 manyRecipes.recipes=Array.from({length:501},(_,i)=>({...structuredClone(manyRecipes.recipes[0]),id:'recipe_'+i,ar:'وصفة '+i,en:'Recipe '+i}));
 assert.throws(()=>validateCatalog(manyRecipes),e=>e.issues.length===1&&e.issues[0].code==='catalog_too_large'&&e.issues[0].field==='recipes');
 const manyIssues=clone();
 manyIssues.recipes=Array.from({length:150},(_,i)=>({...structuredClone(manyIssues.recipes[0]),id:'recipe_'+i,ar:'وصفة '+i,en:'Recipe '+i,servings:0}));
 assert.throws(()=>validateCatalog(manyIssues),e=>e.issues.length===101&&e.issues.at(-1).code==='issues_truncated');
 const hugeName=clone();hugeName.ingredients[0].ar='ف'.repeat(100_000);invalidField(hugeName,'invalid_ingredient','ar');
});
test('non-plain, inherited, accessor and sparse catalog data never counts as valid data',()=>{
 for(const bad of [null,undefined,42,'catalog',[],{ingredients:{},recipes:[]}])invalid(bad,'invalid_catalog');
 const arrayIngredient=clone();arrayIngredient.ingredients[0]=[];invalid(arrayIngredient,'invalid_ingredient_id');
 const dateRecipe=clone();dateRecipe.recipes[0]=new Date(0);invalid(dateRecipe,'invalid_recipe_id');
 const sparse=clone();delete sparse.ingredients[0];invalid(sparse,'invalid_ingredient_id');
 const inherited=Object.create({ingredients:CATALOG.ingredients,recipes:CATALOG.recipes});
 invalid(inherited,'invalid_catalog');
 const throwing={};Object.defineProperty(throwing,'ingredients',{enumerable:true,get(){throw new Error('boom')}});
 // The accessor is reported without ever invoking its getter.
 assert.throws(()=>validateCatalog(throwing),e=>e.code==='catalog_invalid'&&e.issues.some(i=>i.code==='invalid_field'&&i.field==='ingredients'));
 const accessor=clone();Object.defineProperty(accessor.recipes[0],'servings',{enumerable:true,get(){return 2}});
 invalidField(accessor,'invalid_field','servings');
 // A polluted Object.prototype must not supply required fields.
 const noPrice=clone();for(const r of noPrice.recipes)delete r.price;
 Object.prototype.price=null;
 try{invalidField(noPrice,'invalid_recipe','price')}finally{delete Object.prototype.price}
});
test('candidate preferences, selection, slots and base are bounded with stable codes',()=>{
 throwsCode(()=>catalogCandidates(CATALOG,{equipment:'stove'}),'invalid_catalog_preferences');
 throwsCode(()=>catalogCandidates(CATALOG,null),'invalid_catalog_preferences');
 throwsCode(()=>catalogCandidates(CATALOG,{equipment:[123]}),'invalid_catalog_preferences');
 throwsCode(()=>catalogCandidates(CATALOG,{evil:[]}),'invalid_catalog_preferences');
 throwsCode(()=>catalogCandidates(CATALOG,{allergies:Array(101).fill('milk')}),'invalid_catalog_preferences');
 throwsCode(()=>catalogCandidates(CATALOG,{equipment:['x'.repeat(41)]}),'invalid_catalog_preferences');
 assert.ok(find(catalogCandidates(CATALOG,{equipment,allergies:[' Sesame ']}),'fava_tahini').reasons.includes('declared_allergen'));
 throwsCode(()=>catalogScope(CATALOG,[123],prefs,[slot('lunch')]),'invalid_catalog_selection');
 throwsCode(()=>catalogScope(CATALOG,['x'.repeat(41)],prefs,[slot('lunch')]),'invalid_catalog_selection');
 throwsCode(()=>catalogScope(CATALOG,Array(1001).fill('x'),prefs,[slot('lunch')]),'invalid_catalog_selection');
 throwsCode(()=>catalogScope(CATALOG,['cheese_cucumber'],prefs,null),'invalid_catalog_slots');
 throwsCode(()=>catalogScope(CATALOG,['cheese_cucumber'],prefs,[{date:'2026-02-30',meal:'lunch'}]),'invalid_catalog_slots');
 throwsCode(()=>catalogScope(CATALOG,['cheese_cucumber'],prefs,[{date:'2026-12-26',meal:'brunch'}]),'invalid_catalog_slots');
 throwsCode(()=>catalogScope(CATALOG,['cheese_cucumber'],prefs,[{date:'2026-12-26',meal:'lunch',evil:1}]),'invalid_catalog_slots');
 throwsCode(()=>catalogScope(CATALOG,['cheese_cucumber'],prefs,Array(101).fill(slot('lunch'))),'invalid_catalog_slots');
 assert.equal(catalogScope(CATALOG,['cheese_cucumber'],prefs,[]).ok,false);
 throwsCode(()=>applyCatalogScope(null,CATALOG,['cheese_cucumber']),'invalid_catalog_base');
 throwsCode(()=>applyCatalogScope([],CATALOG,['cheese_cucumber']),'invalid_catalog_base');
});
test('demoInput overrides are known-field plain data, cloned and pollution-safe',()=>{
 assert.equal(demoInput({people:3}).people,3);
 assert.equal(demoInput({allergies:undefined}).allergies,undefined);
 for(const bad of [null,[],'x',42,{evil:1},{people:()=>3},{asOf:new Date(0)},{asOf:'x'.repeat(10_001)}])
  throwsCode(()=>demoInput(bad),'invalid_demo_overrides');
 throwsCode(()=>demoInput({...JSON.parse('{"__proto__":{"polluted":1}}')}),'invalid_demo_overrides');
 throwsCode(()=>demoInput({pantry:[{...JSON.parse('{"constructor":{"polluted":1}}')}]}),'invalid_demo_overrides');
 const cyclic={};cyclic.self=cyclic;throwsCode(()=>demoInput({pantry:[cyclic]}),'invalid_demo_overrides');
 let deep={};for(let i=0;i<15;i++)deep={next:deep};
 throwsCode(()=>demoInput({pantry:[deep]}),'invalid_demo_overrides');
 assert.equal({}.polluted,undefined);
 const overrides={equipment:['stove']};const input=demoInput(overrides);
 overrides.equipment.push('oven');assert.deepEqual(input.equipment,['stove']);
 const shared=['stove'];assert.deepEqual(demoInput({equipment:shared,allergies:shared}).equipment,['stove']);
 input.ingredients[0].ar='changed';
 assert.notEqual(demoInput().ingredients[0].ar,'changed');
 assert.notEqual(FIXTURE_INGREDIENTS[0].ar,'changed');
});
test('fixture exports are deep-frozen so one caller cannot corrupt the next demo',()=>{
 assert.ok(Object.isFrozen(FIXTURE_INGREDIENTS)&&Object.isFrozen(FIXTURE_RECIPES));
 assert.ok(Object.isFrozen(FIXTURE_INGREDIENTS[1].allergens)&&Object.isFrozen(FIXTURE_RECIPES[0].items)&&Object.isFrozen(FIXTURE_RECIPES[0].items[0]));
 assert.throws(()=>FIXTURE_INGREDIENTS.push(FIXTURE_INGREDIENTS[0]),TypeError);
 assert.throws(()=>{FIXTURE_RECIPES[0].servings=99},TypeError);
 assert.equal(demoInput().recipes[0].servings,FIXTURE_RECIPES[0].servings);
});
