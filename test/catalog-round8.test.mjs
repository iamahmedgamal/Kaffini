import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {CATALOG} from '../src/catalog-data.mjs';
import {validateCatalog,catalogCandidates,RECIPE_PROVENANCE} from '../src/catalog-adapter.mjs';
const byId=id=>CATALOG.recipes.find(r=>r.id===id);
const NEW=['pasta_milk_cheese_sauce','chickpea_yogurt_cucumber_bread',
 'oven_zucchini_eggplant_peppers','brown_lentil_tahini_rice'];
const ALL_EQUIPMENT=['stove','oven','fridge','food_thermometer'];

// Round 8 counts, for the coordinator's wiring (web/docs strings are not
// edited in this lane): 36 -> 40 recipes, 35 -> 39 mains, light stays 1,
// ingredients stay 33 (existing ingredients only, no new allergen source).
test('round8+expansion: 176 draft recipes (167 mains + 9 light) over 82 ingredients; mirror exact',()=>{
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
  assert.deepEqual(r.meals,['lunch','dinner'],id);
  // Draft/safety marking per existing convention: never kitchen-validated,
  // priced, nutrition-claimed or auto-reused as leftovers.
  assert.equal(r.provenance,RECIPE_PROVENANCE,id);
  assert.equal(r.price,null,id);assert.equal(r.priceStatus,'not_provided',id);
  assert.equal(r.nutrition,null,id);assert.equal(r.nutritionStatus,'unavailable',id);
  assert.equal(r.leftoverDays,0,id);
  assert.equal(r.leftoverPolicy,'manual_only_confirm_safe_storage',id);
  assert.equal(r.checkActualLabels,true,id);assert.equal(r.crossContactUnknown,true,id);
  assert.equal(r.containsFava,false,id);
  assert.equal(r.steps.ar.length,3,id);assert.equal(r.steps.en.length,3,id);
  for(const item of r.items)assert.ok(ingredientIds.has(item.ingredient),`${id}:${item.ingredient}`);
 }
});

test('round8: new drafts close coverage gaps, not duplicates of existing plates',()=>{
 const mealCount=meal=>CATALOG.recipes.filter(r=>r.meals.includes(meal)).length;
 assert.equal(mealCount('breakfast'),57);
 assert.equal(mealCount('lunch'),117);
 assert.equal(mealCount('dinner'),169);
 // Equipment vocabulary is fully exercised across the expanded catalog.
 const equipCount=x=>CATALOG.recipes.filter(r=>r.equipment.includes(x)).length;
 assert.equal(equipCount('stove'),142);
 assert.equal(equipCount('oven'),20);
 assert.equal(equipCount('fridge'),3);
 assert.equal(equipCount('food_thermometer'),35);
 assert.equal(CATALOG.recipes.filter(r=>r.equipment.length===0).length,14);
 assert.deepEqual(byId('chickpea_yogurt_cucumber_bread').equipment,['fridge']);
 assert.deepEqual(byId('oven_zucchini_eggplant_peppers').equipment,['oven']);
 // Every ingredient has at least a second use across the expanded catalog.
 const uses=new Map(CATALOG.ingredients.map(i=>[i.id,0]));
 for(const r of CATALOG.recipes)for(const item of r.items)uses.set(item.ingredient,uses.get(item.ingredient)+1);
 for(const [id,count] of uses)assert.ok(count>=2,`${id} used ${count} times`);
 assert.equal(uses.get('milk'),12);assert.equal(uses.get('sugar'),4);
 assert.equal(uses.get('tahini'),10);assert.equal(uses.get('lentils'),7);
 assert.equal(uses.get('zucchini'),5);assert.equal(uses.get('yogurt'),8);
 const sugarRecipes=CATALOG.recipes.filter(r=>r.items.some(i=>i.ingredient==='sugar'));
 assert.deepEqual(sugarRecipes.map(r=>r.id),['milk_rice_pudding','sweet_potato_milk_bake','peanut_pasta_cucumber_carrot','sweet_couscous_milk_raisins']);
 // Three of the round-8 four need no unknown-allergen oil; only the oven tray does.
 assert.equal(CATALOG.recipes.filter(r=>r.unknownAllergenIngredientIds.length===0).length,32);
 assert.deepEqual(byId('pasta_milk_cheese_sauce').unknownAllergenIngredientIds,[]);
 assert.deepEqual(byId('chickpea_yogurt_cucumber_bread').unknownAllergenIngredientIds,[]);
 assert.deepEqual(byId('brown_lentil_tahini_rice').unknownAllergenIngredientIds,[]);
 assert.deepEqual(byId('oven_zucchini_eggplant_peppers').unknownAllergenIngredientIds,['oil']);
 // Derived allergen fields of the new drafts, exactly. Sesame alone (no
 // wheat/gluten/fava alongside) is a combination the catalog lacked.
 assert.deepEqual(byId('pasta_milk_cheese_sauce').knownAllergens,['gluten','milk','wheat']);
 assert.deepEqual(byId('chickpea_yogurt_cucumber_bread').knownAllergens,['gluten','milk','wheat']);
 assert.deepEqual(byId('oven_zucchini_eggplant_peppers').knownAllergens,['gluten','wheat']);
 assert.deepEqual(byId('brown_lentil_tahini_rice').knownAllergens,['sesame']);
});

test('round8: eligibility follows the new equipment/allergen shape exactly',()=>{
 const plain=catalogCandidates(CATALOG,{equipment:ALL_EQUIPMENT,allergies:[],dislikes:[]});
 for(const id of NEW)assert.equal(plain.find(c=>c.recipe.id===id).eligible,true,id);
 // Every main is eligible with a full kitchen and no allergies; this is
 // the count the catalog browser script's enabled-input assertion uses.
 assert.equal(plain.filter(c=>c.eligible).length,167);
 // The fridge draft is the only recipe a fridge-less kitchen loses among
 // the new four, and it stays eligible with no heat source at all.
 const noFridge=catalogCandidates(CATALOG,
  {equipment:['stove','oven','food_thermometer'],allergies:[],dislikes:[]});
 const chilled=noFridge.find(c=>c.recipe.id==='chickpea_yogurt_cucumber_bread');
 assert.equal(chilled.eligible,false);
 assert.deepEqual(chilled.missingEquipment,['fridge']);
 const fridgeOnly=catalogCandidates(CATALOG,{equipment:['fridge'],allergies:[],dislikes:[]});
 assert.equal(fridgeOnly.find(c=>c.recipe.id==='chickpea_yogurt_cucumber_bread').eligible,true);
 // A declared sesame allergy excludes the tahini rice by name and the
 // oven tray by its unknown oil, while a
 // milk allergy excludes the two dairy drafts and spares the oven tray's
 // known allergens but not its unknown oil.
 const sesame=catalogCandidates(CATALOG,{equipment:ALL_EQUIPMENT,allergies:['sesame'],dislikes:[]});
 assert.equal(sesame.find(c=>c.recipe.id==='brown_lentil_tahini_rice').eligible,false);
 assert.ok(sesame.find(c=>c.recipe.id==='brown_lentil_tahini_rice').reasons.includes('declared_allergen'));
 for(const id of NEW.slice(0,2))assert.equal(sesame.find(c=>c.recipe.id===id).eligible,true,id);
 assert.equal(sesame.find(c=>c.recipe.id==='oven_zucchini_eggplant_peppers').eligible,false);
 const milk=catalogCandidates(CATALOG,{equipment:ALL_EQUIPMENT,allergies:['milk'],dislikes:[]});
 assert.deepEqual(milk.find(c=>c.recipe.id==='pasta_milk_cheese_sauce').known,['milk','cheese']);
 const tray=milk.find(c=>c.recipe.id==='oven_zucchini_eggplant_peppers');
 assert.equal(tray.eligible,false);
 assert.deepEqual(tray.known,[]);assert.deepEqual(tray.unknown,['oil']);
 // Allergen vocabulary with no catalog ingredient (peanut/soy/tree nuts/
 // shellfish) is still a valid preference, never a typo rejection, and
 // fail-closed unknown oil is its only effect on the new drafts.
 for(const allergy of ['peanut','soy','tree_nuts','crustacean_shellfish']){
  const found=catalogCandidates(CATALOG,{equipment:ALL_EQUIPMENT,allergies:[allergy],dislikes:[]});
  for(const id of NEW.slice(0,2).concat(NEW[3]))
   assert.equal(found.find(c=>c.recipe.id===id).eligible,true,`${allergy}:${id}`);
  assert.equal(found.find(c=>c.recipe.id==='oven_zucchini_eggplant_peppers').eligible,false,allergy);
 }
});

test('round8: safety instructions travel with the new drafts in both languages',()=>{
 const ar=id=>byId(id).steps.ar.join(' '),en=id=>byId(id).steps.en.join(' ');
 // Oven temperature stated both languages (adapter also enforces this).
 assert.match(ar('oven_zucchini_eggplant_peppers'),/200°C/);
 assert.match(en('oven_zucchini_eggplant_peppers'),/200°C/);
 // Chilled yogurt draft: fridge time and serve-from-fridge, both languages.
 assert.match(ar('chickpea_yogurt_cucumber_bread'),/التلاجة 30 دقيقة/);
 assert.match(en('chickpea_yogurt_cucumber_bread'),/fridge for 30 minutes/);
 assert.match(en('chickpea_yogurt_cucumber_bread'),/do not leave it sitting out/);
 // Milk sauce is simmered/thickened and served immediately, not held warm.
 assert.match(ar('pasta_milk_cheese_sauce'),/يغلي ويتقل/);
 assert.match(en('pasta_milk_cheese_sauce'),/simmers and thickens/);
 assert.match(en('pasta_milk_cheese_sauce'),/serve immediately/);
 // No new draft invents a price, nutrition or allergy-safe claim in prose.
 for(const id of NEW){
  assert.doesNotMatch(ar(id)+en(id),/ج\.م|EGP|kcal|calorie|allergy-safe|آمن للحساسية/i,id);
 }
});

// Every counted ingredient is named in both languages' steps, so a cook
// following only the steps cannot silently omit a basket item. Round 8
// replaced the generic "vegetables/beans" wording that hid cucumber,
// tomato, carrot, onion, potato, pepper and fava in six older drafts.
const MENTION={
 fava:[/فول/,/fava/i],bread:[/عيش/,/bread/i],tomato:[/طماطم/,/tomato/i],
 oil:[/زيت/,/oil/i],egg:[/بيض/,/egg/i],rice:[/رز|أرز/,/rice/i],
 lentils:[/عدس/,/lentil/i],onion:[/بصل/,/onion/i],potato:[/بطاطس/,/potato/i],
 cheese:[/جبنة/,/cheese/i],red_lentils:[/عدس/,/lentil/i],pasta:[/مكرونة/,/pasta/i],
 chickpeas:[/حمص/,/chickpea/i],carrot:[/جزر/,/carrot/i],garlic:[/ثوم/,/garlic/i],
 salt:[/ملح/,/salt/i],cumin:[/كمون/,/cumin/i],lemon:[/ليمون/,/lemon/i],
 cucumber:[/خيار/,/cucumber/i],pepper:[/فلفل/,/pepper/i],
 eggplant:[/باذنجان/,/eggplant/i],zucchini:[/كوسة/,/zucchini/i],
 molokhia:[/ملوخية/,/molokhia/i],okra:[/بامية/,/okra/i],
 white_beans:[/فاصوليا/,/bean/i],chicken:[/فراخ/,/chicken/i],
 yogurt:[/زبادي/,/yogurt/i],milk:[/لبن/,/milk/i],flour:[/دقيق/,/flour/i],
 tahini:[/طحينة/,/tahini/i],parsley:[/بقدونس/,/parsley/i],
 sugar:[/سكر/,/sugar/i],tuna:[/تونة/,/tuna/i],
 spinach:[/سبانخ/,/spinach/i],cauliflower:[/قرنبيط/,/cauliflower/i],
 green_beans:[/فاصوليا/,/green beans/i],peas:[/بسلة/,/peas/i],
 sweet_potato:[/بطاطا/,/sweet potato/i],cilantro:[/كزبرة خضراء|الكزبرة الخضراء/,/cilantro/i],
 coriander_ground:[/كزبرة مطحونة|الكزبرة المطحونة/,/ground coriander/i],
 black_pepper:[/فلفل أسود|الفلفل الأسود/,/black pepper/i],
 turmeric:[/كركم/,/turmeric/i],vinegar:[/خل/,/vinegar/i],
 tomato_paste:[/صلصة الطماطم/,/tomato paste/i],
 minced_meat:[/لحمة مفرومة|اللحمة/,/minced beef/i],bulgur:[/برغل/,/bulgur/i],
 cabbage:[/كرنب/,/cabbage/i],corn:[/ذرة/,/corn/i],beetroot:[/بنجر/,/beetroot/i],
 lettuce:[/خس/,/lettuce/i],arugula:[/جرجير/,/arugula/i],radish:[/فجل/,/radish/i],
 spring_onion:[/بصل أخضر|البصل الأخضر/,/spring onions/i],mushrooms:[/مشروم/,/mushrooms/i],
 hot_pepper:[/فلفل حار|الفلفل الحار/,/hot pepper/i],pumpkin:[/قرع/,/pumpkin/i],taro:[/قلقاس/,/taro/i],
 broccoli:[/بروكلي/,/broccoli/i],turnip:[/لفت/,/turnips/i],banana:[/موز/,/banana/i],
 orange:[/برتقال/,/orange/i],dates:[/تمر/,/dates/i],dill:[/شبت/,/dill/i],
 mint_fresh:[/نعناع/,/mint/i],freekeh:[/فريك/,/freekeh/i],couscous:[/كسكسي/,/couscous/i],
 oats:[/شوفان/,/oats/i],vermicelli:[/شعرية/,/vermicelli/i],
 black_eyed_peas:[/لوبيا/,/black-eyed peas/i],kidney_beans:[/فاصوليا حمراء|الفاصوليا الحمراء/,/kidney beans/i],
 cottage_cheese:[/جبنة قريش|الجبنة القريش/,/cottage cheese/i],molasses:[/عسل أسود|العسل الأسود/,/molasses/i],
 olives:[/زيتون/,/olives/i],paprika:[/بابريكا/,/paprika/i],cinnamon:[/قرفة/,/cinnamon/i],
 ginger_ground:[/زنجبيل/,/ginger/i],curry_powder:[/كاري/,/curry/i],
 sardines:[/سردين/,/sardines/i],tilapia:[/بلطي/,/tilapia/i],peanuts:[/فول سوداني|الفول السوداني/,/peanuts/i],
 sesame_seeds:[/سمسم/,/sesame/i],raisins:[/زبيب/,/raisins/i],
};
test('round8: steps name every counted ingredient in Arabic and English',()=>{
 assert.deepEqual(Object.keys(MENTION).sort(),CATALOG.ingredients.map(i=>i.id).sort());
 for(const r of CATALOG.recipes){
  const ar=r.steps.ar.join(' '),en=r.steps.en.join(' ');
  for(const item of r.items){
   const [arWord,enWord]=MENTION[item.ingredient];
   assert.ok(arWord.test(ar),`${r.id}:${item.ingredient}:ar`);
   assert.ok(enWord.test(en),`${r.id}:${item.ingredient}:en`);
  }
 }
 // The six drafts whose generic wording hid counted ingredients.
 assert.match(byId('cheese_cucumber').steps.en.join(' '),/cucumber and tomatoes/);
 assert.match(byId('red_lentil_soup').steps.ar.join(' '),/الجزر والبصل والطماطم والبطاطس/);
 assert.match(byId('oven_potato_peppers').steps.en.join(' '),/potatoes, onion, peppers and tomatoes/);
 assert.match(byId('chicken_potato_tray').steps.ar.join(' '),/البطاطس والبصل والطماطم والفراخ/);
 assert.match(byId('fava_lemon_plate').steps.en.join(' '),/fava beans/);
 assert.match(byId('fava_tahini').steps.en.join(' '),/fava beans/);
});
