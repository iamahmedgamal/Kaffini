/** Bounded explicit adapter. Never silently truncate a catalog or mix original store prices into expanded recipes. */
export const MAX_CANDIDATES=12;
const set=v=>new Set((v??[]).map(x=>String(x).trim().toLowerCase()));
export function catalogCandidates(catalog,{equipment=[],allergies=[],dislikes=[]}={}){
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
 // All 34 ingredients (canonical, exact source); only explicitly selected <=12 main recipes.
 return {model:{...base,ingredients:structuredClone(catalog.ingredients),recipes:report.selected.map(c=>structuredClone(c.recipe)),stores:[],allowTwoStores:false},scope:{selectedIds:[...selectedIds],count:report.count,mainCount:report.mainCount,lightCount:report.lightCount,priceMode:'unpriced_catalog',dataMode:catalog.dataMode}};
}
