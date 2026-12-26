/** Bounded explicit adapter. Never silently truncate a catalog or mix original store prices into expanded recipes. */
export const MAX_CANDIDATES=12;
const set=v=>new Set((v??[]).map(x=>String(x).trim().toLowerCase()));
const isId=v=>typeof v==='string'&&v.trim()!==''&&v.trim()===v;
const sameList=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
/**
 * Structural catalog validation, run before any candidate/scope work.
 * Duplicate ingredient/recipe/item ids are an error, never last-wins.
 * Servings must be a positive integer and every item amount a finite number > 0.
 * Derived allergen fields are cross-checked against the ingredients actually used:
 * knownAllergens = sorted unique union of declared allergens,
 * unknownAllergenIngredientIds = items whose ingredient allergens are null (item order),
 * containsFava = whether a fava item is present.
 * Unknown ingredient references / unit mismatches keep the existing per-recipe
 * 'invalid_ingredient' ineligibility instead of throwing here, so the derived
 * cross-check is skipped for a recipe that references an unknown ingredient.
 * Throws one stable error: code 'catalog_invalid', message naming the first
 * issue, and .issues listing every issue in deterministic input order.
 */
export function validateCatalog(catalog){
 const issues=[];
 if(!catalog||typeof catalog!=='object'||!Array.isArray(catalog.ingredients)||!Array.isArray(catalog.recipes))
  issues.push({code:'invalid_catalog',id:null});
 else{
  const ingredients=new Map();
  for(const ingredient of catalog.ingredients){
   if(!ingredient||typeof ingredient!=='object'||!isId(ingredient.id)){issues.push({code:'invalid_ingredient_id',id:ingredient?.id??null});continue}
   if(ingredients.has(ingredient.id))issues.push({code:'duplicate_ingredient_id',id:ingredient.id});
   else ingredients.set(ingredient.id,ingredient);
   const allergens=ingredient.allergens;
   if(allergens!==null&&(!Array.isArray(allergens)||allergens.some(a=>!isId(a)||a!==a.trim().toLowerCase())||new Set(allergens).size!==allergens.length))
    issues.push({code:'invalid_allergens',id:ingredient.id});
  }
  const recipeIds=new Set();
  for(const recipe of catalog.recipes){
   if(!recipe||typeof recipe!=='object'||!isId(recipe.id)){issues.push({code:'invalid_recipe_id',id:recipe?.id??null});continue}
   if(recipeIds.has(recipe.id))issues.push({code:'duplicate_recipe_id',id:recipe.id});
   else recipeIds.add(recipe.id);
   if(!Number.isInteger(recipe.servings)||recipe.servings<=0)issues.push({code:'invalid_servings',id:recipe.id});
   for(const field of ['equipment','meals'])if(!Array.isArray(recipe[field]))issues.push({code:'invalid_recipe',id:recipe.id,field});
   if(!Array.isArray(recipe.items)||recipe.items.length===0){issues.push({code:'invalid_items',id:recipe.id});continue}
   const seenItems=new Set();let allKnown=true;
   for(const item of recipe.items){
    const ingredientId=item?.ingredient;
    if(seenItems.has(ingredientId))issues.push({code:'duplicate_recipe_item',id:recipe.id,ingredient:ingredientId??null});
    else seenItems.add(ingredientId);
    if(typeof item?.amount!=='number'||!Number.isFinite(item.amount)||item.amount<=0)
     issues.push({code:'invalid_quantity',id:recipe.id,ingredient:ingredientId??null});
    if(!ingredients.has(ingredientId))allKnown=false;
   }
   if(allKnown){
    const known=new Set(),unknown=[];
    for(const item of recipe.items){
     const allergens=ingredients.get(item.ingredient).allergens;
     if(allergens===null){if(!unknown.includes(item.ingredient))unknown.push(item.ingredient)}
     else if(Array.isArray(allergens))for(const a of allergens)known.add(a);
    }
    const expectedKnown=[...known].sort();
    if(!sameList(recipe.knownAllergens,expectedKnown))
     issues.push({code:'allergen_derived_mismatch',id:recipe.id,field:'knownAllergens',expected:expectedKnown,actual:recipe.knownAllergens??null});
    if(!sameList(recipe.unknownAllergenIngredientIds,unknown))
     issues.push({code:'allergen_derived_mismatch',id:recipe.id,field:'unknownAllergenIngredientIds',expected:unknown,actual:recipe.unknownAllergenIngredientIds??null});
    const expectedFava=recipe.items.some(item=>item.ingredient==='fava');
    if(recipe.containsFava!==expectedFava)
     issues.push({code:'allergen_derived_mismatch',id:recipe.id,field:'containsFava',expected:expectedFava,actual:recipe.containsFava??null});
   }
  }
 }
 if(issues.length){
  const error=new Error(`catalog_invalid:${issues[0].code}:${issues[0].id??''}`);
  error.code='catalog_invalid';error.issues=issues;throw error;
 }
 return true;
}
export function catalogCandidates(catalog,{equipment=[],allergies=[],dislikes=[]}={}){
 validateCatalog(catalog);
 const equip=set(equipment),allergy=set(allergies),dislike=set(dislikes),ingredients=new Map(catalog.ingredients.map(x=>[x.id,x]));
 return catalog.recipes.map(r=>{
  const reasons=[];
  if(r.recipeRole!=='main')reasons.push('light_not_full_meal');
  const missingEquipment=r.equipment.filter(x=>!equip.has(x));
  if(missingEquipment.length)reasons.push('missing_equipment');
  const disliked=[],known=[],unknown=[];
  for(const item of r.items){
   const i=ingredients.get(item.ingredient);
   if(!i||i.unit!==item.unit){reasons.push('invalid_ingredient');continue}
   if(dislike.has(i.id))disliked.push(i.id);
   if(allergy.size){if(i.allergens===null)unknown.push(i.id);else if(i.allergens.some(a=>allergy.has(a.trim().toLowerCase())))known.push(i.id)}
  }
  if(disliked.length)reasons.push('disliked_ingredient');
  if(known.length)reasons.push('declared_allergen');
  if(unknown.length)reasons.push('unknown_allergen');
  return {recipe:r,eligible:reasons.length===0,reasons:[...new Set(reasons)],missingEquipment,disliked,known,unknown};
 });
}
export function catalogScope(catalog,selectedIds,preferences,slots){
 const candidates=catalogCandidates(catalog,preferences),map=new Map(candidates.map(c=>[c.recipe.id,c]));
 const invalid=[],seen=new Set();
 if(!Array.isArray(selectedIds))throw new TypeError('invalid_catalog_selection');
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
export function applyCatalogScope(base,catalog,selectedIds){
 const report=catalogScope(catalog,selectedIds,{equipment:base.equipment,allergies:base.allergies,dislikes:base.dislikes},base.slots);
 if(!report.ok){const error=new Error('catalog_scope_invalid');error.code='catalog_scope_invalid';error.report=report;throw error}
 // Preserve all user constraints, never replace missing expanded-catalog pricing with initial fixture offers.
 // All 33 ingredients (canonical, exact source); only explicitly selected <=12 main recipes.
 return {model:{...base,ingredients:structuredClone(catalog.ingredients),recipes:report.selected.map(c=>structuredClone(c.recipe)),stores:[],allowTwoStores:false},scope:{selectedIds:[...selectedIds],count:report.count,mainCount:report.mainCount,lightCount:report.lightCount,priceMode:'unpriced_catalog',dataMode:catalog.dataMode}};
}
