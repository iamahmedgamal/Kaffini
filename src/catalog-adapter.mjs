/** Bounded explicit adapter. Never silently truncate a catalog or mix original store prices into expanded recipes. */
export const MAX_CANDIDATES=12;
export const MAX_CATALOG_INGREDIENTS=500;
export const MAX_CATALOG_RECIPES=500;
export const MAX_RECIPE_ITEMS=50;
const MAX_ISSUES=100,MAX_NAME=120,MAX_STEP=500,MAX_TEXT=500,MAX_AMOUNT=1_000_000;
const UNITS=new Set(['g','ml','unit']),MEALS=new Set(['breakfast','lunch','dinner']),ROLES=new Set(['main','light']);
// Closed vocabularies: a typo'd allergen/equipment/state must fail validation,
// never silently become a tag no allergy declaration or kitchen can match.
// Allergens are the FDA major nine plus 'gluten' and the separate 'fava' tag.
const ALLERGENS=new Set(['milk','egg','fish','crustacean_shellfish','tree_nuts','peanut','wheat','soy','sesame','gluten','fava']);
const EQUIPMENT=new Set(['stove','oven','fridge','food_thermometer']);
const STATES=new Set(['cooked_drained','ready_to_eat','raw_edible','ready_to_use','dry_raw','dry','frozen']);
const SOURCE_HOSTS=new Set(['www.fda.gov','medlineplus.gov','ask.fsis.usda.gov','www.food.gov.uk']);
// This adapter serves exactly one fictional draft catalog. Its draft marking
// is required verbatim, so deleting or "upgrading" a label is invalid data,
// not a kitchen-validated or priced catalog.
export const CATALOG_SCHEMA_VERSION='kaffini-recipe-catalog-0.1';
export const CATALOG_DATA_MODE='original_draft_not_kitchen_validated';
export const RECIPE_PROVENANCE='original_kaffini_draft_not_kitchen_validated';
const FORBIDDEN=new Set(['__proto__','constructor','prototype']);
const ID=/^[a-z][a-z0-9_-]{0,39}$/;
const UNSAFE_TEXT=/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
const TOP_FIELDS=new Set(['schemaVersion','dataMode','language','ingredients','recipes','policy','sources']);
const INGREDIENT_FIELDS=new Set(['id','ar','en','unit','allergens','state','packageLabelRequired']);
const RECIPE_FIELDS=new Set(['id','ar','en','meals','equipment','servings','cookMinutesEstimate','waterMl','items','steps','recipeRole','knownAllergens','unknownAllergenIngredientIds','checkActualLabels','crossContactUnknown','containsFava','nutrition','nutritionStatus','price','priceStatus','leftoverDays','leftoverPolicy','provenance']);
const ITEM_FIELDS=new Set(['ingredient','amount','unit']);
const POLICY_FIELDS=new Set(['quantity','servings','water','leftovers','price','nutrition','allergens','fava']);
const SOURCE_FIELDS=new Set(['allergens','g6pd','leftovers','reheat','rice','poultry']);
// Plain object only, by prototype-chain shape rather than identity so a
// plain object cloned in another realm (structuredClone across a vm/bundle
// boundary) still counts; class/Date/Map instances never do.
const isRecord=v=>{if(!v||typeof v!=='object'||Array.isArray(v))return false;const p=Object.getPrototypeOf(v);return p===null||Object.getPrototypeOf(p)===null};
const isId=v=>typeof v==='string'&&v.length<=40&&ID.test(v)&&!FORBIDDEN.has(v);
const isIntIn=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const isText=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!UNSAFE_TEXT.test(v);
// Names are single-language: an Arabic name carries no Latin letters and an
// English name no Arabic script, so neither side is a mixed-language label.
const isName=(v,lang)=>isText(v,MAX_NAME)&&(lang==='ar'
 ?/\p{Script=Arabic}/u.test(v)&&!/[A-Za-z]/.test(v)
 :/[A-Za-z]/.test(v)&&!/\p{Script=Arabic}/u.test(v));
// Duplicate-name key: case/whitespace/diacritic/tatweel variants of one name are one name.
const nameKey=v=>v.normalize('NFKC').replace(/[\u0640\u064b-\u0652\u0670]/g,'')
 .replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[إأآ]/g,'ا').replace(/ؤ/g,'و').replace(/ئ/g,'ي')
 .replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim().toLowerCase();
const sameList=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
const fail=code=>{const error=new TypeError(code);error.code=code;throw error};
/**
 * Own enumerable data properties only, as a plain snapshot. Inherited values
 * (including a polluted Object.prototype), accessors, symbol keys and
 * non-enumerable fields never count as catalog data; they are reported.
 * Returns null for a non-record. Unknown/forbidden keys are reported here so
 * no caller ever recurses into, spreads, or merges an unvetted object.
 */
function snapshot(value,fields,id,add){
 if(!isRecord(value))return null;
 const out=Object.create(null); // reads below must not see a polluted Object.prototype either
 for(const key of Reflect.ownKeys(value)){
  if(typeof key!=='string'){add({code:'unknown_field',id,field:'symbol'});continue}
  if(FORBIDDEN.has(key)){add({code:'forbidden_key',id,field:key});continue}
  if(!fields.has(key)){add({code:'unknown_field',id,field:key});continue}
  const descriptor=Object.getOwnPropertyDescriptor(value,key);
  if(!descriptor||!('value' in descriptor)||!descriptor.enumerable){add({code:'invalid_field',id,field:key});continue}
  out[key]=descriptor.value;
 }
 return out;
}
const arrayShapeOk=(value,id,field,add)=>{
 if(!Array.isArray(value))return false;
 // Extra own keys on an array are hidden data, not catalog entries. Holes and
 // accessor elements are malformed too: every/some skip holes, so a sparse
 // allergens/meals/equipment list used to validate as if complete, and an
 // accessor element could return one entry for validation and another later.
 let seen=0;
 for(const key of Reflect.ownKeys(value)){
  if(key==='length')continue;
  if(typeof key==='string'&&FORBIDDEN.has(key)){add({code:'forbidden_key',id,field:key});continue}
  if(typeof key!=='string'||!/^(0|[1-9]\d*)$/.test(key)||Number(key)>=value.length){add({code:'unknown_field',id,field});continue}
  const descriptor=Object.getOwnPropertyDescriptor(value,key);
  if(!descriptor||!('value' in descriptor)||!descriptor.enumerable)add({code:'invalid_field',id,field});
  else seen++;
 }
 if(seen!==value.length)add({code:'invalid_field',id,field});
 return true;
};
// Dense own-data array (no holes, accessor elements or extra keys), as a copy
// read exactly once; null when malformed. Used for every list the adapter
// accepts from a caller, not just the catalog document itself.
const denseList=(value,max)=>{
 if(!Array.isArray(value)||value.length>max)return null;
 const out=new Array(value.length);let seen=0;
 for(const key of Reflect.ownKeys(value)){
  if(key==='length')continue;
  if(typeof key!=='string'||!/^(0|[1-9]\d*)$/.test(key)||Number(key)>=value.length)return null;
  const descriptor=Object.getOwnPropertyDescriptor(value,key);
  if(!descriptor||!('value' in descriptor)||!descriptor.enumerable)return null;
  out[Number(key)]=descriptor.value;seen++;
 }
 return seen===value.length?out:null;
};
// Elements via descriptors only (undefined for holes/accessors, which
// arrayShapeOk has already reported): validation itself never invokes a getter.
const descriptorList=value=>{
 if(!Array.isArray(value))return [];
 const out=new Array(value.length);
 for(let i=0;i<value.length;i++){
  const descriptor=Object.getOwnPropertyDescriptor(value,i);
  out[i]=descriptor&&'value' in descriptor&&descriptor.enumerable?descriptor.value:undefined;
 }
 return out;
};
const idListOk=(value,max)=>{
 const list=denseList(value,max);
 return list!==null&&list.every(isId)&&new Set(list).size===list.length;
};
/**
 * Structural catalog validation, run before any candidate/scope work.
 * Duplicate ingredient/recipe/item ids and duplicate Arabic/English names
 * (after normalization) are an error, never last-wins. Unknown fields and
 * prototype-pollution keys are rejected at every level; collection, string
 * and numeric ranges are bounded so a hostile or corrupt catalog cannot
 * exhaust memory or produce an unbounded issue list (capped, with an
 * 'issues_truncated' marker). Servings must be an integer in the engine's
 * 1..12 range and every item amount a finite number in (0, 1e6].
 * Draft/safety marking is required, not optional: schemaVersion, dataMode,
 * per-recipe provenance, null price/nutrition with their statuses, label and
 * cross-contact flags, zero leftover days and the complete policy/sources
 * block must all be present verbatim, so no edit can quietly drop the
 * fictional/draft label or enable automatic leftover reuse.
 * Derived allergen fields are cross-checked against the ingredients actually used:
 * knownAllergens = sorted unique union of declared allergens,
 * unknownAllergenIngredientIds = items whose ingredient allergens are null (item order),
 * containsFava = whether a fava item (by id or by 'fava' tag) is present.
 * A raw-chicken item requires 'food_thermometer' equipment and the 74°C
 * internal-temperature instruction in both languages' steps, and a raw
 * minced-meat item the same with 71°C; an oven recipe
 * must state an oven temperature (a °C value other than 74) in both.
 * Steps are single-language like names (the °C unit is the one exception in
 * Arabic steps), quantities are whole g/ml/unit amounts, and the time
 * estimate is at least one minute: a 0-minute or 0.001 g draft is corrupt
 * data, not a recipe. knownAllergens stays in the closed allergen
 * vocabulary, sorted, even when the derived cross-check below is skipped,
 * and unknownAllergenIngredientIds may only name this recipe's own items.
 * Unknown ingredient references / unit mismatches keep the existing per-recipe
 * 'invalid_ingredient' ineligibility instead of throwing here, so the derived
 * cross-check is skipped for a recipe that references an unknown ingredient.
 * Throws one stable error: code 'catalog_invalid', message naming the first
 * issue, and .issues listing every issue in deterministic input order.
 */
export function validateCatalog(catalog){
 const issues=[];let truncated=false;
 const add=issue=>{
  if(truncated)return;
  if(issues.length>=MAX_ISSUES){issues.push({code:'issues_truncated',id:null});truncated=true;return}
  issues.push(issue);
 };
 try{validate(catalog,add)}catch(error){
  // A throwing getter/proxy trap is malformed input, not a caller-visible
  // arbitrary exception. Our own issues are already collected by then.
  if(!issues.length)add({code:'invalid_catalog',id:null});
 }
 if(issues.length){
  const error=new Error(`catalog_invalid:${issues[0].code}:${issues[0].id??''}`);
  error.code='catalog_invalid';error.issues=issues;throw error;
 }
 return true;
}
function validate(catalog,add){
 const top=snapshot(catalog,TOP_FIELDS,null,add);
 if(!top||!arrayShapeOk(top.ingredients,null,'ingredients',add)||!arrayShapeOk(top.recipes,null,'recipes',add)){
  add({code:'invalid_catalog',id:null});return;
 }
 if(top.schemaVersion!==CATALOG_SCHEMA_VERSION)
  add({code:'invalid_catalog',id:null,field:'schemaVersion'});
 if(top.dataMode!==CATALOG_DATA_MODE)
  add({code:'invalid_catalog',id:null,field:'dataMode'});
 if(!(denseList(top.language,2)?.length===2&&top.language.includes('ar')&&top.language.includes('en')))
  add({code:'invalid_catalog',id:null,field:'language'});
 if(top.ingredients.length===0)add({code:'invalid_catalog',id:null,field:'ingredients'});
 if(top.recipes.length===0)add({code:'invalid_catalog',id:null,field:'recipes'});
 for(const [field,fields,check] of [
  ['policy',POLICY_FIELDS,v=>isText(v,MAX_TEXT)],
  ['sources',SOURCE_FIELDS,v=>{if(!isText(v,MAX_TEXT))return false;try{const url=new URL(v);return url.protocol==='https:'&&!url.username&&!url.password&&SOURCE_HOSTS.has(url.hostname)}catch{return false}}],
 ]){
  const record=snapshot(top[field],fields,null,add);
  if(!record){add({code:'invalid_catalog',id:null,field});continue}
  // Complete block: a dropped policy/source line is a dropped safety label.
  for(const key of fields)if(!check(record[key]))add({code:'invalid_catalog',id:null,field:`${field}.${key}`});
 }
 const ingredientsTooLarge=top.ingredients.length>MAX_CATALOG_INGREDIENTS;
 const recipesTooLarge=top.recipes.length>MAX_CATALOG_RECIPES;
 if(ingredientsTooLarge)add({code:'catalog_too_large',id:null,field:'ingredients'});
 if(recipesTooLarge)add({code:'catalog_too_large',id:null,field:'recipes'});
 const ingredients=new Map(),ingredientNames={ar:new Map(),en:new Map()};
 if(!ingredientsTooLarge)for(const raw of descriptorList(top.ingredients)){
  const ingredient=snapshot(raw,INGREDIENT_FIELDS,isId(raw?.id)?raw.id:null,add);
  if(!ingredient||!isId(ingredient.id)){add({code:'invalid_ingredient_id',id:typeof raw?.id==='string'&&raw.id.length<=40?raw.id:null});continue}
  const duplicateIngredient=ingredients.has(ingredient.id);
  if(duplicateIngredient)add({code:'duplicate_ingredient_id',id:ingredient.id});
  else ingredients.set(ingredient.id,ingredient);
  // A shadow duplicate id is one identity error; its names are not also
  // reported as duplicate names against the entry it shadows.
  for(const lang of duplicateIngredient?[]:['ar','en']){
   if(!isName(ingredient[lang],lang)){add({code:'invalid_ingredient',id:ingredient.id,field:lang});continue}
   const key=nameKey(ingredient[lang]);
   if(ingredientNames[lang].has(key))add({code:'duplicate_ingredient_name',id:ingredient.id,field:lang});
   else ingredientNames[lang].set(key,ingredient.id);
  }
  if(!UNITS.has(ingredient.unit))add({code:'invalid_ingredient',id:ingredient.id,field:'unit'});
  if(!STATES.has(ingredient.state))add({code:'invalid_ingredient',id:ingredient.id,field:'state'});
  if(typeof ingredient.packageLabelRequired!=='boolean')
   add({code:'invalid_ingredient',id:ingredient.id,field:'packageLabelRequired'});
  const allergens=ingredient.allergens;
  if(allergens!==null&&!(idListOk(allergens,32)&&allergens.every(a=>ALLERGENS.has(a))))
   add({code:'invalid_allergens',id:ingredient.id});
  // Unknown allergens are only honest alongside a required label check.
  if(allergens===null&&ingredient.packageLabelRequired!==true)
   add({code:'invalid_ingredient',id:ingredient.id,field:'packageLabelRequired'});
 }
 const recipeIds=new Set(),recipeNames={ar:new Map(),en:new Map()};
 if(!recipesTooLarge)for(const raw of descriptorList(top.recipes)){
  const recipe=snapshot(raw,RECIPE_FIELDS,isId(raw?.id)?raw.id:null,add);
  if(!recipe||!isId(recipe.id)){add({code:'invalid_recipe_id',id:typeof raw?.id==='string'&&raw.id.length<=40?raw.id:null});continue}
  const duplicateRecipe=recipeIds.has(recipe.id);
  if(duplicateRecipe)add({code:'duplicate_recipe_id',id:recipe.id});
  else recipeIds.add(recipe.id);
  for(const lang of duplicateRecipe?[]:['ar','en']){
   if(!isName(recipe[lang],lang)){add({code:'invalid_recipe',id:recipe.id,field:lang});continue}
   const key=nameKey(recipe[lang]);
   if(recipeNames[lang].has(key))add({code:'duplicate_recipe_name',id:recipe.id,field:lang});
   else recipeNames[lang].set(key,recipe.id);
  }
  if(!isIntIn(recipe.servings,1,12))add({code:'invalid_servings',id:recipe.id});
  if(!ROLES.has(recipe.recipeRole))add({code:'invalid_recipe',id:recipe.id,field:'recipeRole'});
  if(!denseList(recipe.meals,3)||recipe.meals.length===0||recipe.meals.some(m=>!MEALS.has(m))||new Set(recipe.meals).size!==recipe.meals.length)
   add({code:'invalid_recipe',id:recipe.id,field:'meals'});
  if(!(idListOk(recipe.equipment,16)&&recipe.equipment.every(x=>EQUIPMENT.has(x))))
   add({code:'invalid_recipe',id:recipe.id,field:'equipment'});
  if(!isIntIn(recipe.cookMinutesEstimate,1,1440))
   add({code:'invalid_recipe',id:recipe.id,field:'cookMinutesEstimate'});
  if(!isIntIn(recipe.waterMl,0,100_000))add({code:'invalid_recipe',id:recipe.id,field:'waterMl'});
  // Automatic leftover reuse is disabled for this catalog: 0, never 1.
  if(recipe.leftoverDays!==0)add({code:'invalid_recipe',id:recipe.id,field:'leftoverDays'});
  // Fictional/unpriced catalog: a smuggled price or nutrition claim is invalid data, not a feature.
  if(recipe.price!==null)add({code:'invalid_recipe',id:recipe.id,field:'price'});
  if(recipe.nutrition!==null)add({code:'invalid_recipe',id:recipe.id,field:'nutrition'});
  if(recipe.priceStatus!=='not_provided')add({code:'invalid_recipe',id:recipe.id,field:'priceStatus'});
  if(recipe.nutritionStatus!=='unavailable')add({code:'invalid_recipe',id:recipe.id,field:'nutritionStatus'});
  if(recipe.checkActualLabels!==true)add({code:'invalid_recipe',id:recipe.id,field:'checkActualLabels'});
  if(recipe.crossContactUnknown!==true)add({code:'invalid_recipe',id:recipe.id,field:'crossContactUnknown'});
  if(recipe.leftoverPolicy!=='manual_only_confirm_safe_storage')
   add({code:'invalid_recipe',id:recipe.id,field:'leftoverPolicy'});
  if(recipe.provenance!==RECIPE_PROVENANCE)add({code:'invalid_recipe',id:recipe.id,field:'provenance'});
  let stepText=null;
  {
   const steps=snapshot(recipe.steps,new Set(['ar','en']),recipe.id,add);
   // Single-language like names: English steps carry no Arabic script and
   // Arabic steps no Latin letters beyond a temperature's °C unit, so a
   // half-translated instruction cannot pass as a bilingual recipe.
   const stepOk=(s,lang)=>isText(s,MAX_STEP)&&(lang==='ar'
    ?/\p{Script=Arabic}/u.test(s)&&!/[A-Za-z]/.test(s.replace(/\d+(?:\.\d+)?°C/g,''))
    :/[A-Za-z]/.test(s)&&!/\p{Script=Arabic}/u.test(s));
   const stepsOk=steps&&['ar','en'].every(lang=>denseList(steps[lang],50)&&steps[lang].length>=1&&steps[lang].every(s=>stepOk(s,lang)))&&steps.ar.length===steps.en.length;
   if(!stepsOk)add({code:'invalid_recipe',id:recipe.id,field:'steps'});
   else stepText={ar:steps.ar.join(' '),en:steps.en.join(' ')};
  }
  if(!(idListOk(recipe.knownAllergens,32)&&recipe.knownAllergens.every(a=>ALLERGENS.has(a))
   &&sameList(recipe.knownAllergens,[...recipe.knownAllergens].sort())))
   add({code:'invalid_recipe',id:recipe.id,field:'knownAllergens'});
  if(!idListOk(recipe.unknownAllergenIngredientIds,MAX_RECIPE_ITEMS))add({code:'invalid_recipe',id:recipe.id,field:'unknownAllergenIngredientIds'});
  if(typeof recipe.containsFava!=='boolean')add({code:'invalid_recipe',id:recipe.id,field:'containsFava'});
  if(!arrayShapeOk(recipe.items,recipe.id,'items',add)||recipe.items.length===0||recipe.items.length>MAX_RECIPE_ITEMS){
   add({code:'invalid_items',id:recipe.id});continue;
  }
  const seenItems=new Set();let allKnown=!ingredientsTooLarge;const items=[];
  for(const rawItem of descriptorList(recipe.items)){
   const item=snapshot(rawItem,ITEM_FIELDS,recipe.id,add);
   if(!item){add({code:'invalid_item',id:recipe.id});allKnown=false;continue}
   items.push(item);
   if(!isId(item.ingredient))add({code:'invalid_item',id:recipe.id,field:'ingredient',ingredient:typeof item.ingredient==='string'&&item.ingredient.length<=40?item.ingredient:null});
   if(seenItems.has(item.ingredient))add({code:'duplicate_recipe_item',id:recipe.id,ingredient:item.ingredient??null});
   else seenItems.add(item.ingredient);
   // Canonical quantities are whole amounts in every unit: never 0.5 egg,
   // and never a 0.001 g pinch no shopping list can buy or a cook measure.
   if(typeof item.amount!=='number'||!Number.isSafeInteger(item.amount)||item.amount<=0||item.amount>MAX_AMOUNT)
    add({code:'invalid_quantity',id:recipe.id,ingredient:item.ingredient??null});
   if(!UNITS.has(item.unit))add({code:'invalid_item',id:recipe.id,field:'unit',ingredient:item.ingredient??null});
   if(!ingredients.has(item.ingredient))allKnown=false;
  }
  // Even when the derived cross-check below is skipped for an unknown
  // ingredient reference, the unknown-allergen list may only name items
  // this recipe actually uses; a stray id would misstate what is unknown.
  if(Array.isArray(recipe.unknownAllergenIngredientIds)
   &&recipe.unknownAllergenIngredientIds.some(id=>!seenItems.has(id)))
   add({code:'invalid_recipe',id:recipe.id,field:'unknownAllergenIngredientIds'});
  if(stepText){
   // The thermometer equipment alone is not the instruction: a chicken
   // recipe whose steps dropped the 74°C check, or an oven recipe with no
   // oven temperature, is an incomplete draft, not a usable one.
   const temps=lang=>[...stepText[lang].matchAll(/(\d+(?:\.\d+)?)°C/g)].map(m=>m[1]);
   if(items.some(item=>item.ingredient==='chicken')
    &&!(['ar','en'].every(lang=>temps(lang).includes('74'))))
    add({code:'invalid_recipe',id:recipe.id,field:'steps'});
   if(items.some(item=>item.ingredient==='minced_meat')
    &&!(['ar','en'].every(lang=>temps(lang).includes('71'))))
    add({code:'invalid_recipe',id:recipe.id,field:'steps'});
   if(Array.isArray(recipe.equipment)&&recipe.equipment.includes('oven')
    &&!(['ar','en'].every(lang=>temps(lang).some(t=>t!=='74'))))
    add({code:'invalid_recipe',id:recipe.id,field:'steps'});
  }
  if(allKnown&&items.length===recipe.items.length){
   const known=new Set(),unknown=[];
   for(const item of items){
    const allergens=ingredients.get(item.ingredient).allergens;
    if(allergens===null){if(!unknown.includes(item.ingredient))unknown.push(item.ingredient)}
    else if(Array.isArray(allergens))for(const a of allergens)if(isId(a))known.add(a);
   }
   const expectedKnown=[...known].sort();
   if(!sameList(recipe.knownAllergens,expectedKnown))
    add({code:'allergen_derived_mismatch',id:recipe.id,field:'knownAllergens',expected:expectedKnown,actual:Array.isArray(recipe.knownAllergens)?recipe.knownAllergens:null});
   if(!sameList(recipe.unknownAllergenIngredientIds,unknown))
    add({code:'allergen_derived_mismatch',id:recipe.id,field:'unknownAllergenIngredientIds',expected:unknown,actual:Array.isArray(recipe.unknownAllergenIngredientIds)?recipe.unknownAllergenIngredientIds:null});
   const expectedFava=items.some(item=>item.ingredient==='fava'
    ||(Array.isArray(ingredients.get(item.ingredient).allergens)&&ingredients.get(item.ingredient).allergens.includes('fava')));
   if(items.some(item=>item.ingredient==='chicken'||item.ingredient==='minced_meat')&&Array.isArray(recipe.equipment)&&!recipe.equipment.includes('food_thermometer'))
    add({code:'invalid_recipe',id:recipe.id,field:'equipment'});
   if(recipe.containsFava!==expectedFava)
    add({code:'allergen_derived_mismatch',id:recipe.id,field:'containsFava',expected:expectedFava,actual:typeof recipe.containsFava==='boolean'?recipe.containsFava:null});
  }
 }
}
// Same token form as the engine, so a declared allergy/equipment/dislike
// cannot miss its catalog match through case, fullwidth letters, combining
// marks, zero-width/bidi characters, or space/hyphen vs underscore spelling.
const token=value=>value.normalize('NFKD')
 .replace(/[\u0300-\u036f\u00ad\u0640\u064b-\u065f\u0670\u06d6-\u06ed\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,'')
 .trim().toLowerCase().replace(/[\s\-_.]+/g,'_').replace(/^_+|_+$/g,'');
function preferenceSet(preferences,field,vocab){
 // Own enumerable data only: an inherited/polluted-prototype value never
 // supplies equipment or allergies, and an accessor is never invoked.
 const descriptor=Object.getOwnPropertyDescriptor(preferences,field);
 if(!descriptor)return new Set();
 if(!('value' in descriptor)||!descriptor.enumerable)fail('invalid_catalog_preferences');
 if(descriptor.value===undefined)return new Set();
 // Dense-checked: some/map skip holes, so allergies:[,] used to read as
 // "no allergies declared" and fail open.
 const list=denseList(descriptor.value,100);
 if(!list||list.some(x=>typeof x!=='string'||x.length>40))fail('invalid_catalog_preferences');
 const out=new Set();
 for(const x of list){
  const t=token(x);
  // Closed vocabulary where one exists: a typo'd allergy ('sesam') used to
  // match nothing and fail open, and a typo'd equipment token silently
  // excluded every recipe needing the real thing. Dislikes stay open ids
  // (they may name an ingredient outside this catalog).
  if(!t||t.length>40||UNSAFE_TEXT.test(t)||(vocab&&!vocab.has(t)))fail('invalid_catalog_preferences');
  out.add(t);
 }
 return out;
}
function catalogCandidatesImpl(catalog,preferences={}){
 validateCatalog(catalog);
 if(!isRecord(preferences)||Reflect.ownKeys(preferences).some(k=>typeof k!=='string'||!['equipment','allergies','dislikes'].includes(k)))
  fail('invalid_catalog_preferences');
 const equip=preferenceSet(preferences,'equipment',EQUIPMENT),allergy=preferenceSet(preferences,'allergies',ALLERGENS),dislike=preferenceSet(preferences,'dislikes');
 const ingredients=new Map(catalog.ingredients.map(x=>[x.id,x]));
 return catalog.recipes.map(r=>{
  const reasons=[];
  if(r.recipeRole!=='main')reasons.push('light_not_full_meal');
  const missingEquipment=r.equipment.filter(x=>!equip.has(x));
  if(missingEquipment.length)reasons.push('missing_equipment');
  const disliked=[],known=[],unknown=[];
  for(const item of r.items){
   const i=ingredients.get(item.ingredient);
   if(!i||i.unit!==item.unit){reasons.push('invalid_ingredient');continue}
   if(dislike.has(token(i.id)))disliked.push(i.id);
   if(allergy.size){if(i.allergens===null)unknown.push(i.id);else if(i.allergens.some(a=>allergy.has(token(a))))known.push(i.id)}
  }
  if(disliked.length)reasons.push('disliked_ingredient');
  if(known.length)reasons.push('declared_allergen');
  if(unknown.length)reasons.push('unknown_allergen');
  // Each candidate owns its recipe copy: mutating it must not corrupt the
  // shared catalog for the next caller. Validation above has already proven
  // every field/element is own plain data, so the clone invokes no getter.
  return {recipe:structuredClone(r),eligible:reasons.length===0,reasons:[...new Set(reasons)],missingEquipment,disliked,known,unknown};
 });
}
const isDate=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const ms=Date.parse(v+'T00:00:00Z');
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
};
function catalogScopeImpl(catalog,rawSelectedIds,preferences,rawSlots){
 // Dense own-data snapshots, read once: a sparse selection/slot list used to
 // slip past some/filter (slots:[,] reported ok with no slot covered), and an
 // accessor date/meal could change between validation and the uncovered list.
 const selectedIds=denseList(rawSelectedIds,1000);
 if(!selectedIds||selectedIds.some(id=>typeof id!=='string'||id.length>40||UNSAFE_TEXT.test(id)))
  fail('invalid_catalog_selection');
 const slotList=denseList(rawSlots,100);
 if(!slotList)fail('invalid_catalog_slots');
 const slots=slotList.map(s=>{
  const snap=snapshot(s,new Set(['date','meal']),null,()=>{});
  if(!snap||Object.keys(snap).length!==2||Reflect.ownKeys(s).length!==2||!isDate(snap.date)||!MEALS.has(snap.meal))fail('invalid_catalog_slots');
  return {date:snap.date,meal:snap.meal};
 });
 const candidates=catalogCandidatesImpl(catalog,preferences),map=new Map(candidates.map(c=>[c.recipe.id,c]));
 const invalid=[],seen=new Set();
 for(const id of selectedIds){
  if(seen.has(id)){invalid.push({id,reason:'duplicate_selection'});continue}seen.add(id);
  const c=map.get(id);if(!c)invalid.push({id,reason:'unknown_recipe'});else if(!c.eligible)invalid.push({id,reason:'ineligible_recipe',reasons:c.reasons});
 }
 const selected=selectedIds.map(id=>map.get(id)).filter(Boolean);
 const available=selected.filter(c=>c.eligible);
 const uncovered=slots.filter(s=>!available.some(c=>c.recipe.meals.includes(s.meal))).map(({date,meal})=>({date,meal}));
 return {count:selectedIds.length,limit:MAX_CANDIDATES,mainCount:candidates.filter(c=>c.recipe.recipeRole==='main').length,lightCount:candidates.filter(c=>c.recipe.recipeRole!=='main').length,
 eligibleCount:candidates.filter(c=>c.eligible).length,candidates,selected,invalid,uncovered,
 ok:selectedIds.length>0&&selectedIds.length<=MAX_CANDIDATES&&!invalid.length&&slots.length>0&&!uncovered.length};
}
const BASE_FIELDS=new Set(['asOf','maxPriceAgeDays','people','budgetPiasters','equipment','allergies','dislikes','allowTwoStores','ingredients','recipes','slots','pantry','stores']);
function applyCatalogScopeImpl(base,catalog,rawSelectedIds){
 // Snapshot the base once, known fields only: a getter must not declare no
 // allergies for the scope check and ['sesame'] for the model (or the reverse),
 // and an unknown/typo'd field must not ride into the engine model.
 const snap=snapshot(base,BASE_FIELDS,null,()=>{});
 if(!snap||Object.keys(snap).length!==Reflect.ownKeys(base).length)fail('invalid_catalog_base');
 const selectedIds=denseList(rawSelectedIds,1000);
 if(!selectedIds)fail('invalid_catalog_selection');
 const report=catalogScopeImpl(catalog,selectedIds,{equipment:snap.equipment,allergies:snap.allergies,dislikes:snap.dislikes},snap.slots);
 if(!report.ok){const error=new Error('catalog_scope_invalid');error.code='catalog_scope_invalid';error.report=report;throw error}
 // Preserve all user constraints, never replace missing expanded-catalog pricing with initial fixture offers.
 // Only explicitly selected <=12 main recipes, and only the catalog
 // ingredients they (or the pantry lots) actually use, in catalog order:
 // the catalog scales toward 500 recipes / hundreds of ingredients while
 // the engine model stays bounded (40 ingredients), so shipping the whole
 // catalog into every plan would break solving as the catalog grows.
 // Constraint arrays are cloned from the same snapshot the scope check used,
 // so later mutation of the caller's base cannot rewrite the model.
 let pantry;try{pantry=structuredClone(snap.pantry)}catch{fail('invalid_catalog_base')}
 const needed=new Set(report.selected.flatMap(c=>c.recipe.items.map(item=>item.ingredient)));
 if(Array.isArray(pantry))for(const lot of pantry)if(lot&&typeof lot.ingredient==='string')needed.add(lot.ingredient);
 const model={asOf:snap.asOf,maxPriceAgeDays:snap.maxPriceAgeDays,people:snap.people,budgetPiasters:snap.budgetPiasters,
  equipment:structuredClone(snap.equipment),allergies:structuredClone(snap.allergies),dislikes:structuredClone(snap.dislikes),
  slots:structuredClone(snap.slots),pantry,
  ingredients:structuredClone(catalog.ingredients.filter(ingredient=>needed.has(ingredient.id))),
  recipes:report.selected.map(c=>structuredClone(c.recipe)),stores:[],allowTwoStores:false};
 return {model,scope:{selectedIds:[...selectedIds],count:report.count,mainCount:report.mainCount,lightCount:report.lightCount,priceMode:'unpriced_catalog',dataMode:catalog.dataMode}};
}

// A throwing proxy trap in caller-supplied preferences/selection/slots/base
// is malformed input with one stable code, never a raw arbitrary exception;
// catalog_invalid and catalog_scope_invalid (with its report) pass through.
const stable=(fn,code)=>{try{return fn()}catch(error){
 if(error&&(error.code===error.message||error.code==='catalog_invalid'))throw error;
 fail(code);
}};
export function catalogCandidates(catalog,preferences={}){
 return stable(()=>catalogCandidatesImpl(catalog,preferences),'invalid_catalog_preferences');
}
export function catalogScope(catalog,selectedIds,preferences,slots){
 return stable(()=>catalogScopeImpl(catalog,selectedIds,preferences,slots),'invalid_catalog_scope');
}
export function applyCatalogScope(base,catalog,selectedIds){
 return stable(()=>applyCatalogScopeImpl(base,catalog,selectedIds),'invalid_catalog_base');
}
