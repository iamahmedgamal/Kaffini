/** Original, synthetic Egyptian-style menu and fictional price/stock examples. Not a real retailer or nutritional dataset. */
const item=(ingredient,amount,unit)=>({ingredient,amount,unit});
const ing=(id,ar,en,unit,allergens=[])=>({id,ar,en,unit,allergens});
export const INGREDIENTS=[
 ing('fava','فول مطبوخ','Cooked fava beans','g'),ing('bread','عيش بلدي','Baladi bread','unit',['wheat','gluten']),
 ing('tomato','طماطم','Tomatoes','g'),ing('oil','زيت','Oil','ml'),ing('egg','بيض','Eggs','unit',['egg']),
 ing('rice','أرز','Rice','g'),ing('lentils','عدس','Lentils','g'),ing('onion','بصل','Onions','g'),
 ing('potato','بطاطس','Potatoes','g'),ing('cheese','جبنة بيضا','White cheese','g',['milk']),
 ing('spice_mix','خلطة توابل غير محددة','Unspecified seasoning','g',null),
];
export const RECIPES=[
 {id:'fava_plate',ar:'طبق فول وطماطم',en:'Fava and tomato plate',meals:['breakfast','dinner'],equipment:['stove'],servings:2,leftoverDays:1,items:[item('fava',400,'g'),item('bread',2,'unit'),item('tomato',160,'g'),item('oil',15,'ml')]},
 {id:'eggs_plate',ar:'بيض بالطماطم',en:'Eggs and tomatoes',meals:['breakfast','dinner'],equipment:['stove'],servings:2,leftoverDays:0,items:[item('egg',4,'unit'),item('tomato',200,'g'),item('oil',15,'ml'),item('bread',2,'unit')]},
 {id:'rice_lentils',ar:'أرز بالعدس والبصل',en:'Rice with lentils and onions',meals:['lunch','dinner'],equipment:['stove'],servings:4,leftoverDays:1,items:[item('rice',200,'g'),item('lentils',200,'g'),item('onion',120,'g'),item('oil',20,'ml')]},
 {id:'potato_pan',ar:'بطاطس وطماطم في الطاسة',en:'Potato and tomato skillet',meals:['lunch','dinner'],equipment:['stove'],servings:3,leftoverDays:1,items:[item('potato',600,'g'),item('tomato',250,'g'),item('onion',100,'g'),item('oil',20,'ml')]},
 {id:'cheese_bread',ar:'عيش وجبنة وطماطم',en:'Bread, cheese and tomatoes',meals:['breakfast'],equipment:[],servings:2,leftoverDays:0,items:[item('cheese',160,'g'),item('bread',2,'unit'),item('tomato',150,'g')]},
 {id:'oven_potato',ar:'صينية بطاطس بسيطة',en:'Simple oven potatoes',meals:['lunch','dinner'],equipment:['oven'],servings:3,leftoverDays:1,items:[item('potato',650,'g'),item('onion',120,'g'),item('oil',20,'ml')]},
 {id:'seasoned_rice',ar:'أرز وعدس بخلطة غير محددة',en:'Rice and lentils with unspecified seasoning',meals:['lunch'],equipment:['stove'],servings:2,leftoverDays:1,items:[item('rice',180,'g'),item('lentils',150,'g'),item('onion',100,'g'),item('spice_mix',10,'g')]},
];
const amounts={fava:[500,'g',2600],bread:[5,'unit',1500],tomato:[1000,'g',1700],oil:[750,'ml',6500],egg:[6,'unit',4200],rice:[1000,'g',3600],lentils:[500,'g',4200],onion:[1000,'g',1700],potato:[1000,'g',2200],cheese:[250,'g',3900],spice_mix:[50,'g',1200]};
export function demoInput(overrides={}){
 const offer=(id,adjust=0)=>{let [packAmount,unit,pricePiasters]=amounts[id];return {ingredient:id,packAmount,unit,pricePiasters:pricePiasters+adjust,stockPacks:10,observedOn:'2026-12-26',validThrough:'2026-12-29'}};
 return {asOf:'2026-12-26',maxPriceAgeDays:3,people:2,budgetPiasters:18000,equipment:['stove','fridge'],allergies:[],dislikes:[],allowTwoStores:true,ingredients:structuredClone(INGREDIENTS),recipes:structuredClone(RECIPES),slots:[{date:'2026-12-26',meal:'breakfast'},{date:'2026-12-26',meal:'lunch'},{date:'2026-12-27',meal:'breakfast'},{date:'2026-12-27',meal:'lunch'}],pantry:[{ingredient:'rice',amount:300,unit:'g',expiresOn:'2026-12-27'},{ingredient:'oil',amount:100,unit:'ml',expiresOn:'2026-12-27'}],
 stores:[{id:'fixture_a',minimumPiasters:5000,deliveryPiasters:2500,offers:Object.keys(amounts).map(id=>offer(id,['rice','lentils'].includes(id)?-500:0))},{id:'fixture_b',minimumPiasters:3000,deliveryPiasters:2200,offers:Object.keys(amounts).map(id=>offer(id,['tomato','potato','fava'].includes(id)?-300:300))}],...overrides};
}
