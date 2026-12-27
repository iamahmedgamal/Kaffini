/**
 * Kaffini core flow (Ahmed, 2026-12-27): set a budget, a duration (e.g. one
 * week), how many people, how many meals per day, which kitchen tools are
 * available (recipes may only use those tools) and disliked foods — by
 * category and/or by specific dish. The app then organises food for the
 * whole duration within the budget and puts every ingredient for every
 * meal into one shopping basket priced within that money.
 *
 * Prices: every price here is fictional and labelled as such
 * (`priceLabel:'fictional'`, `syntheticOnly:true`) until Ahmed approves a
 * real source. PLANNED_PRICE_SOURCES lists the sellers Ahmed named for the
 * future real-price lane (Amazon, Noon, Carrefour, Kheir Zaman, BIM,
 * Breadfast, Talabat, Rabbit, InstaShop, ...). Ahmed decided the apps are
 * separate, so a seller used in Kaffini is not barred by another app's
 * stance. Nothing here scrapes, calls or integrates any seller: there is
 * no legal free API for them yet, so planned sources stay metadata only
 * and never supply a price, a store id or a basket line.
 *
 * Two solver modes, one result shape:
 * - `engine`: small scopes (<=6 slots, the engine's own bound) delegate to
 *   solveMealBudget, which proves the minimum incl. pantry/leftovers and
 *   two-store splits.
 * - `extended_*`: longer durations (a week is 7x meals/day slots, far past
 *   the engine bound) are planned here. Recipe-count distributions per
 *   meal are enumerated exactly while their count stays under a cap, so
 *   the cheapest single-store basket is proven; two-store baskets are
 *   evaluated exactly for every menu whose two-store lower bound could
 *   beat the best basket found. Past the cap a deterministic greedy +
 *   local-swap search runs and the result says so (`searchComplete:false`,
 *   no proven minimum, and an over-budget outcome is reported as
 *   `no_plan_found_within_budget`, never as proven infeasible, unless a
 *   prorated lower bound already exceeds the budget).
 * Extended mode cooks fresh at every slot (leftover reuse is not modelled,
 * so needs are never under-bought) and only deducts pantry lots that stay
 * usable through the last slot; earlier-expiring lots are reported in
 * `diagnostics.pantryIgnored` instead of being silently spent.
 */
import {solveMealBudget,egpToPiasters,formatEgp,normalizeQuantity} from './engine.mjs';
import {demoInput} from './fixtures.mjs';

const DAY=86_400_000;
const MEAL_ORDER=['breakfast','lunch','dinner'];
export const MAX_ENUMERATED_MENUS=200_000;
const MAX_SPLIT_CANDIDATES=5_000;
const fail=code=>{const error=new TypeError(code);error.code=code;throw error};
const isRecord=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const compare=(a,b)=>a<b?-1:a>b?1:0;
const compareSeq=(a,b)=>{for(let i=0;i<Math.min(a.length,b.length);i++){const d=compare(a[i],b[i]);if(d)return d}return a.length-b.length};
// Same token folding spirit as the engine: 'Grains-Bread', 'grains bread'
// and 'grains_bread' are one category; a token with other punctuation is
// malformed, never a declaration that silently matches nothing.
const token=value=>{
 if(typeof value!=='string'||value.length>64)fail('invalid_token');
 const t=value.normalize('NFKD').replace(/[\u0300-\u036f\u0640\u064b-\u065f\u0670\u200b-\u200f\ufeff]/g,'')
  .trim().toLowerCase().replace(/[\s\-_.]+/g,'_').replace(/^_+|_+$/g,'');
 if(!/^[\p{L}\p{N}]+(_[\p{L}\p{N}]+)*$/u.test(t))fail('invalid_token');
 return t;
};
const tokenSet=(values,code,max=60)=>{
 if(values===undefined)return new Set();
 if(!Array.isArray(values)||values.length>max)fail(code);
 const out=new Set();
 for(const v of values){let t;try{t=token(v)}catch{fail(code)}if(out.has(t))fail(code);out.add(t)}
 return out;
};
const dateMs=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail('invalid_date');
 const v=Date.parse(value+'T00:00:00Z');
 if(!Number.isFinite(v)||new Date(v).toISOString().slice(0,10)!==value)fail('invalid_date');
 return v;
};
const dateText=ms=>new Date(ms).toISOString().slice(0,10);
const safeInt=(n,code,min,max)=>{if(!Number.isSafeInteger(n)||n<min||n>max)fail(code);return n===0?0:n};

export const DURATION_PRESETS=Object.freeze([
 {id:'one_day',days:1,ar:'يوم واحد',en:'One day'},
 {id:'three_days',days:3,ar:'٣ أيام',en:'Three days'},
 {id:'one_week',days:7,ar:'أسبوع',en:'One week'},
 {id:'two_weeks',days:14,ar:'أسبوعين',en:'Two weeks'},
 {id:'one_month',days:30,ar:'شهر',en:'One month'},
].map(Object.freeze));
export const MEALS_PER_DAY_OPTIONS=Object.freeze([
 {mealsPerDay:1,meals:Object.freeze(['lunch']),ar:'وجبة واحدة (غدا)',en:'One meal (lunch)'},
 {mealsPerDay:2,meals:Object.freeze(['breakfast','lunch']),ar:'وجبتين (فطار وغدا)',en:'Two meals (breakfast and lunch)'},
 {mealsPerDay:3,meals:Object.freeze(['breakfast','lunch','dinner']),ar:'٣ وجبات (فطار وغدا وعشا)',en:'Three meals (breakfast, lunch and dinner)'},
].map(Object.freeze));
export const KNOWN_TOOLS=Object.freeze([
 {id:'stove',ar:'بوتاجاز / عين نار',en:'Stovetop'},
 {id:'oven',ar:'فرن',en:'Oven'},
 {id:'fridge',ar:'تلاجة',en:'Fridge'},
 {id:'food_thermometer',ar:'ترمومتر طعام',en:'Food thermometer'},
 {id:'blender',ar:'خلاط',en:'Blender'},
 {id:'food_processor',ar:'محضّرة طعام / كبة',en:'Food processor'},
 {id:'air_fryer',ar:'قلاية هوائية',en:'Air fryer'},
 {id:'microwave',ar:'ميكروويف',en:'Microwave'},
 {id:'kettle',ar:'كاتل / غلاية',en:'Kettle'},
 {id:'pressure_cooker',ar:'حلة ضغط',en:'Pressure cooker'},
 {id:'grill',ar:'شواية',en:'Grill'},
 {id:'toaster',ar:'محمصة عيش',en:'Toaster'},
].map(Object.freeze));
export const FOOD_CATEGORIES=Object.freeze([
 {id:'legumes',ar:'بقوليات',en:'Legumes'},
 {id:'grains_bread',ar:'حبوب وعيش ومكرونة',en:'Grains, bread and pasta'},
 {id:'vegetables',ar:'خضار',en:'Vegetables'},
 {id:'fruit',ar:'فاكهة',en:'Fruit'},
 {id:'dairy',ar:'ألبان وأجبان',en:'Dairy and cheese'},
 {id:'eggs',ar:'بيض',en:'Eggs'},
 {id:'poultry',ar:'فراخ وطيور',en:'Poultry'},
 {id:'meat',ar:'لحوم',en:'Meat'},
 {id:'seafood',ar:'سمك ومأكولات بحرية',en:'Fish and seafood'},
 {id:'fats_oils',ar:'زيوت ودهون',en:'Oils and fats'},
 {id:'nuts_seeds',ar:'مكسرات وبذور وطحينة',en:'Nuts, seeds and tahini'},
 {id:'spices_seasoning',ar:'توابل وبهارات',en:'Spices and seasoning'},
 {id:'sweets',ar:'حلويات وسكر',en:'Sweets and sugar'},
 {id:'herbs',ar:'أعشاب وخضرة',en:'Herbs and greens'},
].map(Object.freeze));
// Original taxonomy for every ingredient id the priced fixtures and the
// expanded catalog ship today. A caller-supplied ingredient may instead
// declare `category`/`categories` explicitly; an ingredient with neither
// is uncategorised and fails closed (excluded) whenever the user dislikes
// any category, mirroring the unknown-allergen policy.
export const INGREDIENT_CATEGORIES=Object.freeze(Object.fromEntries(Object.entries({
 fava:['legumes'],lentils:['legumes'],red_lentils:['legumes'],chickpeas:['legumes'],white_beans:['legumes'],
 bread:['grains_bread'],rice:['grains_bread'],pasta:['grains_bread'],flour:['grains_bread'],
 tomato:['vegetables'],onion:['vegetables'],potato:['vegetables'],carrot:['vegetables'],garlic:['vegetables'],
 cucumber:['vegetables'],pepper:['vegetables'],eggplant:['vegetables'],zucchini:['vegetables'],
 molokhia:['vegetables','herbs'],okra:['vegetables'],
 lemon:['fruit'],
 cheese:['dairy'],yogurt:['dairy'],milk:['dairy'],
 egg:['eggs'],
 chicken:['poultry'],
 tuna:['seafood'],
 oil:['fats_oils'],
 tahini:['nuts_seeds'],
 salt:['spices_seasoning'],cumin:['spices_seasoning'],spice_mix:['spices_seasoning'],
 sugar:['sweets'],
 parsley:['herbs'],
 spinach:['vegetables','herbs'],cauliflower:['vegetables'],green_beans:['vegetables'],
 peas:['vegetables','legumes'],sweet_potato:['vegetables'],cilantro:['herbs'],
 coriander_ground:['spices_seasoning'],black_pepper:['spices_seasoning'],
 turmeric:['spices_seasoning'],vinegar:['spices_seasoning'],
 tomato_paste:['vegetables'],minced_meat:['meat'],bulgur:['grains_bread'],
 cabbage:['vegetables'],corn:['vegetables'],beetroot:['vegetables'],
 lettuce:['vegetables','herbs'],arugula:['vegetables','herbs'],radish:['vegetables'],
 spring_onion:['vegetables','herbs'],mushrooms:['vegetables'],hot_pepper:['vegetables'],
 pumpkin:['vegetables'],taro:['vegetables'],broccoli:['vegetables'],turnip:['vegetables'],
 banana:['fruit'],orange:['fruit'],dates:['fruit','sweets'],
 dill:['herbs'],mint_fresh:['herbs'],
 freekeh:['grains_bread'],couscous:['grains_bread'],oats:['grains_bread'],vermicelli:['grains_bread'],
 black_eyed_peas:['legumes'],kidney_beans:['legumes'],
 cottage_cheese:['dairy'],molasses:['sweets'],olives:['vegetables'],
 paprika:['spices_seasoning'],cinnamon:['spices_seasoning'],ginger_ground:['spices_seasoning'],
 curry_powder:['spices_seasoning'],sardines:['seafood'],tilapia:['seafood'],
 peanuts:['nuts_seeds'],sesame_seeds:['nuts_seeds'],raisins:['fruit','sweets'],
}).map(([id,cats])=>[id,Object.freeze(cats)])));
export const PLANNED_PRICE_SOURCES=Object.freeze([
 {id:'amazon',ar:'أمازون',en:'Amazon'},
 {id:'noon',ar:'نون',en:'Noon'},
 {id:'carrefour',ar:'كارفور',en:'Carrefour'},
 {id:'kheir_zaman',ar:'خير زمان',en:'Kheir Zaman'},
 {id:'bim',ar:'بيم',en:'BIM'},
 {id:'breadfast',ar:'بريدفاست',en:'Breadfast'},
 {id:'talabat',ar:'طلبات',en:'Talabat'},
 {id:'rabbit',ar:'رابيت',en:'Rabbit'},
 {id:'instashop',ar:'إنستاشوب',en:'InstaShop'},
].map(s=>Object.freeze({...s,status:'planned_not_integrated',priceLabel:'fictional_until_approved_source'})));
export const FICTIONAL_PRICE_DISCLAIMER=Object.freeze({
 ar:'كل الأسعار والمخزون هنا خياليين للتجربة، مش أسعار سوق حقيقية، لحد ما يتوافق على مصدر أسعار حقيقي.',
 en:'All prices and inventory here are fictional for this lab, not real market prices, until a real price source is approved.',
});

export function resolveDuration(input={}){
 if(!isRecord(input))fail('invalid_duration');
 const preset=input.durationPreset===undefined?null:DURATION_PRESETS.find(p=>p.id===input.durationPreset);
 if(input.durationPreset!==undefined&&!preset)fail('unknown_duration_preset');
 const days=input.durationDays===undefined?(preset?preset.days:undefined):safeInt(input.durationDays,'invalid_duration',1,30);
 if(days===undefined)fail('invalid_duration');
 if(preset&&preset.days!==days)fail('duration_preset_mismatch');
 return {durationDays:days,durationPreset:preset?preset.id:null};
}
export function resolveMeals(input={}){
 if(!isRecord(input))fail('invalid_meals_per_day');
 let meals=null;
 if(input.meals!==undefined){
  if(!Array.isArray(input.meals)||!input.meals.length||input.meals.length>3)fail('invalid_meals_per_day');
  meals=input.meals.map(m=>{let t;try{t=token(m)}catch{fail('invalid_meals_per_day')}if(!MEAL_ORDER.includes(t))fail('invalid_meals_per_day');return t});
  if(new Set(meals).size!==meals.length)fail('invalid_meals_per_day');
  meals.sort((a,b)=>MEAL_ORDER.indexOf(a)-MEAL_ORDER.indexOf(b));
 }
 const perDay=input.mealsPerDay===undefined?(meals?meals.length:undefined):safeInt(input.mealsPerDay,'invalid_meals_per_day',1,3);
 if(perDay===undefined)fail('invalid_meals_per_day');
 if(meals&&meals.length!==perDay)fail('meals_per_day_mismatch');
 if(!meals)meals=[...MEALS_PER_DAY_OPTIONS[perDay-1].meals];
 return {mealsPerDay:perDay,meals};
}
export function buildPlanSlots(input={}){
 const {durationDays}=resolveDuration(input);
 const {meals}=resolveMeals(input);
 const start=dateMs(input.startDate);
 const slots=[];
 for(let d=0;d<durationDays;d++)for(const meal of meals)slots.push({date:dateText(start+d*DAY),meal});
 return slots;
}
export function ingredientCategories(ingredient){
 if(!isRecord(ingredient)||typeof ingredient.id!=='string')fail('invalid_ingredient');
 const declared=ingredient.categories!==undefined?ingredient.categories
  :ingredient.category!==undefined?[ingredient.category]:null;
 if(declared!==null)return [...tokenSet(declared,'invalid_ingredient_category')].sort(compare);
 return [...(INGREDIENT_CATEGORIES[ingredient.id]??[])];
}
function knownCategoryIds(ingredients,recipes){
 const known=new Set(FOOD_CATEGORIES.map(c=>c.id));
 for(const i of ingredients)for(const c of ingredientCategories(i))known.add(c);
 for(const r of recipes)for(const c of recipeCategories(r))known.add(c);
 return known;
}
function recipeCategories(recipe){
 const declared=recipe.categories!==undefined?recipe.categories
  :recipe.category!==undefined?[recipe.category]:[];
 return [...tokenSet(declared,'invalid_recipe_category')];
}
export function expandCategoryDislikes(categories,ingredients){
 const cats=tokenSet(categories,'invalid_disliked_categories');
 if(!Array.isArray(ingredients))fail('invalid_ingredients');
 const known=knownCategoryIds(ingredients,[]);
 for(const c of cats)if(!known.has(c))fail('unknown_disliked_category');
 return ingredients.filter(i=>ingredientCategories(i).some(c=>cats.has(c))).map(i=>i.id).sort(compare);
}

function indexById(list,code){
 if(!Array.isArray(list))fail(code);
 const map=new Map();
 for(const entry of list){
  if(!isRecord(entry)||typeof entry.id!=='string'||!/^[a-z][a-z0-9_-]{0,39}$/.test(entry.id))fail(code);
  if(map.has(entry.id))fail(code);
  map.set(entry.id,entry);
 }
 return map;
}
/**
 * Tools-only + dislike enforcement in one place. A recipe is eligible only
 * when every tool it needs is available, it is not a disliked dish, none of
 * its ingredients (or its own declared categories) fall in a disliked
 * category, no ingredient is individually disliked, and the allergy policy
 * matches the engine (declared allergen or unknown allergen label excludes
 * whenever any allergy is declared). Unknown dish/category/ingredient/
 * tool declarations are errors, never silent no-ops.
 */
export function filterRecipesForCoreFlow(input={}){
 if(!isRecord(input))fail('invalid_core_flow_input');
 const ingredientsById=indexById(input.ingredients,'invalid_ingredients');
 const recipesById=indexById(input.recipes,'invalid_recipes');
 const tools=tokenSet(input.tools??input.equipment??[],'invalid_tools');
 const knownTools=new Set(KNOWN_TOOLS.map(t=>t.id));
 for(const r of recipesById.values())for(const t of tokenSet(r.equipment??[],'invalid_recipe_equipment'))knownTools.add(t);
 for(const t of tools)if(!knownTools.has(t))fail('unknown_tool');
 const allergies=tokenSet(input.allergies??[],'invalid_allergies');
 const dislikedCategories=tokenSet(input.dislikedCategories??[],'invalid_disliked_categories');
 const knownCategories=knownCategoryIds([...ingredientsById.values()],[...recipesById.values()]);
 for(const c of dislikedCategories)if(!knownCategories.has(c))fail('unknown_disliked_category');
 const dislikedDishIds=new Set();
 for(const id of input.dislikedDishIds??input.dislikedDishes??[]){
  if(typeof id!=='string'||!recipesById.has(id))fail('unknown_disliked_dish');
  if(dislikedDishIds.has(id))fail('invalid_disliked_dishes');
  dislikedDishIds.add(id);
 }
 const dislikedIngredientIds=new Set();
 for(const id of input.dislikedIngredientIds??input.dislikedIngredients??input.dislikes??[]){
  const match=[...ingredientsById.keys()].find(k=>token(k)===token(id));
  if(!match)fail('unknown_disliked_ingredient');
  if(dislikedIngredientIds.has(match))fail('invalid_disliked_ingredients');
  dislikedIngredientIds.add(match);
 }
 const eligible=[],excluded=[];
 for(const recipe of recipesById.values()){
  const reasons=new Set(),details={missingTools:[],dislikedCategories:[],dislikedIngredients:[],allergens:[],unknownAllergenIngredients:[],uncategorisedIngredients:[]};
  if(dislikedDishIds.has(recipe.id))reasons.add('disliked_dish');
  for(const t of tokenSet(recipe.equipment??[],'invalid_recipe_equipment'))
   if(!tools.has(t)){reasons.add('missing_tool');details.missingTools.push(t)}
  for(const c of recipeCategories(recipe))
   if(dislikedCategories.has(c)){reasons.add('disliked_category');details.dislikedCategories.push(c)}
  if(!Array.isArray(recipe.items)||!recipe.items.length)fail('invalid_recipe_items');
  for(const item of recipe.items){
   if(!isRecord(item)||!ingredientsById.has(item.ingredient))fail('unknown_recipe_ingredient');
   const ingredient=ingredientsById.get(item.ingredient);
   if(dislikedIngredientIds.has(ingredient.id)){reasons.add('disliked_ingredient');details.dislikedIngredients.push(ingredient.id)}
   if(dislikedCategories.size){
    const cats=ingredientCategories(ingredient);
    if(!cats.length){reasons.add('unknown_category');details.uncategorisedIngredients.push(ingredient.id)}
    for(const c of cats)if(dislikedCategories.has(c)){reasons.add('disliked_category');details.dislikedCategories.push(c)}
   }
   if(allergies.size){
    if(ingredient.allergens===null||ingredient.allergens===undefined){
     reasons.add('unknown_allergen');details.unknownAllergenIngredients.push(ingredient.id);
    }else{
     for(const a of tokenSet(ingredient.allergens,'invalid_ingredient_allergens'))
      if(allergies.has(a)){reasons.add('allergen');details.allergens.push(a)}
    }
   }
  }
  for(const key of Object.keys(details))details[key]=[...new Set(details[key])].sort(compare);
  if(reasons.size)excluded.push({recipe:recipe.id,reasons:[...reasons].sort(compare),details});
  else eligible.push(recipe);
 }
 excluded.sort((a,b)=>compare(a.recipe,b.recipe));
 return {eligible,excluded,tools:[...tools].sort(compare),allergies:[...allergies].sort(compare),
  dislikedCategories:[...dislikedCategories].sort(compare),dislikedDishIds:[...dislikedDishIds].sort(compare),
  dislikedIngredientIds:[...dislikedIngredientIds].sort(compare)};
}

// --- Extended-mode basket pricing (mirrors the engine's offer policy) ---
function validStores(stores,ingredientsById,asOfMs,maxAge){
 if(!Array.isArray(stores)||stores.length>10)fail('invalid_stores');
 const unavailable=[],out=[];
 const storeIds=new Set();
 for(const store of stores){
  if(!isRecord(store)||typeof store.id!=='string'||storeIds.has(store.id))fail('invalid_stores');
  storeIds.add(store.id);
  const minimumPiasters=safeInt(store.minimumPiasters,'invalid_minimum',0,100_000_000);
  const deliveryPiasters=safeInt(store.deliveryPiasters,'invalid_delivery',0,100_000_000);
  const offers=new Map(),seen=new Set();
  if(store.offers!==undefined&&!Array.isArray(store.offers))fail('invalid_store_offers');
  for(const offer of store.offers??[]){
   if(!isRecord(offer)||!ingredientsById.has(offer.ingredient))fail('unknown_offer_ingredient');
   if(seen.has(offer.ingredient))fail('duplicate_store_offer');
   seen.add(offer.ingredient);
   const ingredient=ingredientsById.get(offer.ingredient);
   if(offer.packAmount==null||offer.unit==null||offer.pricePiasters==null||!offer.observedOn||!offer.validThrough){
    unavailable.push({store:store.id,ingredient:offer.ingredient,reason:'incomplete_offer'});continue;
   }
   const pack=normalizeQuantity(offer.packAmount,offer.unit);
   if(pack.unit!==ingredient.unit)fail('unit_mismatch');
   if(pack.amount<=0)fail('invalid_quantity');
   const pricePiasters=safeInt(offer.pricePiasters,'invalid_price',1,100_000_000);
   const observed=dateMs(offer.observedOn),expiry=dateMs(offer.validThrough);
   if(expiry<observed)fail('invalid_offer_date_range');
   const stockPacks=offer.stockPacks==null?null:safeInt(offer.stockPacks,'invalid_stock',0,100_000);
   let reason=null;
   if(observed>asOfMs)reason='future_price';
   else if(expiry<asOfMs)reason='expired_price';
   else if(asOfMs-observed>maxAge*DAY)reason='stale_price';
   else if(stockPacks===null)reason='unknown_stock';
   else if(stockPacks===0)reason='out_of_stock';
   if(reason)unavailable.push({store:store.id,ingredient:offer.ingredient,reason});
   else offers.set(offer.ingredient,{ingredient:offer.ingredient,packAmount:pack.amount,unit:ingredient.unit,
    pricePiasters,stockPacks,observedOn:offer.observedOn,validThrough:offer.validThrough});
  }
  out.push({id:store.id,minimumPiasters,deliveryPiasters,offers,seen});
 }
 out.sort((a,b)=>compare(a.id,b.id));
 unavailable.sort((a,b)=>compare(a.store,b.store)||compare(a.ingredient,b.ingredient)||compare(a.reason,b.reason));
 return {stores:out,unavailable};
}
function offerLine(store,ingredient,need){
 const offer=store.offers.get(ingredient);
 if(!offer)return null;
 const packs=Math.ceil(need/offer.packAmount);
 if(packs>offer.stockPacks)return null;
 const costPiasters=packs*offer.pricePiasters;
 if(!Number.isSafeInteger(costPiasters))return null;
 return {...offer,need,packs,bought:packs*offer.packAmount,unused:packs*offer.packAmount-need,costPiasters};
}
function makeCart(store,lines){
 if(!lines.length)return null;
 const subtotalPiasters=lines.reduce((s,l)=>s+l.costPiasters,0);
 if(subtotalPiasters<store.minimumPiasters||!Number.isSafeInteger(subtotalPiasters))return null;
 return {store:store.id,lines,subtotalPiasters,deliveryPiasters:store.deliveryPiasters,
  minimumPiasters:store.minimumPiasters,totalPiasters:subtotalPiasters+store.deliveryPiasters};
}
function priceSingleStore(needs,stores){
 if(!needs.size)return {totalPiasters:0,carts:[]};
 let best=null;
 for(const store of stores){
  const lines=[];
  for(const [id,need] of [...needs].sort(([a],[b])=>compare(a,b))){
   const line=offerLine(store,id,need);
   if(!line){lines.length=0;break}
   lines.push(line);
  }
  const cart=lines.length?makeCart(store,lines):null;
  if(cart&&(!best||cart.totalPiasters<best.totalPiasters))best={totalPiasters:cart.totalPiasters,carts:[cart]};
 }
 return best;
}
function priceTwoStoresExact(needs,stores){
 const items=[...needs].sort(([a],[b])=>compare(a,b));
 if(!items.length||items.length>20||stores.length<2)return null;
 let best=null;
 for(let a=0;a<stores.length;a++)for(let b=a+1;b<stores.length;b++){
  const A=stores[a],B=stores[b];
  const options=items.map(([id,need])=>[offerLine(A,id,need),offerLine(B,id,need)]);
  if(options.some(([x,y])=>!x&&!y))continue;
  for(let mask=0;mask<(1<<items.length);mask++){
   const left=[],right=[];
   let ok=true;
   for(let i=0;i<items.length;i++){
    const line=options[i][(mask>>i)&1];
    if(!line){ok=false;break}
    ((mask>>i)&1?right:left).push(line);
   }
   if(!ok||!left.length||!right.length)continue;
   const cartA=makeCart(A,left),cartB=makeCart(B,right);
   if(!cartA||!cartB)continue;
   const totalPiasters=cartA.totalPiasters+cartB.totalPiasters;
   if(!best||totalPiasters<best.totalPiasters)best={totalPiasters,carts:[cartA,cartB]};
  }
 }
 return best;
}
// Valid lower bound for any two-store basket for these needs: cheapest
// line per ingredient across stores (stock respected) plus the cheapest
// pair of deliveries; minimums ignored. Infinity when some ingredient
// cannot be bought anywhere.
function twoStoreLowerBound(needs,stores){
 if(!needs.size||stores.length<2)return Infinity;
 let sum=0;
 for(const [id,need] of needs){
  let cheapest=Infinity;
  for(const store of stores){
   const line=offerLine(store,id,need);
   if(line)cheapest=Math.min(cheapest,line.costPiasters);
  }
  if(!Number.isFinite(cheapest))return Infinity;
  sum+=cheapest;
 }
 const deliveries=stores.map(s=>s.deliveryPiasters).sort((x,y)=>x-y);
 return sum+deliveries[0]+deliveries[1];
}

function recipeSlotNeed(recipe,people,ingredientsById){
 const servings=safeInt(recipe.servings,'invalid_servings',1,12);
 const batches=Math.ceil(people/servings);
 const items=new Map();
 for(const item of recipe.items){
  const ingredient=ingredientsById.get(item.ingredient);
  const q=normalizeQuantity(item.amount,item.unit);
  if(q.unit!==ingredient.unit)fail('unit_mismatch');
  if(q.amount<=0||items.has(item.ingredient))fail('invalid_recipe_items');
  items.set(item.ingredient,q.amount*batches);
 }
 return {recipe:recipe.id,servings,batches,items,
  equipment:[...tokenSet(recipe.equipment??[],'invalid_recipe_equipment')].sort(compare)};
}
const combinations=(n,k)=>{let r=1;for(let i=1;i<=k;i++)r=r*(n-k+i)/i;return r};

function solveExtended({slots,meals,eligible,ingredientsById,people,pantry,stores,unavailable,allowTwoStores,lastSlotDate}){
 const candidatesByMeal=new Map(meals.map(m=>[m,eligible.filter(r=>tokenSet(r.meals,'invalid_recipe_meals').has(m))
  .map(r=>recipeSlotNeed(r,people,ingredientsById)).sort((a,b)=>compare(a.recipe,b.recipe))]));
 const missingSlots=slots.filter(s=>!candidatesByMeal.get(s.meal).length);
 const diagnostics={missingSlots,missingIngredients:[],missingInputs:false,evaluatedMenus:0,
  searchComplete:true,twoStoreComparison:allowTwoStores?'exact':'not_requested',pantryIgnored:[]};
 if(missingSlots.length)return {status:'no_feasible_menu',classification:'infeasible',best:null,diagnostics,
  guidance:['change_tools_or_meal_scope','remove_a_dislike_yourself','never_relax_allergy']};
 // Pantry: only lots usable through the last slot are deducted (once,
 // aggregate); anything expiring sooner is reported, never spent.
 const pantryAvailable=new Map();
 if(!Array.isArray(pantry)||pantry.length>60)fail('invalid_pantry');
 for(const lot of pantry){
  if(!isRecord(lot)||!ingredientsById.has(lot.ingredient))fail('unknown_pantry_ingredient');
  const ingredient=ingredientsById.get(lot.ingredient);
  const q=normalizeQuantity(lot.amount,lot.unit);
  if(q.unit!==ingredient.unit)fail('unit_mismatch');
  if(q.amount<=0)fail('invalid_quantity');
  dateMs(lot.expiresOn);
  if(lot.expiresOn>=lastSlotDate)pantryAvailable.set(lot.ingredient,(pantryAvailable.get(lot.ingredient)??0)+q.amount);
  else diagnostics.pantryIgnored.push({ingredient:lot.ingredient,amount:q.amount,unit:ingredient.unit,expiresOn:lot.expiresOn,
   reason:'expires_before_last_slot_not_deducted_in_extended_mode'});
 }
 // Indexed fast pricing: needs are amount arrays over the sorted union of
 // eligible ingredients; cart objects are built once, for the winner only.
 const ingredientIds=[...new Set(eligible.flatMap(r=>r.items.map(i=>i.ingredient)))].sort(compare);
 const indexOf=new Map(ingredientIds.map((id,i)=>[id,i]));
 const pantryArr=ingredientIds.map(id=>pantryAvailable.get(id)??0);
 for(const candList of candidatesByMeal.values())for(const cand of candList)
  cand.itemsIdx=[...cand.items].map(([id,amount])=>[indexOf.get(id),amount]);
 const storeOffers=stores.map(store=>ingredientIds.map(id=>store.offers.get(id)??null));
 const deliveries=stores.map(s=>s.deliveryPiasters).sort((a,b)=>a-b);
 const lineCost=(offer,need)=>{
  if(!offer)return Infinity;
  const packs=Math.ceil(need/offer.packAmount);
  return packs>offer.stockPacks?Infinity:packs*offer.pricePiasters;
 };
 const singleTotal=needs=>{
  let any=false;
  for(const need of needs)if(need>0){any=true;break}
  if(!any)return 0;
  let best=Infinity;
  for(let s=0;s<stores.length;s++){
   let subtotal=0,ok=true;
   for(let i=0;i<needs.length;i++){
    if(!needs[i])continue;
    const cost=lineCost(storeOffers[s][i],needs[i]);
    if(!Number.isFinite(cost)){ok=false;break}
    subtotal+=cost;
   }
   if(ok&&subtotal>=stores[s].minimumPiasters)best=Math.min(best,subtotal+stores[s].deliveryPiasters);
  }
  return best;
 };
 const twoStoreBound=needs=>{
  if(stores.length<2)return Infinity;
  let sum=0,any=false;
  for(let i=0;i<needs.length;i++){
   if(!needs[i])continue;
   any=true;
   let cheapest=Infinity;
   for(let s=0;s<stores.length;s++)cheapest=Math.min(cheapest,lineCost(storeOffers[s][i],needs[i]));
   if(!Number.isFinite(cheapest))return Infinity;
   sum+=cheapest;
  }
  return any?sum+deliveries[0]+deliveries[1]:Infinity;
 };
 const needsFromGross=gross=>gross.map((amount,i)=>Math.max(0,amount-pantryArr[i]));
 const grossFromChoices=choices=>{
  const gross=new Array(ingredientIds.length).fill(0);
  for(const choice of choices)for(const [i,amount] of choice.itemsIdx)gross[i]+=amount;
  return gross;
 };
 const choicesInSlotOrder=chosenByMeal=>{
  const queues=new Map(meals.map((m,i)=>[m,[...chosenByMeal[i].choices]]));
  return slots.map(s=>queues.get(s.meal).shift());
 };
 const sequenceOf=choices=>choices.map(c=>c.recipe);
 let best=null; // {totalPiasters,choices,needs,sequence}
 const consider=(totalPiasters,choices,needs)=>{
  if(!Number.isFinite(totalPiasters))return;
  if(best&&totalPiasters>best.totalPiasters)return;
  const sequence=sequenceOf(choices);
  if(best&&totalPiasters===best.totalPiasters&&compareSeq(sequence,best.sequence)>=0)return;
  best={totalPiasters,choices,needs:[...needs],sequence};
 };
 const slotsPerMeal=new Map(meals.map(m=>[m,slots.filter(s=>s.meal===m).length]));
 let menuSpace=1;
 for(const meal of meals){
  const cand=candidatesByMeal.get(meal).length,count=slotsPerMeal.get(meal);
  menuSpace*=combinations(count+cand-1,cand-1);
 }
 const splitWanted=allowTwoStores&&stores.length>=2;
 if(splitWanted&&ingredientIds.length>20){
  diagnostics.searchComplete=false;
  diagnostics.twoStoreComparison='items_over_exact_cap';
 }
 if(menuSpace<=MAX_ENUMERATED_MENUS){
  // Exact: enumerate recipe-count distributions per meal (cost depends on
  // the multiset of recipes, not their order, in fresh-cooking mode).
  const distributions=meal=>{
   const cand=candidatesByMeal.get(meal),count=slotsPerMeal.get(meal),out=[];
   const walk=(index,remaining,counts)=>{
    if(index===cand.length-1){
     const all=[...counts,remaining];
     const choices=all.flatMap((n,i)=>Array(n).fill(cand[i]));
     out.push({choices,gross:grossFromChoices(choices)});
     return;
    }
    for(let n=0;n<=remaining;n++)walk(index+1,remaining-n,[...counts,n]);
   };
   walk(0,count,[]);
   return out;
  };
  const perMeal=meals.map(distributions);
  const splitQueue=[];
  let minDiscardedBound=Infinity;
  const walkMeals=(index,chosen,gross)=>{
   if(index===meals.length){
    diagnostics.evaluatedMenus++;
    const needs=needsFromGross(gross);
    const total=singleTotal(needs);
    if(Number.isFinite(total)&&(!best||total<=best.totalPiasters))
     consider(total,choicesInSlotOrder(chosen),needs);
    if(splitWanted&&ingredientIds.length<=20){
     const bound=twoStoreBound(needs);
     if(Number.isFinite(bound)&&(!best||bound<best.totalPiasters)){
      splitQueue.push({bound,chosen:[...chosen],needs});
      if(splitQueue.length>MAX_SPLIT_CANDIDATES*2){
       splitQueue.sort((a,b)=>a.bound-b.bound);
       minDiscardedBound=Math.min(minDiscardedBound,splitQueue[MAX_SPLIT_CANDIDATES].bound);
       splitQueue.length=MAX_SPLIT_CANDIDATES;
      }
     }
    }
    return;
   }
   for(const dist of perMeal[index]){
    const next=gross.map((amount,i)=>amount+dist.gross[i]);
    walkMeals(index+1,[...chosen,dist],next);
   }
  };
  walkMeals(0,[],new Array(ingredientIds.length).fill(0));
  if(splitWanted&&ingredientIds.length<=20){
   splitQueue.sort((a,b)=>a.bound-b.bound);
   for(const entry of splitQueue){
    if(best&&entry.bound>=best.totalPiasters)continue; // bound proves it cannot win
    const needsMap=new Map(entry.needs.flatMap((amount,i)=>amount?[[ingredientIds[i],amount]]:[]));
    const priced=priceTwoStoresExact(needsMap,stores);
    if(priced)consider(priced.totalPiasters,choicesInSlotOrder(entry.chosen),entry.needs);
   }
   // Exactness survives the queue cap iff every discarded candidate's
   // lower bound already fails to beat the final best total.
   if(minDiscardedBound<(best?.totalPiasters??Infinity)){
    diagnostics.searchComplete=false;
    diagnostics.twoStoreComparison='exact_up_to_candidate_cap';
   }
  }
 }else{
  // Greedy + local swaps, honestly unproven. Prorated cheapest-offer cost
  // only guides the search; every reported total is an exact basket.
  diagnostics.searchComplete=false;
  diagnostics.twoStoreComparison=allowTwoStores?'best_menu_only':'not_requested';
  const unitPrice=new Array(ingredientIds.length).fill(Infinity);
  for(let s=0;s<stores.length;s++)for(let i=0;i<ingredientIds.length;i++){
   const offer=storeOffers[s][i];
   if(offer)unitPrice[i]=Math.min(unitPrice[i],offer.pricePiasters/offer.packAmount);
  }
  const prorated=choice=>choice.itemsIdx.reduce((sum,[i,amount])=>sum+amount*unitPrice[i],0);
  const choices=slots.map(slot=>[...candidatesByMeal.get(slot.meal)]
   .sort((a,b)=>prorated(a)-prorated(b)||compare(a.recipe,b.recipe))[0]);
  const evaluate=chs=>{diagnostics.evaluatedMenus++;return needsFromGross(grossFromChoices(chs))};
  let needs=evaluate(choices),total=singleTotal(needs);
  for(let round=0;round<10;round++){
   let improved=false;
   for(let i=0;i<slots.length;i++){
    for(const alt of candidatesByMeal.get(slots[i].meal)){
     if(alt.recipe===choices[i].recipe)continue;
     const trial=[...choices];trial[i]=alt;
     const trialNeeds=evaluate(trial),trialTotal=singleTotal(trialNeeds);
     if(trialTotal<total){choices[i]=alt;needs=trialNeeds;total=trialTotal;improved=true}
    }
   }
   if(!improved)break;
  }
  consider(total,choices,needs);
  if(splitWanted&&ingredientIds.length<=20){
   const needsMap=new Map(needs.flatMap((amount,i)=>amount?[[ingredientIds[i],amount]]:[]));
   const priced=priceTwoStoresExact(needsMap,stores);
   if(priced)consider(priced.totalPiasters,choices,needs);
  }
  // Prorated lower bound (pantry value subtracted at cheapest unit price,
  // delivery/minimums ignored): only used to prove over-budget honestly.
  // Unpriced ingredients contribute 0 to the bound: pantry may cover
  // them fully, and if it does not the basket is unpriced anyway. Using
  // Infinity here could falsely "prove" over-budget against a menu the
  // pantry makes free.
  const proratedBound=choice=>choice.itemsIdx.reduce((sum,[i,amount])=>
   sum+amount*(Number.isFinite(unitPrice[i])?unitPrice[i]:0),0);
  let bound=0;
  for(const slot of slots)bound+=Math.min(...candidatesByMeal.get(slot.meal).map(proratedBound));
  for(let i=0;i<ingredientIds.length;i++)
   if(pantryArr[i]&&Number.isFinite(unitPrice[i]))bound-=pantryArr[i]*unitPrice[i];
  diagnostics.lowerBoundPiasters=Math.max(0,Math.floor(bound));
 }
 if(!best){
  const neededIds=new Set(ingredientIds);
  diagnostics.missingIngredients=ingredientIds.filter(id=>!stores.some(s=>s.offers.has(id)));
  const unknownReasons=new Set(['incomplete_offer','future_price','expired_price','stale_price','unknown_stock']);
  diagnostics.missingInputs=!stores.length||[...neededIds].some(id=>
   stores.some(s=>!s.seen.has(id))||unavailable.some(u=>u.ingredient===id&&unknownReasons.has(u.reason)));
  // An incomplete search that found no priced basket proves nothing:
  // another menu might still price within stock, so say not_computable.
  return {status:'no_priced_plan',
   classification:(diagnostics.missingInputs||!diagnostics.searchComplete)?'not_computable':'infeasible',
   best:null,diagnostics,guidance:['verify_prices_stock_and_minimums','change_tools_or_meal_scope',
    ...(diagnostics.searchComplete?[]:['search_incomplete']),'never_relax_allergy']};
 }
 // Build the winner's carts once, through the object pricing path, and
 // cross-check it against the fast total before reporting either.
 const needsMap=new Map(best.needs.flatMap((amount,i)=>amount?[[ingredientIds[i],amount]]:[]));
 const pricedSingle=priceSingleStore(needsMap,stores);
 const pricedSplit=splitWanted&&ingredientIds.length<=20?priceTwoStoresExact(needsMap,stores):null;
 const priced=[pricedSingle,pricedSplit].filter(Boolean)
  .sort((a,b)=>a.totalPiasters-b.totalPiasters||a.carts.length-b.carts.length)[0];
 if(!priced||priced.totalPiasters!==best.totalPiasters)fail('core_flow_invariant_total');
 const gross=grossFromChoices(best.choices);
 const byIngredient=entries=>entries.filter(([,amount])=>amount>0)
  .map(([ingredient,amount])=>({ingredient,amount,unit:ingredientsById.get(ingredient).unit}));
 return {status:null,classification:null,diagnostics,guidance:[],
  best:{plan:slots.map((slot,i)=>({date:slot.date,meal:slot.meal,recipe:best.choices[i].recipe,
    servings:people,batches:best.choices[i].batches,reusedServings:0,newServings:people,
    equipment:best.choices[i].equipment})),
   shoppingNeeds:byIngredient(ingredientIds.map((id,i)=>[id,best.needs[i]])),
   pantryUsed:byIngredient(ingredientIds.map((id,i)=>[id,Math.min(gross[i],pantryArr[i])])),
   totalPiasters:priced.totalPiasters,carts:priced.carts}};
}

const INPUT_FIELDS=new Set(['budgetPiasters','budgetEgp','durationPreset','durationDays','people',
 'mealsPerDay','meals','tools','equipment','dislikedCategories','dislikedDishIds','dislikedDishes',
 'dislikedIngredientIds','dislikedIngredients','dislikes','allergies','allowTwoStores','asOf','startDate',
 'maxPriceAgeDays','ingredients','recipes','stores','pantry']);
const clone=value=>{try{return structuredClone(value)}catch{fail('invalid_core_flow_input')}};
const stripCategoryFields=entry=>{
 const {category,categories,...rest}=entry;
 return clone(rest);
};
export function planMealsWithinBudget(input={}){
 if(!isRecord(input))fail('invalid_core_flow_input');
 for(const key of Object.keys(input))if(!INPUT_FIELDS.has(key))fail('invalid_core_flow_input');
 const demo=demoInput();
 const asOf=input.asOf??demo.asOf;
 const asOfMs=dateMs(asOf);
 const startDate=input.startDate??asOf;
 const startMs=dateMs(startDate);
 if(startMs<asOfMs)fail('start_before_as_of');
 const maxPriceAgeDays=input.maxPriceAgeDays===undefined?demo.maxPriceAgeDays
  :safeInt(input.maxPriceAgeDays,'invalid_max_age',0,30);
 const people=input.people===undefined?demo.people:safeInt(input.people,'invalid_people',1,12);
 let budgetPiasters;
 if(input.budgetPiasters!==undefined)budgetPiasters=safeInt(input.budgetPiasters,'invalid_budget',0,100_000_000);
 if(input.budgetEgp!==undefined){
  const fromEgp=egpToPiasters(input.budgetEgp);
  if(budgetPiasters!==undefined&&budgetPiasters!==fromEgp)fail('budget_mismatch');
  budgetPiasters=fromEgp;
 }
 if(budgetPiasters===undefined)fail('invalid_budget');
 const {durationDays,durationPreset}=resolveDuration(
  input.durationPreset===undefined&&input.durationDays===undefined?{durationPreset:'one_week'}:input);
 const {mealsPerDay,meals}=resolveMeals(
  input.mealsPerDay===undefined&&input.meals===undefined?{mealsPerDay:3}:input);
 const slots=buildPlanSlots({startDate,durationDays,meals});
 const ingredients=input.ingredients??demo.ingredients;
 const recipes=input.recipes??demo.recipes;
 const stores=input.stores??demo.stores;
 const pantry=input.pantry??demo.pantry;
 const allowTwoStores=input.allowTwoStores===undefined?true:input.allowTwoStores;
 if(typeof allowTwoStores!=='boolean')fail('invalid_allow_two_stores');
 if(input.tools!==undefined&&input.equipment!==undefined&&
  JSON.stringify([...tokenSet(input.tools,'invalid_tools')].sort())!==
  JSON.stringify([...tokenSet(input.equipment,'invalid_tools')].sort()))
  fail('tools_equipment_mismatch');
 const filtered=filterRecipesForCoreFlow({ingredients,recipes,
  tools:input.tools??input.equipment??demo.equipment,allergies:input.allergies??[],
  dislikedCategories:input.dislikedCategories??[],
  dislikedDishIds:[...(input.dislikedDishIds??[]),...(input.dislikedDishes??[])],
  dislikedIngredientIds:[...(input.dislikedIngredientIds??[]),
   ...(input.dislikedIngredients??[]),...(input.dislikes??[])]});
 const ingredientsById=indexById(ingredients,'invalid_ingredients');
 const recipesById=indexById(recipes,'invalid_recipes');
 const endDate=slots.at(-1).date;
 const useEngine=slots.length<=6&&filtered.eligible.length<=12&&ingredients.length<=40&&
  Array.isArray(stores)&&stores.length<=5&&dateMs(endDate)<=asOfMs+6*DAY;
 let status,classification,best,minimumFeasiblePiasters=null,budgetGapPiasters=null,guidance=[];
 let diagnostics;
 if(useEngine){
  const result=solveMealBudget({asOf,maxPriceAgeDays,people,budgetPiasters,
   equipment:filtered.tools,allergies:filtered.allergies,
   dislikes:expandCategoryDislikes(filtered.dislikedCategories,ingredients)
    .concat(filtered.dislikedIngredientIds).filter((v,i,a)=>a.indexOf(v)===i),
   allowTwoStores,ingredients:ingredients.map(stripCategoryFields),
   recipes:filtered.eligible.map(stripCategoryFields),slots,pantry:clone(pantry),stores:clone(stores)});
  status=result.status;classification=result.classification;guidance=result.guidance;
  minimumFeasiblePiasters=result.minimumFeasiblePiasters;
  budgetGapPiasters=result.budgetGapPiasters;
  best=result.best?{plan:result.best.plan.map(entry=>({...entry,
    equipment:[...tokenSet(recipesById.get(entry.recipe).equipment??[],'invalid_recipe_equipment')].sort(compare)})),
   shoppingNeeds:result.best.shoppingNeeds,pantryUsed:result.best.pantryUsed,
   totalPiasters:result.best.totalPiasters,carts:result.best.carts}:null;
  diagnostics={mode:'engine',searchComplete:result.diagnostics.searchComplete,
   evaluatedMenus:result.diagnostics.evaluatedMenus,missingSlots:result.diagnostics.missingSlots,
   missingIngredients:result.diagnostics.missingIngredients,missingInputs:result.diagnostics.missingInputs,
   unavailableOffers:result.diagnostics.unavailableOffers,pantryIgnored:[],
   twoStoreComparison:allowTwoStores?'engine_exact':'not_requested',lowerBoundPiasters:null};
 }else{
  const {stores:valid,unavailable}=validStores(stores,ingredientsById,asOfMs,maxPriceAgeDays);
  const solved=solveExtended({slots,meals,eligible:filtered.eligible,ingredientsById,people,
   pantry,stores:valid,unavailable,allowTwoStores,lastSlotDate:endDate});
  best=solved.best;guidance=solved.guidance;
  diagnostics={mode:solved.diagnostics.searchComplete?'extended_exact':'extended_greedy',
   unavailableOffers:unavailable,...solved.diagnostics,
   lowerBoundPiasters:solved.diagnostics.lowerBoundPiasters??null};
  if(!best){status=solved.status;classification=solved.classification}
  else if(best.totalPiasters<=budgetPiasters){
   status='within_budget';classification='feasible';budgetGapPiasters=0;
   minimumFeasiblePiasters=diagnostics.searchComplete?best.totalPiasters:null;
  }else if(diagnostics.searchComplete){
   status='over_budget';classification='infeasible';
   minimumFeasiblePiasters=best.totalPiasters;
   budgetGapPiasters=best.totalPiasters-budgetPiasters;
   guidance=['increase_budget_by_gap','reduce_duration_or_meals_yourself','never_relax_allergy'];
  }else if(diagnostics.lowerBoundPiasters!==null&&diagnostics.lowerBoundPiasters>budgetPiasters){
   status='over_budget';classification='infeasible';
   budgetGapPiasters=null; // proven over, exact gap unproven
   guidance=['increase_budget','reduce_duration_or_meals_yourself','never_relax_allergy'];
  }else{
   status='no_plan_found_within_budget';classification='not_computable';
   diagnostics.foundOverByPiasters=best.totalPiasters-budgetPiasters;
   guidance=['increase_budget_or_reduce_scope','minimum_unproven','never_relax_allergy'];
  }
 }
 // Internal invariants, verified before anything is reported: the plan
 // fills exactly duration x meals/day slots, every planned recipe uses
 // only available tools, and the basket buys at least every shopping need
 // with lines that sum to the reported total.
 const toolSet=new Set(filtered.tools);
 let toolsOnlyVerified=null,basketCoversAllNeeds=null;
 if(best){
  if(best.plan.length!==durationDays*mealsPerDay)fail('core_flow_invariant_slots');
  toolsOnlyVerified=best.plan.every(entry=>entry.equipment.every(t=>toolSet.has(t)));
  if(!toolsOnlyVerified)fail('core_flow_invariant_tools');
  const bought=new Map();
  let cartsTotal=0;
  for(const cart of best.carts){
   cartsTotal+=cart.totalPiasters;
   if(cart.totalPiasters!==cart.subtotalPiasters+cart.deliveryPiasters)fail('core_flow_invariant_total');
   for(const line of cart.lines)bought.set(line.ingredient,(bought.get(line.ingredient)??0)+line.bought);
  }
  if(cartsTotal!==best.totalPiasters)fail('core_flow_invariant_total');
  basketCoversAllNeeds=best.shoppingNeeds.every(need=>(bought.get(need.ingredient)??0)>=need.amount);
  if(!basketCoversAllNeeds)fail('core_flow_invariant_basket');
 }
 return {
  status,classification,feasibleWithinBudget:best!==null&&best.totalPiasters<=budgetPiasters,
  budgetPiasters,budgetEgp:formatEgp(budgetPiasters),people,
  durationDays,durationPreset,mealsPerDay,meals,startDate,endDate,asOf,
  requestedSlots:slots,plan:best?.plan??[],
  basket:{carts:best?.carts??[],shoppingNeeds:best?.shoppingNeeds??[],pantryUsed:best?.pantryUsed??[],
   totalPiasters:best?.totalPiasters??null,priceLabel:'fictional',syntheticOnly:true,
   disclaimer:FICTIONAL_PRICE_DISCLAIMER},
  totalPiasters:best?.totalPiasters??null,
  totalEgp:best?formatEgp(best.totalPiasters):null,
  remainingPiasters:best?budgetPiasters-best.totalPiasters:null,
  minimumFeasiblePiasters,budgetGapPiasters,
  lowerBoundPiasters:diagnostics.lowerBoundPiasters??null,
  tools:filtered.tools,dislikedCategories:filtered.dislikedCategories,
  dislikedDishIds:filtered.dislikedDishIds,dislikedIngredientIds:filtered.dislikedIngredientIds,
  excludedRecipes:filtered.excluded,
  diagnostics:{...diagnostics,toolsOnlyVerified,basketCoversAllNeeds},
  guidance,
  priceLabel:'fictional',syntheticOnly:true,disclaimer:FICTIONAL_PRICE_DISCLAIMER,
  priceSources:{active:(Array.isArray(stores)?stores:[]).map(s=>({store:s.id,priceLabel:'fictional'})),
   planned:PLANNED_PRICE_SOURCES},
 };
}
export const solveCoreFlow=planMealsWithinBudget;
