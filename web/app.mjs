import {PHOTO_ASSETS,PHOTO_MAPS} from '../src/photo-assets.mjs';
import {solveMealBudget,egpToPiasters,formatEgp} from '../src/engine.mjs';
import {demoInput,INGREDIENTS,RECIPES} from '../src/fixtures.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
import {catalogScope,applyCatalogScope,MAX_CANDIDATES} from '../src/catalog-adapter.mjs';
import {buildShoppingListText,buildShoppingListCsv,shoppingListCsvFilename} from '../src/share-list.mjs';
import {buildMealPlanText,buildMealPlanCsv,mealPlanCsvFilename} from '../src/share-plan.mjs';
import {costBreakdown} from '../src/cost-breakdown.mjs';
import {budgetScenarios} from '../src/budget-scenarios.mjs';
import {planMealsWithinBudget} from '../src/core-flow.mjs';
import {suggestMeal,rerollMealSuggestion} from '../src/suggest-meal.mjs';
import {buildRecipeShoppingList} from '../src/recipe-shopping.mjs';
import {filterRecipes,goalChipAvailability,ramadanSeasonality} from '../src/recipe-filters.mjs';
import {cheaperSwap} from '../src/cheaper-swap.mjs';
import {PRICE_SELLERS,selectPrice,summarizePriceBasis} from '../src/price-book.mjs';
import {createPriceApiClient} from '../src/price-api-client.mjs';
import {createAiLayer} from '../src/ai-layer.mjs';
// Kaffini's own live API (Cloudflare Worker, free tier): seller prices
// with source+date and the in-app AI. This is the only external origin
// the UI talks to; no key ever reaches the client. When it is
// unreachable the embedded extracted snapshot below stays in place and
// is labelled as the saved copy, never as a live answer.
const KAFFINI_API_BASE='https://kaffini-prices.ahmedgamalhq.workers.dev';
const priceApi=createPriceApiClient({baseUrl:KAFFINI_API_BASE});
const aiLayer=createAiLayer({endpoint:KAFFINI_API_BASE+'/api/ai'});
let apiState={status:'loading',asOf:null,count:0,aiEnabled:null};
import {NUTRITION_ENTRIES} from '../src/nutrition-data.mjs';
import {createNutritionBook,searchNutrition,ingredientCalories} from '../src/nutrition.mjs';
import {PHOTO_LIMITS,PHOTO_CONSENT_VERSION,PHOTO_PRIVACY_COPY,initialPhotoFlow,transitionPhotoFlow,buildAnalyzeRequestPlan,buildDeletionRequestPlan,parseVisionResponse,estimatePhotoCalories,applyManualCorrection,totalPhotoEstimate} from '../src/photo-calories.mjs';
import {nutritionSourceLabel,photoNutritionIndex,aiNutritionCandidates,planCaloriesByDay,dayLogTotals,formatKcalRange,OIL_DENSITY_ESTIMATE} from '../src/calories-ui.mjs';
// Round-8 modules wired for catalog/suggest surfaces; price extraction lane
// feeds price-book selections (fictional until a real extracted price exists).
const round8Tools={suggestMeal,rerollMealSuggestion,buildRecipeShoppingList,filterRecipes,goalChipAvailability,ramadanSeasonality,cheaperSwap,PRICE_SELLERS,selectPrice,summarizePriceBasis};
const $=id=>document.getElementById(id);
const dict={
 brand:['كفّيني','Kaffini'],
 lab:['تجربة · أسعار خيالية','Trial · fictional prices'],
 title:['خطة أكل على قد ميزانيتك','A meal plan that fits your budget'],
  household:['ميزانيتك','Your budget'],people:['عدد الأشخاص','People'],budget:['الميزانية (جنيه)','Budget (EGP)'],
 slots:['وجباتك','Your meals'],equipment:['المطبخ','Kitchen'],exclusions:['حاجات مش مناسبة','Exclusions'],unknownAllergy:['هنستبعد أي مكوّن معلومات حساسيته ناقصة.','Ingredients with unknown allergen labels are excluded.'],
 dislike:['مكونات مش بتحبها','Disliked ingredients'],pantry:['الموجود عندك','Pantry'],pantryHelp:['ضيف اللي عندك فعلًا، وهنخصمه من الشراء.','Add what you already have; we deduct it from shopping.'],
 expiry:['صالح لحد','Usable through'],purchaseDetails:['تفاصيل الشراء','Purchase details'],split:['قارن متجرين لو كل حاجة متاحة','Compare two stores if everything is covered'],
 appearance:['المظهر','Appearance'],system:['النظام','System'],light:['فاتح','Light'],dark:['داكن','Dark'],
 step1:['الميزانية','Budget'],step2:['الوجبات','Meals'],step3:['الموجود','Pantry'],next:['التالي','Next'],back:['رجوع','Back'],
 householdHelp:['الإجمالي شامل العبوات والتوصيل التجريبيين.','The total includes trial packs and delivery.'],
 city:['المدينة','City'],cairo:['القاهرة','Cairo'],giza:['الجيزة','Giza'],alex:['إسكندرية','Alexandria'],otherCity:['مدينة تانية','Another city'],
 store:['المتجر','Store'],anyStore:['أي متجر','Any store'],storeA:['متجر أ','Store A'],storeB:['متجر ب','Store B'],allergenTitle:['حساسية من','Allergic to'],
 addLot:['ضيف كمية','Add an amount'],ingredient:['المكوّن','Ingredient'],amount:['الكمية','Amount'],add:['ضيف للموجود','Add to pantry'],clearDraft:['امسح المدخلات','Clear draft'],review:['راجع قبل الحساب','Review before calculating'],
 catalogTitle:['الوصفات','Recipes'],suggestWeek:['اقترحلي وجبات','Suggest meals'],suggestAgain:['غيّر الاقتراح','Another suggestion'],catalogMode:['نوع الوصفات','Recipe type'],initialMode:['بأسعار تجريبية','With trial prices'],expandedMode:['وصفات أكتر، من غير أسعار','More recipes, unpriced'],catalogHelp:['اختار لحد 12 وصفة.','Pick up to 12 recipes.'],catalogSafety:['وصفات مسودة مش مجرّبة في المطبخ، ومفيش ضمان حساسية.','Untested recipe drafts; no allergy guarantee.'],
 catalogSearch:['ابحث في الوصفات','Search recipes'],catalogSearchHelp:['ابحث باسم الوصفة أو مكوّن فيها، بالعربي أو الإنجليزي. البحث بيخفي من العرض بس، ومش بيلغي أي وصفة اخترتها.','Search by recipe name or ingredient, in Arabic or English. Filtering only hides rows; it never deselects a recipe you picked.'],catalogMealFilter:['اعرض وجبات','Show meals'],allMeals:['كل الوجبات','All meals'],breakfast:['فطار','Breakfast'],lunch:['غدا','Lunch'],dinner:['عشا','Dinner'],clearSearch:['امسح البحث وكل الفلاتر','Clear search and all filters'],selectedOnly:['المختارة بس','Selected only'],catalogNoMatch:['مفيش وصفات مطابقة','No matching recipes'],catalogNoMatchHelp:['جرّب كلمة أقصر، أو امسح البحث وكل الفلاتر علشان تشوف الكل. اختيارك الحالي مش هيتغيّر.','Try a shorter word, or clear the search and all filters to see everything. Your current selection will not change.'],
 calculate:['احسب الخطة','Calculate plan'],
 calories:['السعرات','Calories'],caloriesTitle:['سعراتك النهاردة','Your calories today'],caloriesNote:['تقدير بمصدر مكتوب جنب كل رقم، ومش نصيحة طبية.','An estimate with its source beside every number, not medical advice.'],
 calSearchTitle:['دوّر على صنف','Search an item'],calSearch:['اسم الأكل بالعربي أو الإنجليزي','Food name in Arabic or English'],
 calPhotoTitle:['صوّر طبقك','Photograph your plate'],calPhoto:['اختار صورة الطبق','Choose a plate photo'],calLogTitle:['وجباتك','Your meals'],
 persistOptIn:['احفظ اختياراتي على الجهاز ده','Save my choices on this device'],persistPrivacy:['الحفظ اختياري ومقفول افتراضيًا. لو فعّلته، اختيارات المخطط هتتخزن في متصفح الجهاز ده بس، ومش هتتبعت لأي مكان ولا في حساب. تقدر تمسحها في أي وقت من هنا.','Saving is optional and off by default. If you turn it on, planner choices are stored only in the browser on this device, never sent anywhere, with no account. You can erase them here at any time.'],persistClear:['امسح الاختيارات المحفوظة','Erase saved choices'],
 navHome:['الرئيسية','Home'],navPlan:['الخطة','Plan'],navShopping:['التسوق','Shop'],navCalories:['السعرات','Calories'],navRecipes:['وصفات','Recipes'],
 homeEyebrow:['أكل البيت على قد الميزانية','Home food that fits the budget'],homeTitle:['أكلك على قد ميزانيتك','Meals within your budget'],homeSub:['حدد الميزانية والوجبات. خطة التجربة بتكلفة خيالية، وأسعار البائعين مرصودة بتاريخها.','Set your budget and meals. Trial checkout is fictional; seller observations carry dates.'],
 homePlanCta:['اعمل خطتك','Build your plan'],homeRecipesCta:['شوف الوصفات','Browse recipes'],homeBudgetLabel:['ميزانيتك','Your budget'],homeRecipesNote:['وصفة مسودة أصلية','original recipe drafts'],homeCalValue:['صوّر طبقك','Snap a plate'],homeCalNote:['أو دوّر بالاسم، بمصدر مكتوب','or search by name, sources shown'],
 recipesScreenNote:['عاين الوصفات من غير ما تغيّر خطتك. اختار نطاق علشان تضيف لحد 12 وصفة. الوصفات مسودات من غير ضمان حساسية.','Preview without changing your plan. Choose a scope to select up to 12 recipes. Drafts have no allergy guarantee.'],
 shoppingEmptyNote:['لسه مفيش قائمة شراء. اعمل خطتك الأول، وقائمة التسوق هتظهر هنا.','No shopping list yet. Build your plan first and the list will appear here.'],
 footer:['الوصفات مسودات أصلية، ومش خطة غذائية أو نصيحة صحية.','Original recipe drafts; not a nutrition plan or health advice.']
};
let lang='ar';try{const storedLang=localStorage.getItem('kaffini-lang');if(['ar','en'].includes(storedLang))lang=storedLang}catch{}
let last=null,step=0,furthest=0,errorKey='',lastSelection=null,changed=false,resultView='plan',editing=true;
let pickedItems=new Set();
let catalogSelectedOnly=false;
let catalogDeselectGrace=new Set();let calcFailed=false;
const isoDay=(base,add=0)=>{const d=new Date(base.getFullYear(),base.getMonth(),base.getDate()+add);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};const TODAY_ISO=isoDay(new Date());let pantryLots=[{ingredient:'rice',amount:300,unit:'g',expiresOn:isoDay(new Date(),1)},{ingredient:'oil',amount:100,unit:'ml',expiresOn:isoDay(new Date(),1)}];const phrase=(a,b)=>lang==='ar'?a:b,t=k=>phrase(...dict[k]);const initialNames=Object.fromEntries([...INGREDIENTS,...RECIPES].map(x=>[x.id,x]));
const expandedNames=Object.fromEntries([...CATALOG.ingredients,...CATALOG.recipes].map(x=>[x.id,x]));
const names={...expandedNames,...initialNames};
const allIngredients=[...INGREDIENTS,...CATALOG.ingredients.filter(x=>!INGREDIENTS.some(i=>i.id===x.id))];
const expanded=()=>$('dataset').value==='expanded';
const name=id=>{const item=(expanded()?expandedNames[id]:initialNames[id])||names[id];return item?phrase(item.ar,item.en):phrase('عنصر غير معروف','Unknown item')};
const unit=u=>({g:phrase('جم','g'),ml:phrase('مل','ml'),unit:phrase('وحدة','unit')}[u]||phrase('وحدة غير معروفة','unknown unit'));
const locale=()=>lang==='ar'?'ar-EG-u-nu-latn':'en-GB';
const int=n=>new Intl.NumberFormat(locale(),{maximumFractionDigits:0}).format(n);
const list=items=>new Intl.ListFormat(locale(),{style:'long',type:'conjunction'}).format(items);
const plural=(n,ar,en)=>{const c=new Intl.PluralRules(locale()).select(n);return phrase(ar[c]??ar.other,en[c]??en.other)};
const counted=(n,ar,en)=>int(n)+' '+plural(n,ar,en);
const servings=n=>counted(n,{zero:'حصة',one:'حصة',two:'حصتين',few:'حصص',many:'حصة',other:'حصة'},{one:'serving',other:'servings'});
const plannedServings=n=>counted(n,{zero:'حصة تخطيطية',one:'حصة تخطيطية',two:'حصتين تخطيطيتين',few:'حصص تخطيطية',many:'حصة تخطيطية',other:'حصة تخطيطية'},{one:'planned serving',other:'planned servings'});
const reusedServings=n=>counted(n,{zero:'حصة من طبخة سابقة',one:'حصة من طبخة سابقة',two:'حصتين من طبخة سابقة',few:'حصص من طبخة سابقة',many:'حصة من طبخة سابقة',other:'حصة من طبخة سابقة'},{one:'serving from an earlier batch',other:'servings from an earlier batch'});
const mealCount=n=>counted(n,{zero:'وجبة',one:'وجبة',two:'وجبتين',few:'وجبات',many:'وجبة',other:'وجبة'},{one:'meal',other:'meals'});
const recipeCounted=n=>counted(n,{zero:'وصفة',one:'وصفة',two:'وصفتين',few:'وصفات',many:'وصفة',other:'وصفة'},{one:'recipe',other:'recipes'});
const quantity=(n,u)=>u==='unit'?counted(n,{zero:'وحدة',one:'وحدة',two:'وحدتين',few:'وحدات',many:'وحدة',other:'وحدة'},{one:'unit',other:'units'}):int(n)+' '+unit(u);
const meal=m=>({breakfast:phrase('فطار','Breakfast'),lunch:phrase('غدا','Lunch'),dinner:phrase('عشا','Dinner')}[m]||phrase('وجبة','Meal'));
const money=n=>{if(n==null)return '—';formatEgp(n);return new Intl.NumberFormat(locale(),{minimumFractionDigits:2,maximumFractionDigits:2}).format(n/100)+' '+phrase('ج.م','EGP')};const snap='2026-12-26';
// price-ui:start
// Extracted seller prices wired into the shopping list (Ahmed 2026-12-27:
// prices pulled indirectly from seller websites, shown with seller +
// source date, never as live truth). The tuples below are a verbatim
// snapshot of the basket-relevant rows of data/extracted-prices.json
// ([ingredient, seller, priceEgp, pack, observedAt, validTo,
// productName]); test/price-ui.test.mjs fails if any tuple drifts from
// that file, so no price here can be invented or silently edited. Rows
// are embedded as the offline fallback: on load the UI asks Kaffini's
// own price API for the current rows (with source URLs) and only a
// validated answer replaces this snapshot; source URLs for the
// snapshot stay in data/extracted-prices.json. Freshness mirrors src/price-extract.mjs: observed more than
// 30 days before the plan date, or past validTo, is stale and demoted
// out of every total; observed after the plan date is excluded, never
// shown with hindsight. A pack only counts when its size parses and its
// unit matches the shopping line, and cover cost is packs-needed times
// the extracted pack price -- arithmetic on extracted prices, with the
// product itself not guaranteed identical to the fictional line.
const EXTRACTED_PRICE_ROWS=[["rice","Amazon.eg",33.99,"1 kg","2026-02-21",null,"Al Doha Egyptian Rice-1 kg"],["cooking_oil","Amazon.eg",301.5,"4.5 L","2026-05-16",null,"زجاجة زيت مختلطة من حلوة، 4.5 لتر"],["fava_beans","Amazon.eg",19.38,"400 g","2026-01-05",null,"fava bean 400gm"],["rice","Noon Egypt",179.95,"5 kg","2026-12-13",null,"ريحانة أرز مصري 5كيلوجرام"],["cooking_oil","Noon Egypt",434.95,"4.5 L","2026-12-24",null,"Helwa Mixed Oil 4.5Liters"],["lentils","Noon Minutes Egypt",43.0,"500 g","2026-12-07",null,"Daria Yellow lentils"],["fava_beans","Noon Minutes Egypt",44.5,"500 g","2026-12-07",null,"Daria Fava Beans"],["eggs","Noon Minutes Egypt",55.0,"10 pcs","2026-12-14",null,"الواحة بيض أبيض"],["onion","Noon Minutes Egypt",49.5,"1 kg","2026-12-24",null,"Fresh Roots Red Onion"],["potato","Noon Minutes Egypt",47.0,"1 kg","2026-12-24",null,"El mazraa Potato"],["tomato","Noon Minutes Egypt",38.5,"1 kg","2026-12-24",null,"El mazraa Tomato"],["bread","Noon Minutes Egypt",35.0,"5 pcs","2026-11-26",null,"Al Asdekaa Fino Bread"],["cheese","Noon Minutes Egypt",44.95,"300 g","2026-11-26",null,"Al Asdekaa Cottage Cheese"],["rice","Breadfast",43.0,"1 kg","2026-12-26",null,"Al Doha Egyptian Rice 1 kg"],["oil","Breadfast",242.0,"1.6 L","2026-12-26",null,"Crystal Corn Oil 1.6 L"],["lentils","Breadfast",73.0,"500 g","2026-12-26",null,"Al Doha brown Lentils 500 g"],["fava beans","Breadfast",64.0,"500 g","2026-12-17",null,"Al Doha Fava Beans 500 g"],["eggs","Breadfast",119.0,"12 pieces","2026-12-26",null,"12 White Eggs"],["onion","Breadfast",60.0,"1.5 kg","2026-12-24",null,"Red Onions (1.5Kg)"],["potato","Breadfast",135.0,"3 kg","2026-12-27",null,"Potatoes (3Kg)"],["tomato","Breadfast",42.0,"1 kg","2026-12-23",null,"Vigo Tomatoes (1kg)"],["bread","Breadfast",56.75,"500 g","2026-12-23",null,"Rich Bake Toast Bread 500 g"],["cheese","Breadfast",101.5,"200 g","2026-12-25",null,"Mainz Natural Cheddar Cheese (200g)"],["rice","Rabbit",38.0,"1 kg","2026-12-23",null,"Al Zaeem Egyptian Rice 1 K"],["oil","Rabbit",106.75,"700 ml","2026-12-24",null,"Afia Corn Oil 700 ml"],["fava beans","Rabbit",32.0,"400 g","2026-12-21",null,"California Garden Foul Fava Beans With Egyptian Recipe 400gm"],["eggs","Rabbit",59.5,"6 pieces","2026-12-24",null,"Zanaty Farm White Eggs 6 Per Pack"],["onion","Rabbit",35.0,"1 kg","2026-12-24",null,"Red Onion 1kg"],["potato","Rabbit",58.5,"400 g","2026-11-18",null,"Green House French Fries Cut Potatoes, 400g"],["tomato","Rabbit",23.0,"400 g","2026-12-05",null,"Basma Frozen Chopped Tomatoes 400 g"],["bread","Rabbit",60.0,"500 g","2026-12-18",null,"Breadway Toast Bread 500 g"],["cheese","Rabbit",118.0,"250 g","2026-12-24",null,"Mild Romy Cheese 250g Fresh Farm"],["rice","Carrefour Egypt",26.5,"1kg","2026-12-26",null,"Almazag Egyptian White Rice - 1kg"],["oil","Carrefour Egypt",57.5,"700ml","2026-12-23",null,"Zaza Mixed Oil - 700 ml"],["lentils","Carrefour Egypt",34.5,"500g","2026-12-26",null,"Darahem Yellow Lentil - 500 gram"],["fava beans","Carrefour Egypt",23.99,"500g dry","2026-12-25",null,"Darahem Fava Beans - 500 gram"],["eggs","Carrefour Egypt",112.99,"18 pieces","2026-12-25",null,"Helthy Choice Brown Eggs - 18 Eggs"],["onion","Carrefour Egypt",17.0,"500g","2026-12-25",null,"Red Onions"],["potato","Carrefour Egypt",16.25,"500g","2026-12-25",null,"Potato for Frying"],["tomato","Carrefour Egypt",14.25,"500g","2026-12-25",null,"Balady Tomatoes"],["bread","Carrefour Egypt",4.5,"1 piece","2026-12-17",null,"Large Baladi Bread - 1 piece"],["cheese","Carrefour Egypt",30.99,"8 pieces","2026-12-25",null,"Mouyo Natural Triangle Cheese - 8 Pieces"],["rice","Spinneys Egypt",33.95,"1kg","2026-12-25",null,"Zamzam Egyptian Rice - 1 Kg"],["oil","Spinneys Egypt",123.45,"1L","2026-12-25",null,"Crystal Sunflower Oil - 1 L"],["lentils","Spinneys Egypt",49.75,"500g","2026-12-25",null,"El Marmar Lentils Brown, 500 g"],["fava beans","Spinneys Egypt",55.95,"500g dry","2026-12-25",null,"El Marmar Fava Beans- 500 Gm"],["eggs","Spinneys Egypt",152.95,"30 pieces","2026-12-26",null,"Value White Eggs - 30 Pcs"],["onion","Spinneys Egypt",42.95,"1kg","2026-12-26",null,"Tusca - Red Onion Packed - 1kg"],["potato","Spinneys Egypt",33.95,"1kg","2026-12-26",null,"COOKING POTATOES - KG"],["tomato","Spinneys Egypt",32.95,"1kg","2026-12-26",null,"Tusca Tomatoes (Packed), 1 kg"],["bread","Spinneys Egypt",2.25,"1 piece small","2026-12-24",null,"SPINNEYS - BROWN BALADI BREAD *1 SMALL - 1PC"],["cheese","Spinneys Egypt",39.99,"0.2kg","2026-12-20",null,"Baramily White Cheese Plain"],["rice","Kheir Zaman",124.95,"5 كيلو","2026-12-27","2026-12-31","ارز مصري غدير"],["cheese","Kheir Zaman",61.5,"400 g","2026-12-27","2026-12-31","mozzarella"],["cheese","Kheir Zaman",54.99,"500 g","2026-12-27","2026-12-31","plain Bramili"],["cheese","Kheir Zaman",93.99,"500 g","2026-12-27","2026-12-31","Roumi"],["cheese","Kheir Zaman",66.5,"500 g","2026-12-27","2026-12-31","feta"],["cheese","Kheir Zaman",94.99,"450 جم","2026-12-27","2026-12-31","جبنة براميلي Yopolis"],["cheese","Kheir Zaman",30.0,"250 جرام","2026-12-27","2026-12-15","جبن ملح خفيف"],["oil","Kheir Zaman",95.99,"1 لتر","2026-12-27",null,"قلية زيت خليط"],["oil","Kheir Zaman",179.99,"1.6 لتر","2026-12-27",null,"كريستال زيت عباد"],["rice","Kheir Zaman",124.99,"5 كيلو جرام","2026-12-27",null,"غدير ارز مصري"],["oil","Kheir Zaman",64.99,"700 مل","2026-12-27",null,"هدية زيت خليط"],["rice","Kheir Zaman",41.5,"1 kg","2026-12-27",null,"Al Doha Egyptian Rice"],["oil","Kheir Zaman",95.99,"1 L","2026-12-27",null,"Qaliya Mixed Oil"],["lentils","Kheir Zaman",67.99,"500 g","2026-12-27",null,"Al Doha brown Lentils"],["oil","BIM Egypt",563.95,"5 لتر","2026-12-27","2026-12-27","كريستال زيت عباد"],["rice","BIM Egypt",174.95,"5 كجم","2026-12-27","2026-12-27","الدمياطي أرز مصري فاخر"],["potato","BIM Egypt",29.95,"1 كجم","2026-12-27","2026-12-26","بطاطس تحمير"],["tomato","BIM Egypt",18.95,"1 كجم","2026-12-27","2026-12-26","طماطم"],["eggs","BIM Egypt",128.95,"30 pieces","2026-12-27","2026-12-26","Bill Bill white eggs"],["eggs","BIM Egypt",138.95,"30 pieces, 1000-1080g","2026-12-27","2026-12-26","Bill Bill brown eggs"],["eggs","BIM Egypt",119.95,"30 pieces","2026-12-27","2026-12-26","Derya white eggs"],["cheese","BIM Egypt",26.95,"250 g","2026-12-27","2026-12-27","Almarai Feta Cheese Assorted"],["cheese","BIM Egypt",109.95,"1 ك","2026-12-27","2026-12-27","دومتي جبنة بلس تتراباك أنواع مختلفة"],["oil","BIM Egypt",324.5,"2.2 لتر","2026-12-27","2026-12-27","كريستال زيت ذرة"],["oil","BIM Egypt",63.95,"700 مل","2026-12-27","2026-12-20","حلوة زيت خليط"],["rice","BIM Egypt",33.95,"1 كجم","2026-12-27","2026-12-20","دايمة ارز"],["cheese","BIM Egypt",38.95,"500 جم","2026-12-27","2026-12-20","جبنتي جبنة فيتا"],["eggs","BIM Egypt",129.95,"30 بيضة 1800 جم","2026-12-27","2026-12-20","بيض بيلي بيلي بيض أبيض"],["rice","BIM Egypt",119.95,"5 kg","2026-12-27","2026-12-06","Saban Egyptian fine grain rice"],["oil","BIM Egypt",189.95,"2.1 L","2026-12-27","2026-12-06","Qaleya mixed oil"],["rice","BIM Egypt",23.95,"1 kg","2026-12-27","2026-12-13","Saban Egyptian Fine Grain Rice"],["oil","BIM Egypt",83.95,"700ml","2026-12-27","2026-12-16","Kristal sunflower oil"],["cheese","BIM Egypt",110.0,"450g","2026-12-27","2026-12-16","Domty natural cheese varieties"],["rice","Kazyon",166.95,"5 ك","2026-12-27","2026-12-28","الأطيب أرز مصري"],["rice","Kazyon",31.5,"1 ك","2026-12-27","2026-12-28","الأطيب ارز"],["oil","Kazyon",59.95,"700 مل","2026-12-27","2026-12-28","صفين زيت خليط"],["oil","Kazyon",254.95,"2.2 لتر","2026-12-27","2026-12-28","عافية زيت عباد شمس"],["oil","Kazyon",251.95,"2.2 لتر","2026-12-27","2026-12-21","كريستال زيت عباد الشمس"],["rice","Kazyon",24.95,"1 كيلوجرام","2026-12-27","2026-12-21","أرز مصري غلاوة/غلابة"],["lentils","Kazyon",39.75,"500 جم","2026-12-27",null,"الأطيب عدس أصفر"],["cheese","Kazyon",49.95,"500 جم","2026-12-27","2026-12-14","دومتي جبنة بلس أنواع مختلفة"],["cheese","Kazyon",114.95,"450 جم","2026-12-27","2026-12-14","دومتي جبنة طبيعي أنواع مختلفة بلاستيك"],["potato","Kazyon",89.95,"3 kg","2026-12-27","2026-12-19","potatoes"],["onion","Kazyon",84.95,"3 kg","2026-12-27","2026-12-19","red onions basket"],["fava_beans","Kazyon",29.95,"500 جم","2026-12-27",null,"الأطيب فول تدميس"],["rice","Seoudi Market",34.95,"1 kg","2026-12-13",null,"Assem Rice"],["oil","Seoudi Market",305.75,"2.2 L","2026-12-13",null,"Afia Corn Plus Oil"],["oil","Seoudi Market",516.75,"4.5 L","2026-12-13",null,"Afia Sunflower Oil"],["potato","Seoudi Market",116.5,"3 kg","2026-12-27",null,"Mafa Fresh Potato"],["tomato","Seoudi Market",43.95,"250 g","2026-12-13",null,"Belco Cherry Tomatoes"],["bread","Seoudi Market",26.95,"4 pcs","2026-10-26",null,"Douland Fino (Plain or Whole Wheat)"],["cheese","Seoudi Market",114.0,"450 g","2026-12-13",null,"Almarai Natural Cheese Istanboly / Baramili"],["rice","Metro Market Egypt",25,"1 Kg","2026-12-22",null,"Al Morad Egyptian Rice"],["rice","Metro Market Egypt",41.99,"1 Kg","2026-12-27",null,"Rehana Egyptian White Rice"],["oil","Metro Market Egypt",54.99,"700 ml","2026-11-27",null,"Metro Mixed Oil"],["oil","Metro Market Egypt",194.99,"2.5 L","2026-12-19",null,"زيت قلي حلو (frying oil)"],["lentils","Metro Market Egypt",40,"500 g","2026-12-27",null,"Metro split yellow lentils"],["fava beans","Metro Market Egypt",20,"400 g can","2026-12-27",null,"Metro plain fava beans (canned foul)"],["eggs","Metro Market Egypt",144.99,"30 Pieces","2026-12-27",null,"Metro White Eggs"],["onion","Metro Market Egypt",49.99,"1 kg","2026-12-27",null,"Mafa Golden Onion"],["potato","Metro Market Egypt",49.99,"1 kg","2026-12-27",null,"Mafa Potatoes"],["tomato","Metro Market Egypt",51.99,"1 kg","2026-12-27",null,"Mafa Grade A Tomatoes"],["bread","Metro Market Egypt",59.95,"10 Pieces","2026-12-27",null,"Metro Syrian Bread"],["cheese","Metro Market Egypt",30.0,"250 g","2026-12-01",null,"جبن أبيض فيتا (white feta cheese)"],["rice","Talabat Egypt (talabat mart)",36.0,"1kg","2026-12-15",null,"Karma Rice 1Kg"],["rice","Talabat Egypt (talabat mart)",169.49,"5kg","2026-11-21",null,"Dayma Rice 5 Kg"],["oil","Talabat Egypt (talabat mart)",123.5,"1L","2026-12-23",null,"Crystal Sunflower Oil, 1L"],["oil","Talabat Egypt (talabat mart Louran)",98.95,"1L","2026-12-17",null,"Qalia Mixed Oil 1 L"],["lentils","Talabat Egypt (talabat mart)",44.5,"500g","2026-12-06",null,"talabat Yellow Lentils, 500g"],["lentils","Talabat Egypt (talabat mart)",41.36,"500g","2026-12-06",null,"talabat Brown Lentils, 500g"],["fava beans","Talabat Egypt (talabat mart)",43.2,"500g","2026-12-06",null,"talabat Fava Beans, 500g"],["fava beans","Talabat Egypt (talabat mart)",64.95,"500g","2026-12-06",null,"Aldoha Egyptian Fava Beans, 500g"],["eggs","Talabat Egypt (Zaher Dairy Welfare)",161.0,"30 pcs","2026-12-20",null,"30 white eggs"],["eggs","Talabat Egypt (Zaher Dairy Welfare)",172.0,"30 pcs","2026-12-20",null,"30 Red Eggs"],["onion","Talabat Egypt (El Rifai Madinaty)",30.0,"1kg","2026-11-24",null,"Red Onion 1 kg"],["onion","Talabat Egypt (Makka Markets)",25.0,"1kg","2026-11-24",null,"Golden Onion 1 Kilo"],["potato","Talabat Egypt (Makka Markets)",23.0,"1kg","2026-11-24",null,"Potatoes 1 Kilo"],["potato","Talabat Egypt (El Rifai Madinaty)",40.0,"1kg","2026-11-24",null,"Potatoes 1 kg"],["tomato","Talabat Egypt (Makka Markets)",20.0,"1kg","2026-11-24",null,"Tomato 1 kg"],["tomato","Talabat Egypt (El Rifai Madinaty)",30.0,"1kg","2026-11-24",null,"Tomatoes 1 kg"],["bread","Talabat Egypt (Ahl El Karm)",8.0,"bag, count not shown","2026-11-26",null,"Jaafar's Bag Of Bread"],["bread","Talabat Egypt (Hyper One Kilo)",12.0,"bag of 4 pieces","2026-11-26",null,"Shami Bread"],["cheese","Talabat Egypt (Hyper One Kilo)",60.0,"500g","2026-11-26",null,"Domty Feta Cheese 500g"],["cheese","Talabat Egypt (Ahl El Karm)",50.0,"250g","2026-11-26",null,"Ahl El Karam Light Salt Cheese 250 Gram"]];
const EXTRACTED_ALIASES=new Map([['fava',['fava beans','fava_beans']],['egg',['eggs']],['oil',['oil','cooking_oil']]]);
let extractedRows=EXTRACTED_PRICE_ROWS.map(([ingredient,seller,priceEgp,pack,observedAt,validTo,productName])=>({ingredient,seller,priceEgp,pack,observedAt,validTo,productName,sourceUrl:null}));
// Live rows replace the snapshot only whole and only when every kept
// row still carries seller + positive price + pack + observed date +
// http(s) source. Anything else is dropped, never repaired; an empty
// or all-invalid answer keeps the snapshot (returns 0).
function setLiveExtractedRows(rows){
 if(!Array.isArray(rows)||rows.length>1000)return 0;
 const realDay=v=>/^\d{4}-\d{2}-\d{2}$/.test(v??'')&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString().slice(0,10)===v;
 const clean=[];
 for(const r of rows){
  if(!r||typeof r.ingredient!=='string'||!r.ingredient||r.ingredient.length>60||typeof r.seller!=='string'||!r.seller.trim()||r.seller.length>120
   ||!Number.isFinite(r.priceEgp)||r.priceEgp<=0||r.priceEgp>1000000||typeof r.pack!=='string'||!r.pack.trim()||r.pack.length>60
   ||!realDay(r.observedAt)
   ||!(r.validTo==null||realDay(r.validTo))
   ||typeof r.sourceUrl!=='string'||r.sourceUrl.length>500||!/^https?:\/\/[^\s]+$/.test(r.sourceUrl))continue;
  clean.push({ingredient:r.ingredient,seller:r.seller.trim(),priceEgp:r.priceEgp,pack:r.pack.trim(),observedAt:r.observedAt,validTo:r.validTo??null,productName:typeof r.productName==='string'?r.productName:'',sourceUrl:r.sourceUrl});
 }
 if(!clean.length)return 0;
 extractedRows=clean;
 return clean.length;
}
function extractedFreshness(row,todayIso){const today=Date.parse(todayIso),observed=Date.parse(row?.observedAt);if(!Number.isFinite(today)||!Number.isFinite(observed))return 'unknown';if(row.validTo&&Date.parse(row.validTo)<today)return 'stale';const ageDays=Math.floor((today-observed)/86400000);if(ageDays<0)return 'unknown';return ageDays>30?'stale':'fresh'}
function parseExtractedPack(pack){const m=String(pack??'').trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(كيلوجرام|كيلو|كجم|kg|جرام|جم|g|لتر|l|مل|ml|pieces|piece|pcs|pc|بيضة|ك)(?=$|\s|[^a-z])/);if(!m)return null;const n=Number(m[1]),u=m[2];if(!(n>0))return null;if(['كيلو','كجم','كيلوجرام','ك','kg'].includes(u))return{amount:n*1000,unit:'g'};if(['جم','جرام','g'].includes(u))return{amount:n,unit:'g'};if(['لتر','l'].includes(u))return{amount:n*1000,unit:'ml'};if(['مل','ml'].includes(u))return{amount:n,unit:'ml'};return{amount:n,unit:'unit'}}
function extractedLineOptions(line,todayIso){
 const keys=EXTRACTED_ALIASES.get(line.ingredient)??[line.ingredient];
 const comparable=extractedRows.filter(r=>keys.includes(r.ingredient)).map(r=>({row:r,parsed:parseExtractedPack(r.pack),freshness:extractedFreshness(r,todayIso)})).filter(x=>x.parsed&&x.parsed.unit===line.unit&&Number.isFinite(x.row.priceEgp)&&x.row.priceEgp>0);
 const cover=x=>{const packs=Math.max(1,Math.ceil(line.need/x.parsed.amount));return{...x.row,packs,packAmount:x.parsed.amount,coverPiasters:Math.round(packs*x.row.priceEgp*100),packPiasters:Math.round(x.row.priceEgp*100)}};
 const options=comparable.filter(x=>x.freshness==='fresh').map(cover).sort((a,b)=>a.coverPiasters-b.coverPiasters||a.packPiasters-b.packPiasters||a.seller.localeCompare(b.seller));
 const stale=comparable.filter(x=>x.freshness==='stale').map(cover).sort((a,b)=>b.observedAt.localeCompare(a.observedAt))[0]??null;
 return{options,stale};
}
function extractedPriceBasket(lines,todayIso){
 const perLine=lines.map(line=>({line,...extractedLineOptions(line,todayIso)}));
 const covered=perLine.filter(x=>x.options.length);
 const partialPiasters=covered.reduce((a,x)=>a+x.options[0].coverPiasters,0);
 const splitPiasters=lines.length&&covered.length===lines.length?partialPiasters:null;
 const sellers=new Map();
 for(const x of perLine){const bySeller=new Map();for(const o of x.options)if(!bySeller.has(o.seller))bySeller.set(o.seller,o);for(const [seller,o] of bySeller){const s=sellers.get(seller)??{seller,covered:0,totalPiasters:0};s.covered++;s.totalPiasters+=o.coverPiasters;sellers.set(seller,s)}}
 const complete=[...sellers.values()].filter(s=>lines.length&&s.covered===lines.length).sort((a,b)=>a.totalPiasters-b.totalPiasters||a.seller.localeCompare(b.seller));
 const bestCoverage=Math.max(0,...[...sellers.values()].map(s=>s.covered));
 return{perLine,covered:covered.length,totalLines:lines.length,partialPiasters,splitPiasters,single:complete[0]??null,bestCoverage};
}
// price-ui:end
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
function append(parent,...children){for(const child of children)parent.append(child);return parent}
// Passive status regions (role=status) are rewritten on every planner
// input via status()/updateCatalog(); assigning identical text replaces
// the text node and can make a screen reader re-announce a count or
// coverage note that did not change. Only write on a real change, so
// each announcement means something actually changed. Action feedback
// (copy/share/download) deliberately does not use this: repeating the
// same action must announce again.
const liveText=(node,text)=>{if(node.textContent!==text)node.textContent=text};
function check(id,ar,en,checked){const label=el('label',null,'check'),input=el('input');label.htmlFor=id;input.type='checkbox';input.id=id;input.checked=checked;const s=el('span');s.dataset.ar=ar;s.dataset.en=en;append(label,input,s);return label}

function photoFor(kind,id,cls=''){const entry=PHOTO_ASSETS[PHOTO_MAPS[kind]?.[id]];if(!entry)return null;const img=el('img',null,'food-photo '+cls);img.src=entry.file;img.loading='lazy';img.decoding='async';img.dataset.photoAltAr=entry.altAr;img.dataset.photoAltEn=entry.altEn;img.alt=lang==='ar'?entry.altAr:entry.altEn;img.onerror=()=>{img.hidden=true};return img}
function setPhotoLanguage(){document.querySelectorAll('img[data-photo-alt-ar]').forEach(e=>e.alt=lang==='ar'?e.dataset.photoAltAr:e.dataset.photoAltEn);document.querySelectorAll('input[data-equipment-ar]').forEach(e=>e.setAttribute('aria-label',lang==='ar'?e.dataset.equipmentAr:e.dataset.equipmentEn))}
function recipePhotoNote(){const n=el('small',null,'photo-caption');n.dataset.ar='صورة توضيحية للأكلة';n.dataset.en='Representative dish photograph';n.textContent=phrase(n.dataset.ar,n.dataset.en);return n}
function initVisualShelf(){const shelf=$('visual-recipe-shelf');const h=el('h3');h.dataset.ar='أفكار من أكل البيت';h.dataset.en='From the Egyptian kitchen';const note=el('p',null,'muted');note.dataset.ar='صور حقيقية توضيحية، مش نتيجة طبخ الوصفة دي. افتح المكونات من غير ما تغيّر خطتك.';note.dataset.en='Real illustrative photos, not kitchen-tested results. Preview ingredients without changing your plan.';append(shelf,h,note);
 for(const id of Object.keys(PHOTO_MAPS.recipes)){const recipe=CATALOG.recipes.find(x=>x.id===id),img=photoFor('recipes',id,'shelf-photo');if(!recipe||!img)continue;const detail=el('details',null,'visual-recipe'),summary=el('summary');const title=el('strong');title.dataset.ar=recipe.ar;title.dataset.en=recipe.en;append(summary,img,append(el('div'),title,recipePhotoNote()));detail.append(summary);const body=el('div',null,'visual-recipe-ingredients');for(const item of recipe.items??[]){const i=expandedNames[item.ingredient]||names[item.ingredient];if(!i)continue;const li=el('p');li.dataset.ar=i.ar+' · '+item.amount+' '+item.unit;li.dataset.en=i.en+' · '+item.amount+' '+item.unit;body.append(li)}detail.append(body);shelf.append(detail)}
 const category=el('div',null,'photo-category-strip');for(const id of ['ful_medames','taameya']){const img=photoFor('categories',id,'category-photo');if(!img)continue;const e=PHOTO_ASSETS[PHOTO_MAPS.categories[id]],tag=el('small');tag.dataset.ar='صورة عامة: '+e.altAr;tag.dataset.en='General photo: '+e.altEn;category.append(append(el('div'),img,tag))}shelf.append(category);
 const credit=$('photo-credit-list');for(const e of Object.values(PHOTO_ASSETS)){const p=el('p');const title=el('strong');title.dataset.ar=e.altAr;title.dataset.en=e.altEn;const src=el('a',e.author+' · '+e.license);src.href=e.sourcePage;src.target='_blank';src.rel='noopener noreferrer';append(p,title,src);if(e.licenseUrl){const license=el('a',phrase('الرخصة','License'));license.dataset.ar='الرخصة';license.dataset.en='License';license.href=e.licenseUrl;license.target='_blank';license.rel='noopener noreferrer';p.append(license)}else{const note=el('small');note.dataset.ar='صورة توضيحية مولّدة، مش منتج حقيقي.';note.dataset.en='Generated illustration, not a real product.';p.append(note)}credit.append(p)}
}
// Real dates: the plan starts today (duration = the two day columns;
// slots the user ticks), never a fixed demo weekend in the past.
const inputDates=Array.from({length:7},(_,i)=>isoDay(new Date(),i));
const duration=()=>Number($('duration-days').value)||2;
const mealKeys=['breakfast','lunch','dinner'];
const equipmentKeys=['stove','oven','fridge','food_thermometer'];
// Every allergen token the catalog/fixtures can declare (catalog-adapter
// ALLERGENS) must be declarable here: a missing checkbox is a fail-open
// (fava/G6PD, peanut, soy, tree nuts, shellfish were not declarable).
const allergyKeys=['milk','egg','wheat','gluten','sesame','fish','peanut','soy','tree_nuts','crustacean_shellfish','fava'];
const allergyLabels={milk:['حليب ومنتجاته','Milk'],egg:['بيض','Egg'],wheat:['قمح','Wheat'],gluten:['جلوتين','Gluten'],sesame:['سمسم','Sesame'],fish:['سمك','Fish'],peanut:['فول سوداني','Peanut'],soy:['صويا','Soy'],tree_nuts:['مكسرات','Tree nuts'],crustacean_shellfish:['قشريات (جمبري وكابوريا)','Crustacean shellfish'],fava:['فول (أنيميا الفول)','Fava beans (G6PD)']};
const cityLabels={cairo:'cairo',giza:'giza',alex:'alex',other:'otherCity'};
const storeLabels={any:'anyStore',fixture_a:'storeA',fixture_b:'storeB'};
const messages={
 invalidPeople:['عدد الأشخاص لازم يكون رقمًا صحيحًا من 1 إلى 12.','People must be a whole number from 1 to 12.'],
 invalidBudget:['الميزانية لازم تكون رقمًا من 0 إلى 1,000,000 جنيه، وبحد أقصى منزلتين عشريتين. مثال: 180 أو 180.50 أو ١٨٠٫٥٠.','Budget must be a number from 0 to 1,000,000 EGP with at most two decimal places, for example 180 or 180.50.'],
 noMeal:['اختار وجبة واحدة على الأقل.','Select at least one meal.'],
 invalidLotAmount:['كمية الموجود لازم تكون رقمًا صحيحًا من 1 إلى 1,000,000 بالوحدة المكتوبة جنبها.','Pantry amount must be a whole number from 1 to 1,000,000 in the unit shown beside it.'],
 invalidLotExpiry:['ادخل تاريخ صلاحية صالح للكمية الموجودة.','Enter a valid usable-through date for the pantry lot.'],
 expiredLot:['تاريخ الصلاحية قبل أول وجبة مختارة، فالكمية دي مش هتتخصم من الحساب. عدّل التاريخ أو امسح المسودة.','That usable-through date is before the first selected meal, so this lot would not be deducted. Change the date or clear the draft.'],
 staleLot:['في كمية موجودة تاريخ صلاحيتها قبل أول وجبة مختارة دلوقتي، فمش هتتخصم من الحساب. احذفها من الموجود أو ارجع عدّل الوجبات المطلوبة.','A pantry lot now expires before the first selected meal, so it would not be deducted. Remove it from the pantry or go back and edit the requested meals.'],
 pendingLot:['في كمية موجودة لسه ما اتضافتش. ضيفها أو امسح المدخلات قبل الحساب.','A pantry lot is still a draft. Add it or clear it before calculating.'],
 tooManyLots:['الحد الأقصى 60 كمية موجودة.','Maximum 60 pantry lots.'],
 invalidCalculation:['راجع البيانات والاختيارات. الخطة لم تتحسب.','Check inputs and choices. The plan was not calculated.'],
 catalogEmpty:['اختار وصفة واحدة على الأقل من الكتالوج الموسّع.','Select at least one recipe from the expanded catalog.'],
 catalogLimit:['الحد الأقصى 12 وصفة مختارة. احذف وصفة قبل إضافة وصفة تانية.','Maximum 12 selected recipes. Remove a recipe before adding another.'],
 catalogInvalid:['في وصفات مختارة مبقتش مناسبة لشروطك. راجع السبب واحذفها.','Some selected recipes no longer meet your restrictions. Review the reason and remove them.'],
 catalogCoverage:['في وجبات مطلوبة من غير وصفة مختارة مناسبة. ضيف وصفة أو عدل الوجبات.','Some requested slots lack an eligible selected recipe. Add a recipe or explicitly edit meal slots.'],
 
};
const normalizeDigits=value=>String(value??'').replace(/[\u0660-\u0669]/g,d=>String(d.charCodeAt(0)-0x660)).replace(/[\u06F0-\u06F9]/g,d=>String(d.charCodeAt(0)-0x6F0)).replace(/[\uFF10-\uFF19]/g,d=>String(d.charCodeAt(0)-0xFF10)).replace(/\u066B/g,'.').replace(/\u066C/g,',');
const parsePlannerNumber=(value,integer=false,decimals=2)=>{let text=normalizeDigits(value).replace(/[\s\u00A0\u202F]/g,'');if(!text)return null;const dot=text.lastIndexOf('.'),comma=text.lastIndexOf(',');if(dot>=0&&comma>=0){const decimal=Math.max(dot,comma);text=text.slice(0,decimal).replace(/[.,]/g,'')+'.'+text.slice(decimal+1).replace(/[.,]/g,'')}else if(/^\d{1,3}(?:\.\d{3}){2,}$/.test(text))text=text.replace(/\./g,'');else if(comma>=0){const parts=text.split(',');if(parts.length===2&&parts[1].length!==3)text=parts[0]+'.'+parts[1];else if(/^\d{1,3}$/.test(parts[0])&&parts.slice(1).every(part=>/^\d{3}$/.test(part)))text=parts.join('');else return null}if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text))return null;const fraction=text.split('.')[1]??'';if(integer&&/[1-9]/.test(fraction))return null;if(fraction.length>decimals&&/[1-9]/.test(fraction.slice(decimals)))return null;const number=Number(text);return Number.isFinite(number)?number:null};
let pantryDraftBase=null;
function pantryDraftPending(){return $('pantry-amount').value.trim()!==''||Boolean(pantryDraftBase&&($('pantry-ingredient').value!==pantryDraftBase.ingredient||$('pantry-expiry').value!==pantryDraftBase.expiry))}
function updateClearLot(){$('clear-lot').hidden=!pantryDraftPending()}
function selectedSlots(){const slots=[];for(const [i,date] of inputDates.slice(0,duration()).entries())for(const m of mealKeys)if($('slot_'+i+'_'+m).checked)slots.push({date,meal:m});return slots}
function staleLotIndexes(){const first=selectedSlots().map(x=>x.date).sort()[0];return first?pantryLots.flatMap((lot,i)=>lot.expiresOn<first?[i]:[]):[]}
function selectedDislikes(){return allIngredients.filter(x=>$('dislike_'+x.id).checked).map(x=>x.id)}
function chosenRecipes(){return [...$('catalog-rows').querySelectorAll('input:checked')].map(x=>x.value)}
function restrictionPrefs(){return {equipment:equipmentKeys.filter(x=>$(x).checked),allergies:allergyKeys.filter(x=>$('allergy_'+x).checked),dislikes:selectedDislikes()}}
function currentScope(){return catalogScope(CATALOG,chosenRecipes(),restrictionPrefs(),selectedSlots())}
function equipmentName(id){return ({stove:phrase('بوتاجاز','Stovetop'),oven:phrase('فرن','Oven'),fridge:phrase('تلاجة','Fridge'),food_thermometer:phrase('ترمومتر','Thermometer')})[id]||phrase('معدّة غير معروفة','Unknown equipment')}
function catalogReason(c){return c.reasons.map(reason=>({
 light_not_full_meal:phrase('طبق خفيف مش وجبة كاملة','Light dish, not a full meal'),
 missing_equipment:phrase('محتاج: ','Requires: ')+list(c.missingEquipment.map(equipmentName)),
 disliked_ingredient:phrase('مكوّن مستبعد: ','Excluded ingredient: ')+list(c.disliked.map(name)),
 declared_allergen:phrase('حساسية معلنة في: ','Declared allergen in: ')+list(c.known.map(name)),
 unknown_allergen:phrase('معلومات حساسية غير مكتملة: ','Unknown allergen label: ')+list(c.unknown.map(name)),
 invalid_ingredient:phrase('بيانات مكونات غير صالحة','Invalid ingredient data')
 }[reason]||phrase('سبب غير معروف','Unknown reason'))).join(' · ')}
const normalizeSearchText=value=>String(value??'').normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640\u0300-\u036F]/g,'').replace(/[إأآٱ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/ؤ/g,'و').replace(/ئ/g,'ي').replace(/\u0621/g,'').replace(/\u06CC/g,'ي').replace(/\u06A9/g,'ك').replace(/[\u0660-\u0669\u06F0-\u06F9]/g,d=>String(d.charCodeAt(0)-(d<='\u0669'?0x660:0x6F0))).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const recipeSearchCache=new Map();
const recipeSearchText=r=>{let cached=recipeSearchCache.get(r.id);if(cached==null){const mealWords={breakfast:'فطار إفطار breakfast',lunch:'غدا غداء lunch',dinner:'عشا عشاء dinner'};cached=normalizeSearchText([r.ar,r.en,...(r.meals??[]).map(m=>mealWords[m]??''),...(r.items??[]).flatMap(x=>{const i=expandedNames[x.ingredient]||names[x.ingredient];return i?[i.ar,i.en]:[]})].join(' '));recipeSearchCache.set(r.id,cached)}return cached};
const searchTermMatches=(haystack,term)=>haystack.includes(term)||(term.startsWith('ال')&&term.length>3&&haystack.includes(term.slice(2)));
function catalogFilterActive(){return Boolean($('catalog-search').value.trim())||$('catalog-meal-filter').value!=='all'||catalogSelectedOnly}
function clearCatalogFilter(focus=false){catalogDeselectGrace.clear();$('catalog-search').value='';$('catalog-meal-filter').value='all';catalogSelectedOnly=false;$('catalog-selected-only').setAttribute('aria-pressed','false');applyCatalogFilter();if(focus)$('catalog-search').focus()}
function applyCatalogFilter(){
 const focusedRow=document.activeElement?.closest?.('.recipe-choice');
 const rawQuery=$('catalog-search').value,terms=normalizeSearchText(rawQuery).split(' ').filter(Boolean),mealFilter=$('catalog-meal-filter').value;let shown=0,shownDisabled=0,selectedTotal=0,hiddenSelected=0,graceShown=0;
 for(const r of CATALOG.recipes){const cb=$('recipe_'+r.id),row=cb?.closest('.recipe-choice');if(!row)continue;if(cb.checked)selectedTotal++;const haystack=recipeSearchText(r);const grace=!cb.checked&&catalogDeselectGrace.has(r.id);const visible=grace||((mealFilter==='all'||r.meals.includes(mealFilter))&&(!catalogSelectedOnly||cb.checked)&&terms.every(term=>searchTermMatches(haystack,term)));row.hidden=!visible;row.classList.toggle('deselect-grace',grace&&visible);if(grace&&visible)graceShown++;if(visible){shown++;if(cb.disabled)shownDisabled++}else if(cb.checked)hiddenSelected++}
 const total=CATALOG.recipes.length,active=catalogFilterActive(),noneSelected=catalogSelectedOnly&&!selectedTotal;
 let catalogStatus=noneSelected&&graceShown?phrase('لسه ما اخترتش وصفات.','You have not selected any recipes yet.'):!shown?(noneSelected?phrase('لسه ما اخترتش وصفات. امسح الفلتر علشان تختار من الكل.','You have not selected any recipes yet. Clear the filter to choose from all recipes.'):phrase('مفيش وصفات مطابقة للبحث ده. امسح البحث أو غيّر الفلتر علشان تشوف الكل.','No recipes match this search. Clear the search or change the filter to see all recipes.')):active?phrase('ظاهر ','Showing ')+int(shown)+phrase(' من ',' of ')+recipeCounted(total)+phrase(' — الوصفات المختارة المخفية لسه مختارة.',' — selected recipes that are hidden stay selected.')+(hiddenSelected?phrase(' (منها ',' (')+int(hiddenSelected)+phrase(' مختارة مخفية)',' selected hidden)'):''):phrase('ظاهر الكل: ','Showing all: ')+recipeCounted(total);
 if(graceShown)catalogStatus+=phrase(' في وصفة شلتها من الاختيار ولسه ظاهرة هنا علشان تقدر ترجعها؛ هتختفي لما تغيّر البحث أو الفلاتر.',' A recipe you just deselected is still shown here so you can undo it; it will hide when you change the search or filters.');
 if(rawQuery.trim()&&!terms.length)catalogStatus+=phrase(' البحث ده مفيهوش حروف أو أرقام قابلة للبحث، فمش بيضيّق النتائج.',' That search has no searchable letters or numbers, so it does not narrow the results.');
 if(shown&&shownDisabled===shown)catalogStatus+=phrase(' كل الوصفات الظاهرة غير متاحة للاختيار بشروطك الحالية؛ راجع المعدات والحساسية والمكونات المستبعدة فوق، أو امسح البحث والفلاتر.',' Every recipe shown is unavailable under your current restrictions; review equipment, allergies and excluded ingredients above, or clear the search and filters.');
 $('catalog-search-clear').hidden=!active;
 $('catalog-selected-only').textContent=t('selectedOnly')+' · '+int(selectedTotal);
 liveText($('catalog-search-status'),catalogStatus);
 const empty=$('catalog-empty');empty.hidden=shown!==0;
 if(focusedRow?.hidden){const rows=[...$('catalog-rows').querySelectorAll('.recipe-choice')],at=rows.indexOf(focusedRow);const next=rows.slice(at+1).find(r=>!r.hidden)||rows.slice(0,at).reverse().find(r=>!r.hidden);(next?.querySelector('input')||$('catalog-search-status')).focus()}
 if(!shown){$('catalog-empty-title').textContent=noneSelected?phrase('لسه ما اخترتش وصفات','No recipes selected yet'):t('catalogNoMatch');$('catalog-empty-help').textContent=noneSelected?phrase('امسح فلتر «المختارة بس» علشان تشوف الكتالوج وتختار منه.','Clear the Selected only filter to browse the catalog and pick recipes.'):t('catalogNoMatchHelp');let emptyClear=$('catalog-empty-clear');if(!emptyClear){emptyClear=el('button');emptyClear.type='button';emptyClear.id='catalog-empty-clear';emptyClear.onclick=()=>clearCatalogFilter(true);empty.append(emptyClear)}emptyClear.textContent=t('clearSearch')}
 return shown;
}
function updateCatalog(){
 $('catalog-panel').hidden=!expanded();if(!expanded())return;
 const r=currentScope();
 liveText($('catalog-count'),phrase('المختار: ','Selected: ')+int(r.count)+' / '+int(r.limit)+(r.invalid.length?' · '+phrase('مش مناسبة لشروطك: ','Not matching your restrictions: ')+int(r.invalid.length):''));
 for(const c of r.candidates){const cb=$('recipe_'+c.recipe.id),meta=$('recipe_meta_'+c.recipe.id),reason=$('recipe_reason_'+c.recipe.id);cb.disabled=c.recipe.recipeRole!=='main'||(!c.eligible&&!cb.checked);cb.setAttribute('aria-label',phrase(c.recipe.ar,c.recipe.en));meta.textContent=c.recipe.meals.map(meal).join(' · ')+' · '+plannedServings(c.recipe.servings);reason.hidden=c.eligible;reason.textContent=catalogReason(c);reason.className='recipe-reason'+(c.eligible?'':' recipe-ineligible')}
 const uncovered=$('catalog-uncovered');uncovered.hidden=!r.uncovered.length;liveText(uncovered,r.uncovered.length?phrase('وجبات مطلوبة من غير مرشح مناسب: ','Requested slots without an eligible candidate: ')+list(r.uncovered.map(x=>formatDay(x.date)+' '+meal(x.meal))):'');
 applyCatalogFilter();
}
let invalidIds=[];
const preferenceOrder=['meals','equipment','restrictions'];let preferencePane='meals';
function showPreferencePane(name,focus=false){if(!preferenceOrder.includes(name))return;preferencePane=name;for(const el of document.querySelectorAll('[data-preference-pane]'))el.hidden=el.dataset.preferencePane!==name;for(const b of document.querySelectorAll('[data-preference-tab]'))b.setAttribute('aria-pressed',String(b.dataset.preferenceTab===name));const next=$('next2'),back=$('back1');if(next)next.setAttribute('aria-controls',name==='restrictions'?'wizard-step-2':'pref-'+preferenceOrder[preferenceOrder.indexOf(name)+1]);if(back)back.setAttribute('aria-controls',name==='meals'?'wizard-step-0':'pref-'+preferenceOrder[preferenceOrder.indexOf(name)-1]);if(focus)document.querySelector('#pref-'+name+' h2')?.focus()}
function revealPreferenceField(field){const pane=field?.closest('[data-preference-pane]');if(pane)showPreferencePane(pane.dataset.preferencePane,false);else if(field?.closest('#recipes-host')){showPreferencePane('restrictions',false);return $('edit-recipe-scope')}return field}

function clearInvalidMarks(){for(const n of document.querySelectorAll('[aria-invalid="true"],[aria-describedby~="form-error"]')){n.removeAttribute('aria-invalid');const ids=(n.getAttribute('aria-describedby')||'').split(/\s+/).filter(x=>x&&x!=='form-error');if(ids.length)n.setAttribute('aria-describedby',ids.join(' '));else n.removeAttribute('aria-describedby')}}
function applyInvalidMarks(list){for(const n of list){n.setAttribute('aria-invalid','true');const ids=new Set((n.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));ids.add('form-error');n.setAttribute('aria-describedby',[...ids].join(' '))}}
function setError(key=''){const same=key===errorKey;errorKey=key;clearInvalidMarks();if(!same)invalidIds=[];const e=$('form-error');e.hidden=!key;e.textContent=key?phrase(...messages[key]):'';if(key&&invalidIds.length)applyInvalidMarks(invalidIds.map(id=>$(id)).filter(Boolean))}
function markInvalid(key,fields){setError(key);clearInvalidMarks();const list=fields.filter(Boolean);invalidIds=list.map(n=>n.id).filter(Boolean);applyInvalidMarks(list);revealPreferenceField(list[0])?.focus();return false}
function focusInvalidStep(i){if(step!==i){step=i;furthest=Math.max(furthest,step);status()}revealPreferenceField(invalidIds.map(id=>$(id)).find(Boolean))?.focus()}
function optionLabels(){$('dataset').setAttribute('aria-label',t('catalogMode'));$('pantry-ingredient').setAttribute('aria-label',t('ingredient'));$('city').setAttribute('aria-label',t('city'));$('store').setAttribute('aria-label',t('store'));for(const o of $('pantry-ingredient').options)o.text=name(o.value);const selected=names[$('pantry-ingredient').value];$('pantry-amount-label').textContent=t('amount')+' ('+unit(selected.unit)+')'}
function status(){const days=duration();for(const day of $('slot-options').children)day.hidden=Number(day.dataset.dayIndex)>=days;$('duration-label').textContent=phrase('مدة الخطة','Plan duration');$('fill-meals').textContent=phrase('اختار كل الوجبات','Select all meals');$('duration-note').textContent=phrase('اختار وجبات الأيام المعروضة. الأيام الجديدة بدون تحديد لحد ما تختار.','Pick meals on the displayed days. Newly added days start unselected.');for(const o of $('duration-days').options)o.textContent=int(Number(o.value))+phrase(' يوم',Number(o.value)===1?' day':' days');const slots=selectedSlots().length;for(const [i,date] of inputDates.entries())for(const m of mealKeys)$('slot_'+i+'_'+m).setAttribute('aria-label',formatDay(date)+' '+meal(m));liveText($('meal-count'),mealCount(slots)+(slots?'':phrase(' — اختار وجبة واحدة على الأقل.',' — pick at least one meal.')));liveText($('dislike-count'),phrase('مكونات مستبعدة: ','Excluded ingredients: ')+int(selectedDislikes().length));
 $('split').disabled=$('store').value!=='any';liveText($('split-note'),expanded()?phrase('المقارنة مش متاحة مع الوصفات دي.','Comparison is not available for these recipes.'):$('split').disabled?phrase('متجر واحد بس، فمفيش مقارنة.','One store only, so no comparison.'):'');
 liveText($('step-count'),phrase('خطوة ','Step ')+int(step+1)+phrase(' من ',' of ')+int(3));
 $('wizard-progress').setAttribute('aria-label',phrase('خطوات التخطيط','Planner steps'));
 for(const btn of $('wizard-progress').querySelectorAll('button')){const i=Number(btn.dataset.step);btn.disabled=i>furthest;btn.classList.toggle('active',i===step);if(i===step)btn.setAttribute('aria-current','step');else btn.removeAttribute('aria-current')}
 for(const view of document.querySelectorAll('[data-view]'))view.hidden=Number(view.dataset.view)!==step;showPreferencePane(preferencePane,false);
 optionLabels();updateCatalog();review();updateClearLot();savePlanner();
}
function renderLots(){const box=$('pantry-lots');box.replaceChildren();if(!pantryLots.length)box.append(el('p',phrase('مفيش موجود مضاف.','No pantry lots added.'),'muted'));
 pantryLots.forEach((lot,i)=>{const content=append(el('div'),el('strong',name(lot.ingredient)),el('small',quantity(lot.amount,lot.unit)+' · '+phrase('صالح لحد ','Usable through ')+formatDay(lot.expiresOn)));const remove=el('button',phrase('حذف','Remove'));remove.type='button';remove.id='lot-remove-'+i;remove.setAttribute('aria-label',phrase('حذف ','Remove ')+name(lot.ingredient)+' '+int(i+1));remove.onclick=()=>{const label=name(lot.ingredient);pantryLots.splice(i,1);invalidate();renderLots();review();$('pantry-status').textContent=phrase('اتحذفت كمية ','Removed the ')+label+phrase(' من الموجود.',' pantry lot.');const buttons=$('pantry-lots').querySelectorAll('.lot-row button');(buttons[Math.min(i,buttons.length-1)]||$('add-lot')).focus()};box.append(append(el('div',null,'lot-row'),content,remove))});
}
const themeStorage='kaffini-appearance';let theme='system';
try{const stored=localStorage.getItem(themeStorage);if(['system','light','dark'].includes(stored))theme=stored}catch{}
const systemDark=window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme(){const value=theme==='system'?(systemDark.matches?'dark':'light'):theme;document.documentElement.dataset.theme=value;document.documentElement.style.colorScheme=value;$('appearance').value=theme}
$('appearance').onchange=()=>{theme=$('appearance').value;try{localStorage.setItem(themeStorage,theme)}catch{}applyTheme()};
systemDark.addEventListener('change',()=>{if(theme==='system')applyTheme()});
applyTheme();
function labels(){document.title=phrase('كفّيني · تجربة داخلية','Kaffini · Internal lab');document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';$('lang').textContent=lang==='ar'?'English':'العربية';$('lang').lang=lang==='ar'?'en':'ar';$('lang').setAttribute('aria-label',phrase('التبديل إلى الإنجليزية','Switch to Arabic'));document.querySelector('meta[name="description"]').content=phrase('كفّيني: خطة أكل على قد ميزانيتك. أسعار البائعين لقطات بتاريخها، وخطة التجربة خيالية ومكتوب عليها كده.','Kaffini: a meal plan that fits your budget. Seller prices are dated snapshots; the trial plan is fictional and labelled.');document.querySelectorAll('[data-i18n]').forEach(e=>e.textContent=t(e.dataset.i18n));document.querySelectorAll('[data-ar]').forEach(e=>e.textContent=e.dataset[lang]);setPhotoLanguage();document.querySelectorAll('.slot-day>strong[data-date]').forEach(e=>e.textContent=formatDay(e.dataset.date));$('appearance').setAttribute('aria-label',t('appearance'));$('catalog-search').placeholder=phrase('مثال: عدس','Example: lentil');$('catalog-search').setAttribute('aria-label',t('catalogSearch'));$('catalog-meal-filter').setAttribute('aria-label',t('catalogMealFilter'));for(const o of $('catalog-meal-filter').options)o.textContent=t(o.dataset.i18n)+' ('+int(o.value==='all'?CATALOG.recipes.length:CATALOG.recipes.filter(r=>r.meals.includes(o.value)).length)+')';$('planner').setAttribute('aria-label',phrase('مخطط الوجبات','Meal planner'));$('result').setAttribute('aria-label',phrase('نتيجة الخطة','Plan result'));$('pantry-expiry').lang=locale();setError(errorKey);$('pantry-status').textContent='';renderLots();status();renderApiStatus();renderCalories();updateOfflineNote();renderPersistNote()}
for(let i=1;i<=7;i++){const o=el('option');o.value=String(i);$('duration-days').append(o)}$('duration-days').value='2';$('fill-meals').onclick=()=>{for(let i=0;i<duration();i++)for(const m of mealKeys)$('slot_'+i+'_'+m).checked=true;invalidate()};
for(const [i,date] of inputDates.entries()){const group=el('div',null,'slot-day');group.dataset.dayIndex=String(i);const hd=el('strong',formatDay(date));hd.dataset.date=date;const row=el('div');for(const m of mealKeys){const l=check('slot_'+i+'_'+m,({breakfast:'فطار',lunch:'غدا',dinner:'عشا'})[m],({breakfast:'Breakfast',lunch:'Lunch',dinner:'Dinner'})[m],i<2&&m!=='dinner');l.querySelector('input').setAttribute('aria-label',formatDay(date)+' '+meal(m));row.append(l)}append(group,hd,row);$('slot-options').append(group)}
for(const [id,ar,en,on] of [['stove','بوتاجاز','Stovetop',true],['oven','فرن','Oven',false],['fridge','تلاجة','Fridge',true],['food_thermometer','ترمومتر','Thermometer',false]]){const l=check(id,ar,en,on),img=photoFor('equipment',id,'equipment-photo');if(img){img.setAttribute('aria-hidden','true');const input=l.querySelector('input'),title=l.lastChild;input.setAttribute('aria-label',phrase(ar,en));input.dataset.equipmentAr=ar;input.dataset.equipmentEn=en;const circle=el('span',null,'equipment-selection');circle.setAttribute('aria-hidden','true');const caption=append(el('div',null,'equipment-caption'),title,circle);l.replaceChildren(input,img,caption);l.classList.add('photo-equipment')} $('equipment-options').append(l)}
for(const id of allergyKeys)$('allergy-options').append(check('allergy_'+id,...allergyLabels[id],false));
for(const i of allIngredients){const l=check('dislike_'+i.id,i.ar,i.en,false),img=photoFor('ingredients',i.id,'ingredient-photo');if(img){img.setAttribute('aria-hidden','true');l.insertBefore(img,l.lastChild)}$('dislike-options').append(l);const opt=el('option');opt.value=i.id;$('pantry-ingredient').append(opt)}
pantryDraftBase={ingredient:$('pantry-ingredient').value,expiry:$('pantry-expiry').value};
for(const r of CATALOG.recipes){const l=el('label',null,'recipe-choice'),cb=el('input');cb.type='checkbox';cb.id='recipe_'+r.id;l.htmlFor=cb.id;cb.value=r.id;const content=el('div',null,'recipe-copy');const title=el('strong');title.dataset.ar=r.ar;title.dataset.en=r.en;const meta=el('small',null,'recipe-meta');meta.id='recipe_meta_'+r.id;const seen=new Set(),ings=(r.items??[]).map(x=>expandedNames[x.ingredient]||names[x.ingredient]).filter(i=>i&&!seen.has(i.id)&&seen.add(i.id));const preview=el('small',null,'recipe-ingredients');preview.id='recipe_ingredients_'+r.id;preview.dataset.ar='المكونات: '+ings.slice(0,4).map(i=>i.ar).join(' · ')+(ings.length>4?' · وغيرها':'');preview.dataset.en='Ingredients: '+ings.slice(0,4).map(i=>i.en).join(' · ')+(ings.length>4?' · and more':'');const reason=el('small');reason.id='recipe_reason_'+r.id;reason.hidden=true;cb.setAttribute('aria-describedby',meta.id+' '+preview.id+' '+reason.id);append(content,title,meta,preview,reason);const illustration=photoFor('recipes',r.id,'recipe-photo');if(illustration){illustration.setAttribute('aria-hidden','true');l.classList.add('has-photo');append(l,cb,illustration,content);content.append(recipePhotoNote())}else append(l,cb,content);$('catalog-rows').append(l)}
initVisualShelf();

// Planner persistence (lane I): opt-in only, off by default. Nothing is
// written until the user turns on #persist-optin; the single
// 'kaffini-planner' record's presence IS the opt-in, and turning it off
// (or the erase button) removes the record. Stored: planner choices only
// (budget/people/city/store/split/dataset/slots/equipment/allergies/
// dislikes/recipes/pantry lots) -- never results, prices, search text,
// selected-only filter, or shopping ticks. Restore validates every field
// against the same allowlists the UI offers; anything else is discarded
// and the record erased, never partially trusted.
const plannerStorage='kaffini-planner';let persistOptIn=false,persistNote='';
function plannerSnapshot(){return {v:1,durationDays:duration(),people:$('people').value,budget:$('budget').value,city:$('city').value,store:$('store').value,split:$('split').checked,dataset:$('dataset').value,slots:selectedSlots().map(x=>x.date+'|'+x.meal),equipment:equipmentKeys.filter(x=>$(x).checked),allergies:allergyKeys.filter(x=>$('allergy_'+x).checked),dislikes:selectedDislikes(),recipes:chosenRecipes(),pantry:pantryLots.map(x=>({ingredient:x.ingredient,amount:x.amount,unit:x.unit,expiresOn:x.expiresOn}))}}
function savePlanner(){if(!persistOptIn)return;try{localStorage.setItem(plannerStorage,JSON.stringify(plannerSnapshot()))}catch{}}
function erasePlanner(){try{localStorage.removeItem(plannerStorage)}catch{}}
function renderPersistNote(){const note=$('persist-status');if(!note)return;note.hidden=!persistNote;note.textContent=persistNote==='restored'?phrase('رجّعنا اختياراتك المحفوظة على الجهاز ده. تقدر تمسحها في أي وقت.','Your choices saved on this device were restored. You can erase them at any time.'):persistNote==='saved'?phrase('الحفظ شغال على الجهاز ده بس. اختياراتك مش بتتبعت لأي مكان.','Saving is on for this device only. Your choices are never sent anywhere.'):persistNote==='erased'?phrase('اتمسحت الاختيارات المحفوظة من الجهاز ده، والحفظ مقفول.','Saved choices were erased from this device and saving is off.'):'';$('persist-clear').hidden=!persistOptIn}
function restorePlanner(){let raw=null;try{raw=localStorage.getItem(plannerStorage)}catch{}if(!raw)return;let d=null;try{d=JSON.parse(raw)}catch{}const bad=()=>{erasePlanner()};if(!d||typeof d!=='object'||Array.isArray(d)||d.v!==1)return bad();const text=v=>typeof v==='string'&&v.length<=16;if(!text(d.people)||!text(d.budget))return bad();if(!['cairo','giza','alex','other'].includes(d.city)||!['any','fixture_a','fixture_b'].includes(d.store)||!['initial','expanded'].includes(d.dataset)||typeof d.split!=='boolean')return bad();const idList=(v,allowed,cap)=>Array.isArray(v)&&v.length<=cap&&v.every(x=>allowed.includes(x))?[...new Set(v)]:null;const savedDays=d.durationDays===undefined?2:d.durationDays;if(!Number.isInteger(savedDays)||savedDays<1||savedDays>7)return bad();const slots=idList(d.slots,inputDates.slice(0,savedDays).flatMap(date=>mealKeys.map(m=>date+'|'+m)),21);const equipment=idList(d.equipment,equipmentKeys,equipmentKeys.length);const allergies=idList(d.allergies,allergyKeys,allergyKeys.length);const dislikes=idList(d.dislikes,allIngredients.map(x=>x.id),allIngredients.length);const recipes=idList(d.recipes,CATALOG.recipes.map(x=>x.id),MAX_CANDIDATES);if(!slots||!equipment||!allergies||!dislikes||!recipes)return bad();if(!Array.isArray(d.pantry)||d.pantry.length>60)return bad();const lots=[];for(const lot of d.pantry){const ing=allIngredients.find(x=>x.id===lot?.ingredient);if(!ing||lot.unit!==ing.unit||!Number.isInteger(lot.amount)||lot.amount<1||lot.amount>1000000||typeof lot.expiresOn!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(lot.expiresOn)||Number.isNaN(Date.parse(lot.expiresOn+'T00:00:00Z')))return bad();lots.push({ingredient:lot.ingredient,amount:lot.amount,unit:lot.unit,expiresOn:lot.expiresOn})}
 $('duration-days').value=String(savedDays);$('people').value=d.people;$('budget').value=d.budget;$('city').value=d.city;$('store').value=d.store;$('split').checked=d.split;$('dataset').value=d.dataset;for(const [i,date] of inputDates.entries())for(const m of mealKeys)$('slot_'+i+'_'+m).checked=slots.includes(date+'|'+m);for(const x of equipmentKeys)$(x).checked=equipment.includes(x);for(const x of allergyKeys)$('allergy_'+x).checked=allergies.includes(x);for(const x of allIngredients)$('dislike_'+x.id).checked=dislikes.includes(x.id);for(const r of CATALOG.recipes)$('recipe_'+r.id).checked=recipes.includes(r.id);pantryLots=lots;persistOptIn=true;$('persist-optin').checked=true;persistNote='restored'}
$('persist-optin').onchange=()=>{persistOptIn=$('persist-optin').checked;if(persistOptIn){persistNote='saved';savePlanner()}else{persistNote='erased';erasePlanner()}renderPersistNote()};
$('persist-clear').onclick=()=>{persistOptIn=false;$('persist-optin').checked=false;persistNote='erased';erasePlanner();renderPersistNote();$('persist-optin').focus()};
// Offline wording (lane I): when the shell is served from the saved copy
// the user is told so, in-app, with what it means for their choices and
// for price freshness -- not left to guess from a stale-looking page.
function updateOfflineNote(){const note=$('offline-note');if(!note)return;const offline=!navigator.onLine;note.hidden=!offline;note.textContent=offline?phrase('مفيش اتصال دلوقتي. كفّيني شغال من النسخة المحفوظة على الجهاز، واختياراتك زي ما هي ومش بتتبعت لأي مكان. الأسعار المعروضة بتاريخها المكتوب جنبها، مش أسعار لحظية.','No connection right now. Kaffini is running from the copy saved on this device; your choices are unchanged and are never sent anywhere. Prices shown carry their own date and are not live.'):''}
addEventListener('offline',updateOfflineNote);addEventListener('online',updateOfflineNote);
$('lang').onclick=()=>{lang=lang==='ar'?'en':'ar';try{localStorage.setItem('kaffini-lang',lang)}catch{}labels();if(last&&!editing)render(last,lastSelection);else renderPending();$('lang-status').textContent=phrase('اللغة دلوقتي: العربية','Language is now English')};
function read(){const shiftDays=Math.round((Date.parse(TODAY_ISO)-Date.parse(snap))/86400000);const shiftIso=iso=>isoDay(new Date(Date.parse(iso)+shiftDays*86400000));let model=demoInput({asOf:TODAY_ISO,people:parsePlannerNumber($('people').value,true),budgetPiasters:egpToPiasters(parsePlannerNumber($('budget').value)),slots:selectedSlots(),equipment:equipmentKeys.filter(x=>$(x).checked),allergies:allergyKeys.filter(x=>$('allergy_'+x).checked),dislikes:selectedDislikes(),pantry:pantryLots.map(x=>({...x})),allowTwoStores:$('store').value==='any'&&$('split').checked});
 model.stores=model.stores.map(store=>({...store,offers:store.offers.map(o=>({...o,observedOn:shiftIso(o.observedOn),validThrough:o.validThrough?shiftIso(o.validThrough):o.validThrough}))}));
 if(expanded())return applyCatalogScope(model,CATALOG,chosenRecipes()).model;
 // Keep all initial price/ingredient meanings; extra confirmed pantry lots may be present but unused.
 const extras=new Set(pantryLots.map(x=>x.ingredient));model.ingredients.push(...CATALOG.ingredients.filter(x=>extras.has(x.id)&&!model.ingredients.some(i=>i.id===x.id)));
 if($('city').value!=='cairo')model.stores=[];
 else if($('store').value!=='any')model.stores=model.stores.filter(x=>x.id===$('store').value);
 return model;
}
function prefs(){return {dataset:$('dataset').value,recipeCount:chosenRecipes().length,city:$('city').value,store:$('store').value,split:$('store').value==='any'&&$('split').checked,allergies:allergyKeys.filter(x=>$('allergy_'+x).checked),dislikes:selectedDislikes(),equipment:equipmentKeys.filter(x=>$(x).checked),pantryCount:pantryLots.length}}
function review(){const sel=prefs(),box=$('review-summary');box.replaceChildren();
 let budget='—';const parsedBudget=parsePlannerNumber($('budget').value);try{if(parsedBudget!=null&&parsedBudget<=1000000)budget=money(egpToPiasters(parsedBudget))}catch{}const parsedPeople=parsePlannerNumber($('people').value,true);
 append(box,row(phrase('الميزانية','Budget'),budget),row(phrase('الأشخاص','People'),parsedPeople!=null?int(parsedPeople):'—'),row(phrase('الوجبات','Meals'),int(selectedSlots().length)));
 if(sel.dataset==='expanded')box.append(row(phrase('الوصفات المختارة','Selected recipes'),int(sel.recipeCount)+' / '+int(12)));
 if(sel.dataset!=='expanded'&&sel.city!=='cairo')box.append(row(phrase('المدينة','City'),t(cityLabels[sel.city])));
 if(sel.dataset!=='expanded'&&sel.store!=='any')box.append(row(phrase('المتجر','Store'),t(storeLabels[sel.store])));
 if(sel.allergies.length)box.append(row(phrase('حساسية من','Allergic to'),list(sel.allergies.map(id=>allergyLabels[id]?phrase(...allergyLabels[id]):phrase('حساسية غير معروفة','Unknown allergy')))));
 if(sel.dislikes.length)box.append(row(phrase('مكونات مستبعدة','Excluded ingredients'),list(sel.dislikes.map(name))));
 if(sel.pantryCount)box.append(row(phrase('كميات موجودة','Pantry amounts'),int(sel.pantryCount)));
 if(parsedPeople==null||parsedPeople<1||parsedPeople>12||parsedBudget==null||parsedBudget>1000000)box.append(el('p',phrase('عدد الأشخاص أو الميزانية مش صالحين لسه.','People or budget is not valid yet.'),'hint warning'));
 if(sel.dataset!=='expanded'&&sel.city!=='cairo')box.append(el('p',phrase('المدينة دي مفيش لها بيانات متاجر هنا، فالتكلفة ممكن ما تتحسبش.','No store data for this city here, so the cost may not be computable.'),'hint warning'));
 const stale=staleLotIndexes();if(stale.length)box.append(el('p',phrase('في ','')+int(stale.length)+phrase(' كمية موجودة صلاحيتها قبل أول وجبة، فمش هتتخصم.',' pantry amount(s) expire before the first meal and will not be deducted.'),'hint warning'));
}
function renderPending(){editing=true;document.title=phrase('كفّيني · تجربة داخلية','Kaffini · Internal lab');document.querySelector('main').dataset.state='pending';document.querySelector('aside').hidden=false;const p=panel(calcFailed?phrase('الخطة ما اتحسبتش','The plan was not calculated'):changed?phrase('الاختيارات اتغيرت','Choices changed'):phrase('خطتك في 3 خطوات','Your plan in 3 steps'));if(calcFailed){append(p,el('p',phrase('راجع البيانات والاختيارات المُعلَّمة، وبعدين احسب تاني. اختياراتك زي ما هي، ما اتغيّرش منها حاجة.','Check the marked inputs and choices, then calculate again. Your choices are unchanged.')))}else if(changed){append(p,el('p',phrase('النتيجة القديمة اتشالت علشان ما نعتمدش على تكلفة مش مطابقة. احسب الخطة بعد مراجعة اختياراتك.','The previous result was cleared to avoid stale costs. Review choices and calculate again.')))}else{const steps=el('ol',null,'pending-steps');append(steps,el('li',phrase('الميزانية وعدد الأشخاص وطريقة الشراء.','Budget, people and checkout preference.')),el('li',phrase('الوجبات المطلوبة، والمعدات، والحساسية والمكونات المستبعدة.','Requested meals, equipment, allergies and disliked ingredients.')),el('li',phrase('الموجود عندك، وبعدين «احسب الخطة».','Your pantry, then Calculate plan.')));append(p,steps,el('p',phrase('النتيجة تكلفة شراء كاملة بالعبوات والتوصيل، أو سبب واضح لو مش ممكنة — من غير تقليل وجبات أو تخفيف شروط من عندنا.','The result is a complete checkout cost including packs and delivery, or an explicit reason if that is impossible — meals and restrictions are never quietly reduced.')))}if(last&&!changed){const back=el('button',phrase('ارجع للنتيجة السابقة','Return to unchanged result'));back.type='button';back.onclick=()=>{editing=false;render(last,lastSelection);$('result').focus()};p.append(back)}$('result').replaceChildren(p);applyCaloriesVisibility()}
function invalidate(){calcFailed=false;last=null;lastSelection=null;changed=true;pickedItems.clear();setError();renderPending();status()}
function validate(i){if(i===0){const people=parsePlannerNumber($('people').value,true);if(people==null||people<1||people>12)return markInvalid('invalidPeople',[$('people')]);const budget=parsePlannerNumber($('budget').value);if(budget==null||budget>1000000)return markInvalid('invalidBudget',[$('budget')]);try{egpToPiasters(budget)}catch{return markInvalid('invalidBudget',[$('budget')])}}if(i===1&&!selectedSlots().length)return markInvalid('noMeal',[$('slot_0_breakfast')]);
 if(i===1&&expanded()){const r=currentScope(),hadCatalogFilter=catalogFilterActive();if((!r.count||r.count>r.limit||r.invalid.length)&&catalogFilterActive())clearCatalogFilter();if(hadCatalogFilter&&!catalogFilterActive())$('catalog-search-status').textContent+=phrase(' اتمسح البحث والفلاتر علشان تشوف الكتالوج كله وتصلح الاختيار.',' Search and filters were cleared so you can see the whole catalog and fix the selection.');if(!r.count)return markInvalid('catalogEmpty',[$('catalog-rows').querySelector('input:not(:disabled)')||$('dataset')]);if(r.count>r.limit)return markInvalid('catalogLimit',[...$('catalog-rows').querySelectorAll('input:checked')].slice(0,1));if(r.invalid.length)return markInvalid('catalogInvalid',r.invalid.map(x=>$('recipe_'+x.id)));if(r.uncovered.length)return markInvalid('catalogCoverage',r.uncovered.map(x=>$('slot_'+inputDates.indexOf(x.date)+'_'+x.meal)))}
 if(i===2){const stale=staleLotIndexes();if(stale.length)return markInvalid('staleLot',stale.map(i=>$('lot-remove-'+i)))}return true}
function move(index){if(!editing){renderPending()}if(index>step){for(let i=step;i<index;i++)if(!validate(i)){focusInvalidStep(i);return false}}setError();const previous=step;step=index;if(index===1&&previous!==1)preferencePane=previous===2?'restrictions':'meals';furthest=Math.max(furthest,step);status();if(step===1)showPreferencePane(preferencePane,true);else document.querySelector('[data-view="'+step+'"] h2')?.focus();return true}
$('next1').onclick=()=>move(1);$('next2').onclick=()=>{if(preferencePane==='meals'&&!selectedSlots().length){markInvalid('noMeal',[$('slot_0_breakfast')]);return}const i=preferenceOrder.indexOf(preferencePane);if(i===preferenceOrder.length-1)move(2);else showPreferencePane(preferenceOrder[i+1],true)};$('back1').onclick=()=>{const i=preferenceOrder.indexOf(preferencePane);if(i===0)move(0);else showPreferencePane(preferenceOrder[i-1],true)};$('back2').onclick=()=>move(1);
for(const b of document.querySelectorAll('[data-preference-tab]'))b.onclick=()=>showPreferencePane(b.dataset.preferenceTab,true);
$('edit-recipe-scope').onclick=()=>{showScreen('recipes');$('dataset').focus()};
for(const b of $('wizard-progress').querySelectorAll('button'))b.onclick=()=>move(Number(b.dataset.step));
$('pantry-ingredient').onchange=optionLabels;
$('add-lot').onclick=()=>{const amt=parsePlannerNumber($('pantry-amount').value,true),ingredient=$('pantry-ingredient').value,expiresOn=$('pantry-expiry').value;if(amt==null||amt<1||amt>1000000){markInvalid('invalidLotAmount',[$('pantry-amount')]);return}const expiryMs=/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)?Date.parse(expiresOn+'T00:00:00Z'):NaN;if(!Number.isFinite(expiryMs)||new Date(expiryMs).toISOString().slice(0,10)!==expiresOn){markInvalid('invalidLotExpiry',[$('pantry-expiry')]);return}const firstSlot=selectedSlots().map(x=>x.date).sort()[0];if(firstSlot&&expiresOn<firstSlot){markInvalid('expiredLot',[$('pantry-expiry')]);return}const existingLot=pantryLots.find(lot=>lot.ingredient===ingredient&&lot.expiresOn===expiresOn);if(existingLot&&existingLot.amount+amt>1000000){markInvalid('invalidLotAmount',[$('pantry-amount')]);return}if(!existingLot&&pantryLots.length>=60){setError('tooManyLots');$('add-lot').setAttribute('aria-describedby','pantry-status form-error');$('add-lot').focus();return}if(existingLot)existingLot.amount+=amt;else pantryLots.push({ingredient,amount:amt,unit:names[ingredient].unit,expiresOn});$('pantry-amount').value='';pantryDraftBase={ingredient,expiry:expiresOn};invalidate();renderLots();review();$('pantry-status').textContent=phrase(existingLot?'اتجمعت مع نفس الكمية الموجودة: ':'اتضافت للموجود: ',existingLot?'Merged with the existing lot: ':'Added to pantry: ')+name(ingredient)+' '+quantity(existingLot?existingLot.amount:amt,names[ingredient].unit)+phrase(existingLot?' بنفس تاريخ الصلاحية. تقدر تضيف كمية تانية أو تحسب الخطة.':'. تقدر تضيف كمية تانية أو تحسب الخطة.',existingLot?' with the same usable-through date. Add another lot or calculate the plan.':'. Add another lot or calculate the plan.');$('pantry-ingredient').focus()};
$('clear-lot').onclick=()=>{$('pantry-amount').value='';$('pantry-expiry').value=inputDates[1];$('pantry-ingredient').selectedIndex=0;pantryDraftBase={ingredient:$('pantry-ingredient').value,expiry:$('pantry-expiry').value};optionLabels();setError();$('pantry-status').textContent=phrase('اتمسحت مسودة الكمية الموجودة، والكميات المضافة قبل كده زي ما هي.','Pantry draft cleared; lots you already added are unchanged.');$('pantry-ingredient').focus()};
const softFieldCheck=(id,key,valid)=>{const field=$(id);field.addEventListener('blur',()=>{if(field.value.trim()===''&&id==='pantry-amount'){if(errorKey===key)setError();return}if(!valid()){setError(key);invalidIds=[id];applyInvalidMarks([field])}else if(errorKey===key)setError()})};
softFieldCheck('people','invalidPeople',()=>{const v=parsePlannerNumber($('people').value,true);return v!=null&&v>=1&&v<=12});
softFieldCheck('budget','invalidBudget',()=>{const v=parsePlannerNumber($('budget').value);if(v==null||v>1000000)return false;try{egpToPiasters(v);return true}catch{return false}});
softFieldCheck('pantry-amount','invalidLotAmount',()=>{const v=parsePlannerNumber($('pantry-amount').value,true);return v!=null&&v>=1&&v<=1000000});
$('catalog-search').addEventListener('input',()=>{catalogDeselectGrace.clear();applyCatalogFilter()});
$('catalog-search').addEventListener('keydown',e=>{if(e.key==='Escape'&&catalogFilterActive()){e.preventDefault();clearCatalogFilter(true)}});
$('catalog-meal-filter').addEventListener('change',()=>{catalogDeselectGrace.clear();applyCatalogFilter()});
$('catalog-search-clear').onclick=()=>clearCatalogFilter(true);
$('catalog-selected-only').onclick=()=>{catalogDeselectGrace.clear();catalogSelectedOnly=!catalogSelectedOnly;$('catalog-selected-only').setAttribute('aria-pressed',String(catalogSelectedOnly));applyCatalogFilter()};
let suggestPrevious=[];
function runSuggest(reroll){
 const out=$('suggest-status');
 try{
  const prefsNow=restrictionPrefs();
  const plan=planMealsWithinBudget({budgetPiasters:egpToPiasters(parsePlannerNumber($('budget').value)),people:parsePlannerNumber($('people').value,true),durationPreset:'one_week',mealsPerDay:3,tools:prefsNow.equipment,allergies:prefsNow.allergies,dislikedIngredientIds:prefsNow.dislikes,dislikedDishIds:reroll?suggestPrevious:[],allowTwoStores:true});
  if(plan.plan?.length){
   const ids=[...new Set(plan.plan.map(x=>x.recipe))];
   out.textContent=ids.slice(0,3).map(id=>name(id)).join(' · ')+phrase(' — الإجمالي التجريبي ',' — trial total ')+money(plan.totalPiasters);
   suggestPrevious=ids;$('suggest-again').hidden=false;
  }else{
   out.textContent=reroll?phrase('مفيش اقتراح تاني بالشروط دي.','No other suggestion under these restrictions.'):phrase('مفيش اقتراح داخل الميزانية دي. جرّب تزودها أو تغيّر الشروط.','No suggestion within this budget. Try a higher budget or different restrictions.');
   if(!reroll)$('suggest-again').hidden=true;
  }
 }catch{out.textContent=phrase('راجع الميزانية وعدد الأشخاص الأول.','Check the budget and people first.')}
}
$('suggest-week').onclick=()=>runSuggest(false);
$('suggest-again').onclick=()=>runSuggest(true);

const plannerInput=e=>{if(e.target.id==='persist-optin')return;if(e.target.id.startsWith('recipe_')){const rid=e.target.id.slice(7);if(!e.target.checked&&catalogSelectedOnly)catalogDeselectGrace.add(rid);else catalogDeselectGrace.delete(rid)}if(e.target.id==='dataset')catalogDeselectGrace.clear();if(['pantry-ingredient','pantry-amount','pantry-expiry','catalog-search','catalog-meal-filter'].includes(e.target.id)){if(!['catalog-search','catalog-meal-filter'].includes(e.target.id)){setError();updateClearLot()}return}
 if(e.target.id.startsWith('recipe_')&&chosenRecipes().length>MAX_CANDIDATES){e.target.checked=false;invalidate();markInvalid('catalogLimit',[e.target]);return}invalidate();if(e.target.id==='dataset'){renderLots();for(const i of allIngredients){const src=expanded()?(expandedNames[i.id]||i):i,span=$('dislike_'+i.id).closest('label').querySelector('span[data-ar]');span.dataset.ar=src.ar;span.dataset.en=src.en;span.textContent=src[lang]}}};$('planner').addEventListener('input',plannerInput);$('recipes-host')?.addEventListener('input',plannerInput);
function row(label,value){return append(el('div',null,'metric-row'),el('span',label),el('bdi',value))}
function panel(title){return append(el('section',null,'panel'),el('h2',title))}
function formatDay(date){return new Intl.DateTimeFormat(locale(),{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'))}
function action(txt,fn,cls=''){const n=el('button',txt,cls);n.type='button';n.onclick=fn;return n}
async function copyText(text,statusNode){try{await navigator.clipboard.writeText(text);statusNode.textContent=phrase('اتنسخت. الصقها في أي مكان.','Copied. Paste it anywhere.')}catch{const restore=document.activeElement,ta=el('textarea');ta.value=text;ta.setAttribute('readonly','');ta.setAttribute('aria-hidden','true');ta.tabIndex=-1;ta.style.position='fixed';ta.style.opacity='0';document.body.append(ta);ta.select();let ok=false;try{ok=document.execCommand('copy')}catch{}ta.remove();if(restore?.isConnected)restore.focus();statusNode.textContent=ok?phrase('اتنسخت. الصقها في أي مكان.','Copied. Paste it anywhere.'):phrase('النسخ مش متاح في المتصفح ده.','Copy is not available in this browser.')}}
async function shareContent(title,text,statusNode){try{await navigator.share({title,text});statusNode.textContent=phrase('اتشاركت.','Shared.')}catch(err){statusNode.textContent=err?.name==='AbortError'?phrase('المشاركة اتلغت، مفيش حاجة اتبعتت.','Sharing was cancelled; nothing was sent.'):phrase('المشاركة مش متاحة دلوقتي. انسخ النص والصقه.','Sharing is not available right now. Copy the text and paste it.')}}
// CSV download (round 6 lane A): wires the round-5 pure CSV builders to a
// real button. The builders already prepend a UTF-8 BOM (so Arabic opens
// correctly in Excel) and repeat the fictional-price disclaimer on every
// row; here we only guard against a missing/double BOM, hand the text to a
// Blob typed text/csv;charset=utf-8, and click a temporary download anchor.
// Focus stays on the button (the anchor is never focused), the outcome is
// announced in the same role=status node as copy/share, and a failure is
// surfaced to the user instead of being swallowed.
function downloadCsv(filename,csv,statusNode){
 try{
  if(typeof csv!=='string'||!csv.trim())throw new Error('empty csv');
  const safeName=/^[a-z0-9][a-z0-9.-]*\.csv$/i.test(filename)?filename:'fictional-export.csv';
  const text=csv.startsWith('\uFEFF')?csv:'\uFEFF'+csv;
  const blob=new Blob([text],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const link=el('a');link.href=url;link.download=safeName;link.hidden=true;
  document.body.append(link);
  try{link.click()}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  statusNode.textContent=phrase('اتنزّل ملف ','Downloaded ')+safeName+phrase(' — الأسعار اللي فيه افتراضية، مش أسعار سوق حقيقية.',' — prices in it are fictional, not real market prices.');
 }catch{
  statusNode.textContent=phrase('تنزيل CSV مش متاح في المتصفح ده. انسخ النص بدل كده.','CSV download is not available in this browser. Copy the text instead.');
 }
}
function editAt(index){move(index);document.querySelector('[data-view="'+step+'"] h2')?.focus()}
function editAtFocus(index,id){move(index);if(id==='dataset'){showScreen('recipes');$(id)?.focus();return}if(id==='city'||id==='store')document.querySelector('.purchase-details')?.setAttribute('open','');$(id)?.focus()}
// Live API status, in plain words: loading, current seller prices with
// their as-of date, or the saved copy with a retry. No jargon, no
// spinner theatre; the planner works the same in every state.
function renderApiStatus(){
 const node=$('api-status');if(!node)return;
 const retry=$('api-retry');
 if(apiState.status==='live'){
  node.textContent=phrase('أسعار البائعين من المصادر','Seller prices from sources')
   +(apiState.asOf?phrase(' · لحد ',' · as of ')+formatDay(apiState.asOf):'')
   +(apiState.count?' · '+counted(apiState.count,{zero:'سعر',one:'سعر',two:'سعرين',few:'أسعار',many:'سعر',other:'سعر'},{one:'price',other:'prices'}):'');
  node.dataset.state='live';if(retry)retry.hidden=true;
 }else if(apiState.status==='fallback'){
  node.textContent=phrase('مش قادرين نوصّل لخدمة الأسعار دلوقتي، فبنعرض النسخة المحفوظة.','We cannot reach the price service right now, so we are showing the saved copy.');
  node.dataset.state='fallback';if(retry)retry.hidden=false;
 }else{
  node.textContent=phrase('بنحدّث أسعار البائعين…','Updating seller prices…');
  node.dataset.state='loading';if(retry)retry.hidden=true;
 }
 if(retry)retry.textContent=phrase('حاول تاني','Try again');
}
async function refreshLiveApi(){
 apiState={...apiState,status:'loading'};renderApiStatus();
 const [health,prices]=await Promise.allSettled([priceApi.getHealth(),priceApi.getPrices({limit:500})]);
 if(health.status==='fulfilled'&&health.value?.ok)apiState.aiEnabled=health.value.ai?.enabled===true;
 const payload=prices.status==='fulfilled'?prices.value:null;
 const applied=payload?.source==='api'?setLiveExtractedRows(payload.prices):0;
 if(applied){
  apiState={status:'live',asOf:payload.asOf??null,count:applied,aiEnabled:apiState.aiEnabled};
 }else{
  apiState={status:'fallback',asOf:null,count:0,aiEnabled:apiState.aiEnabled};
 }
 renderApiStatus();
 if(last&&!editing)render(last,lastSelection);
}
// Shopping-list price blocks: extracted seller price first (seller,
// product, pack, cover cost, source date), pricier seller alternatives
// in a details, stale demoted with a tomato label, and a plain
// fictional label where no comparable extracted price exists. The
// fictional checkout total never changes; extracted totals exclude
// delivery/minimums, which the source pages do not state here.
function sellerSourceLine(prefix,o,piasters,asOf){
 const line=el('small',prefix);
 if(o.sourceUrl){const a=el('a',o.seller);a.href=o.sourceUrl;a.target='_blank';a.rel='noopener noreferrer';a.setAttribute('aria-label',phrase('مصدر سعر ','Price source: ')+o.seller);line.append(a)}
 else line.append(document.createTextNode(o.seller));
 line.append(document.createTextNode(' · '+o.pack+' · '+money(piasters)+' · '+formatDay(o.observedAt)));
 return line;
}
function extractedPriceBlock(line,asOf){
 const {options,stale}=extractedLineOptions(line,asOf);
 const box=el('div',null,'extracted-price');
 if(options.length){
  const best=options[0];
  box.append(sellerSourceLine(phrase('أرخص سعر: ','Cheapest: '),best,best.coverPiasters,asOf));
  if(options.length>1){
   const det=el('details',null,'extracted-alternatives');
   det.append(el('summary',phrase('بدائل تانية','Other options')));
   for(const o of options.slice(1,4))det.append(sellerSourceLine('',o,o.coverPiasters,asOf));
   if(options.length>4)det.append(el('small',phrase('وفي ','and ')+int(options.length-4)+phrase(' بديل أغلى',' pricier options'),'muted'));
   box.append(det);
  }
 }else if(stale){
  box.classList.add('stale');
  const staleLine=sellerSourceLine(phrase('سعر قديم: ','Old price: '),stale,stale.packPiasters,asOf);staleLine.append(document.createTextNode(phrase(' — مش داخل في الإجمالي.',' — excluded from totals.')));box.append(staleLine);
 }else{
  box.append(el('small',phrase('مفيش سعر مستخرج للمكوّن ده.','No extracted price for this ingredient.'),'muted'));
 }
 return box;
}
function extractedBasketPanel(lines,asOf,fictionalSubtotalPiasters){
 const b=extractedPriceBasket(lines,asOf);
 const panelNode=panel(phrase('بأسعار البائعين','At seller prices'));
 panelNode.classList.add('extracted-ledger');
 panelNode.append(el('p',apiState.status==='live'?phrase('أسعار البائعين وصلت دلوقتي من خدمة كفّيني، وكل سعر مكتوب جنبه البائع وتاريخه ورابط مصدره. ممكن تكون اتغيرت عند البائع، والإجمالي من غير توصيل ولا حد أدنى للطلب.','Seller prices just arrived from the Kaffini service, each with its seller, date and source link. They may have changed at the seller, and the total excludes delivery and order minimums.'):phrase('بنعرض النسخة المحفوظة من أسعار البائعين، وكل سعر مكتوب جنبه البائع وتاريخه. دي مش أسعار مباشرة وممكن تكون اتغيرت، والإجمالي من غير توصيل ولا حد أدنى للطلب.','Showing the saved copy of seller prices, each with its seller and date. These are not live prices and may have changed; the total excludes delivery and order minimums.')));
 if(b.splitPiasters!=null)panelNode.append(row(phrase('الأرخص لكل بند','Cheapest per item'),money(b.splitPiasters)));
 else panelNode.append(row(phrase('المتغطي بأسعار صالحة','Covered by fresh prices'),int(b.covered)+' / '+int(b.totalLines)+' · '+money(b.partialPiasters)),el('p',phrase('ده مجموع جزئي للبنود المتغطية بس.','Partial sum for covered items only.'),'hint warning'));
 const singleText=b.single?b.single.seller+' · '+money(b.single.totalPiasters):phrase('مفيش بائع واحد بيغطي الكل','No single seller covers everything');
 panelNode.append(el('small',phrase('بائع واحد: ','Single seller: ')+singleText+(b.splitPiasters!=null&&b.single&&b.single.totalPiasters>b.splitPiasters?phrase(' · التقسيم أوفر بـ ',' · Splitting saves ')+money(b.single.totalPiasters-b.splitPiasters):''),'muted'));
 const how=el('details',null,'how-calculated');
 how.append(el('summary',phrase('اتحسبت إزاي؟','How is this calculated?')));
 how.append(el('p',phrase('لكل بند بنختار أرخص عبوة مستخرجة صالحة تغطي الكمية المطلوبة، ونجمعها. الأسعار اللي عدّى عليها أكتر من 30 يوم أو تاريخها بعد تاريخ الخطة مش داخلة، والمنتج مش بالضرورة نفس منتج السطر التجريبي. روابط المصادر محفوظة مع البيانات المستخرجة.','For each item we pick the cheapest fresh extracted pack covering the needed amount and add them up. Prices older than 30 days or dated after the plan are excluded, and the product is not necessarily the trial line\'s product. Source links are kept with the extracted data.'),'muted'));
 panelNode.append(how);
 return panelNode;
}
const tabLabels=best=>({plan:phrase('الخطة','Plan'),shopping:phrase('التسوق','Shopping'),...(best?.pantryUsed?.length?{pantry:phrase('الموجود','Pantry')}:{}),settings:phrase('الإعدادات','Settings')});
let printHandlers=null;
function render(r,selection){
 editing=false;if(printHandlers){removeEventListener('beforeprint',printHandlers.before);removeEventListener('afterprint',printHandlers.after);printHandlers=null}document.querySelector('main').dataset.state='result';document.querySelector('aside').hidden=true;
 const result=$('result');result.replaceChildren();
 const best=r.best,candidateOnly=!!best&&!r.diagnostics.searchComplete,hard=r.classification==='infeasible',unknown=r.classification==='not_computable';
 const heading={within_budget:phrase('الخطة في حدود الميزانية','Within budget'),over_budget:phrase('الميزانية مش كفاية للخطة المطلوبة','Budget too low for requested plan'),no_feasible_menu:phrase('مفيش قائمة وجبات تحقق الشروط','No menu meets constraints'),no_priced_plan:unknown?phrase('التكلفة مش قابلة للحساب بالبيانات دي','Cost not computable with current data'):phrase('مفيش طلب شراء يحقق الشروط','No checkout satisfies constraints'),search_limited:r.diagnostics.candidateWithinBudget?phrase('خطة كاملة في حدود الميزانية','Complete candidate within budget'):phrase('البحث مش مكتمل، مفيش أقل سعر مؤكد','Search incomplete; minimum unproven')}[r.status];
 document.title=heading+' · '+phrase('كفّيني','Kaffini');const screens={},nav=el('nav',null,'result-nav');nav.setAttribute('aria-label',phrase('أقسام الخطة','Plan sections'));nav.setAttribute('role','tablist');
 const labels=tabLabels(best);
 function switchView(v,focus=true){resultView=v;for(const [k,screen] of Object.entries(screens))screen.hidden=k!==v;for(const [k,button] of Object.entries(buttons)){button.setAttribute('aria-selected',String(k===v));button.tabIndex=k===v?0:-1;button.classList.toggle('active',k===v)}if(focus){screens[v].querySelector('h2')?.focus()}}
 const buttons={};for(const [k,label] of Object.entries(labels)){const button=action(label,()=>switchView(k,false));button.dataset.resultTab=k;button.setAttribute('role','tab');button.id='result-tab-'+k;button.setAttribute('aria-controls','result-panel-'+k);buttons[k]=button;nav.append(button);const screen=el('section',null,'result-screen '+k+'-screen');screen.dataset.resultView=k;screen.setAttribute('role','tabpanel');screen.id='result-panel-'+k;screen.setAttribute('aria-labelledby',button.id);screen.tabIndex=0;screens[k]=screen}
 nav.addEventListener('keydown',e=>{const keys=Object.keys(buttons);const i=keys.indexOf(resultView);const rtl=document.documentElement.dir==='rtl';let next=null;if(e.key==='ArrowRight')next=keys[(i+(rtl?-1:1)+keys.length)%keys.length];else if(e.key==='ArrowLeft')next=keys[(i+(rtl?1:-1)+keys.length)%keys.length];else if(e.key==='Home')next=keys[0];else if(e.key==='End')next=keys[keys.length-1];if(next){e.preventDefault();switchView(next,false);buttons[next].focus()}});
 result.append(nav);
 // Print header lives on #result itself, not inside the shopping basket:
 // printing any result tab (plan/shopping/pantry/settings), and printing a
 // no-feasible-basket result, must still carry the fictional warning.
 // Handlers register unconditionally for the same reason; beforeprint also
 // lifts the remaining-only filter and opens collapsed details (recipe
 // ingredients, alternatives, scenarios) so paper is complete even where
 // details::details-content is unsupported, and afterprint restores both.
 const printHeader=el('div',null,'print-header');printHeader.hidden=true;append(printHeader,el('strong',phrase('كفّيني — تجربة داخلية','Kaffini — internal lab')),el('p',phrase('تحذير: الأسعار والمخزون خياليين للتجربة الداخلية، مش أسعار سوق حقيقية.','Warning: prices and inventory are fictional for this internal lab, not real market prices.')+' '+phrase('بتاريخ ','As of ')+formatDay(r.asOf)));result.append(printHeader);
 let printDetails=null,printHidden=null;
 printHandlers={before:()=>{if(!printHeader.isConnected)return;screens.shopping.classList.remove('remaining-only');printHeader.hidden=false;printDetails=[...result.querySelectorAll('details')].map(d=>[d,d.open]);for(const [d] of printDetails)d.open=true;printHidden=Object.entries(screens).map(([k,screen])=>[k,screen.hidden]);for(const screen of Object.values(screens))screen.hidden=false},after:()=>{printHeader.hidden=true;if(printDetails){for(const [d,wasOpen] of printDetails)d.open=wasOpen;printDetails=null}if(printHidden){for(const [k,wasHidden] of printHidden)screens[k].hidden=wasHidden;printHidden=null}if(screens.shopping.querySelector('#remaining-only')?.checked)screens.shopping.classList.add('remaining-only')}};
 addEventListener('beforeprint',printHandlers.before);addEventListener('afterprint',printHandlers.after);
 const hero=el('section',null,'result-header budget-ledger '+(hard?'over':unknown?'unavailable':''));
 const h=el('h2',heading);h.tabIndex=-1;hero.append(h);
 // Seller basket is the hero when extracted prices cover every line
 // (Ahmed core: seller prices with source); the fictional checkout
 // total stays visible underneath, labelled, never the headline.
 const sellerBasket=best?.carts?.length?extractedPriceBasket(best.carts.flatMap(c=>c.lines),r.asOf):null;
 const sellerHeroPiasters=sellerBasket?.splitPiasters??null;
 const shownTrial=candidateOnly?best.totalPiasters:r.minimumFeasiblePiasters;const total=el('strong',money(candidateOnly?shownTrial:(sellerHeroPiasters??shownTrial)),'cost');hero.append(total);
 if(candidateOnly)hero.append(el('small',phrase('إجمالي تجريبي لخطة مرشحة كاملة، مش أقل سعر مثبت.','Fictional trial total for a complete candidate, not a proven minimum.')));
 else if(sellerHeroPiasters!=null)hero.append(el('small',phrase('بأسعار البائعين المستخرجة، من غير توصيل · الإجمالي التجريبي الخيالي ','At extracted seller prices, before delivery · fictional trial total ')+money(r.minimumFeasiblePiasters)));
 const ledgerFacts=el('div',null,'ledger-facts');ledgerFacts.append(append(el('div'),el('small',phrase('الميزانية','Budget')),el('strong',money(r.budgetPiasters))));
 if(r.status==='within_budget')ledgerFacts.append(append(el('div'),el('small',phrase('فاضل','Remaining')),el('strong',money(r.budgetPiasters-(sellerHeroPiasters??r.minimumFeasiblePiasters)))));
 if(candidateOnly)ledgerFacts.append(append(el('div'),el('small',phrase('فرق الخطة المرشحة','Candidate budget difference')),el('strong',money(Math.abs(best.totalPiasters-r.budgetPiasters))),el('small',best.totalPiasters<=r.budgetPiasters?phrase('متبقي في التجربة','Remaining in trial'):phrase('زيادة في التجربة','Over in trial'))));
 if(r.status==='over_budget')ledgerFacts.append(append(el('div'),el('small',phrase('ناقص','Short by')),el('strong',money(r.budgetGapPiasters))));
 ledgerFacts.append(append(el('div'),el('small',phrase('الوجبات','Meals')),el('strong',best?int(best.plan.length)+' / '+int(r.requestedSlots.length):int(r.requestedSlots.length))));
 hero.append(ledgerFacts);
 if(Number.isFinite(r.minimumFeasiblePiasters)&&r.budgetPiasters>0&&(r.status==='within_budget'||r.status==='over_budget')){const bar=el('progress');bar.max=r.budgetPiasters;bar.value=Math.min(r.minimumFeasiblePiasters,r.budgetPiasters);bar.setAttribute('aria-label',phrase('التكلفة مقابل الميزانية','Cost versus budget'));bar.setAttribute('aria-valuetext',money(r.minimumFeasiblePiasters)+' / '+money(r.budgetPiasters));hero.append(bar)}
 if(best&&Number.isFinite(r.minimumFeasiblePiasters)&&(r.status==='within_budget'||r.status==='over_budget')){const sc=budgetScenarios({totalPiasters:r.minimumFeasiblePiasters,budgetPiasters:r.budgetPiasters,days:new Set(r.requestedSlots.map(x=>x.date)).size,people:r.people,meals:r.requestedSlots.length});const det=el('details',null,'budget-scenarios');det.append(el('summary',phrase('سيناريوهات الميزانية','Budget scenarios')));det.append(el('p',sc.labels.summary[lang]));const ul=el('ul');for(const x of [...sc.scenarios,...sc.tiers])ul.append(el('li',x.labels[lang]));if(sc.labels.perMeal)det.append(el('p',sc.labels.perMeal[lang]));det.append(ul);const bd=costBreakdown({totalPiasters:r.minimumFeasiblePiasters,people:r.people,meals:r.requestedSlots.length});if(bd)det.append(el('p',phrase('للفرد ','Per person ')+money(bd.perPerson.piasters)+phrase(' · للوجبة ',' · Per meal ')+money(bd.perMeal.piasters)));det.append(el('small',sc.labels.disclaimer[lang]));hero.append(det)}
 const ledgerActions=el('div',null,'ledger-actions');if(best)ledgerActions.append(action(phrase('قائمة التسوق','Shopping list'),()=>switchView('shopping'),'ledger-primary'));ledgerActions.append(action(phrase('اطبع الخطة وقائمة التسوق','Print plan & shopping list'),()=>window.print(),'ledger-secondary'));ledgerActions.append(action(phrase('عدّل الخطة','Edit plan'),()=>editAt(0),'ledger-secondary'));hero.append(ledgerActions);screens.plan.append(hero);
 if(r.status==='over_budget'){const p=panel(phrase('اختياراتك لو الميزانية مش كفاية','Your options when the budget is too low'));p.classList.add('decision-note');append(p,el('p',phrase('المطلوب '+money(r.budgetGapPiasters)+' زيادة علشان نفس الوجبات والشروط. مش هنقلل الوجبات أو نخفف الحساسية تلقائيًا.','Add '+money(r.budgetGapPiasters)+' to cover the same meals and restrictions. We never remove meals or relax allergies automatically.')));const min=action(phrase('استخدم أقل تكلفة كميزانية','Use minimum as budget'),()=>{$('budget').value=formatEgp(r.minimumFeasiblePiasters);invalidate();editAtFocus(0,'budget')});const overActions=append(el('div',null,'result-actions'),min);if(selection.dataset!=='expanded')overActions.append(action(phrase('راجع المدينة والمتجر والمقارنة','Review city, store and comparison'),()=>editAtFocus(0,'city')));append(overActions,action(phrase('راجع الوجبات والشروط','Review meals and restrictions'),()=>editAt(1)),action(phrase('راجع الموجود عندك','Review pantry'),()=>editAt(2)));p.append(overActions);screens.plan.append(p)}
 if(!best){const p=panel(phrase('محتاج تعديل منك','Your call'));p.classList.add('decision-note');append(p,el('p',phrase('مفيش تغيير تلقائي للوجبات أو الحساسية. راجع الأسعار والمخزون، أو اختار تعديل المعدات أو عدد الوجبات.','No automatic change to meals or allergies. Verify prices and inventory, or explicitly change equipment or requested slots.')));if(r.diagnostics.missingSlots.length)p.append(el('p',phrase('وجبات من غير بديل مناسب: ','Slots with no eligible option: ')+list(r.diagnostics.missingSlots.map(x=>formatDay(x.date)+' '+meal(x.meal)))));if(r.diagnostics.missingIngredients?.length)p.append(el('p',phrase('مكونات بدون عرض كافي: ','Ingredients without sufficient eligible offers: ')+list(r.diagnostics.missingIngredients.map(name))));
 const reasons=Object.create(null);for(const o of r.diagnostics.unavailableOffers??[])reasons[o.reason]=(reasons[o.reason]||0)+1;const labels={incomplete_offer:phrase('عروض ناقصة','Incomplete offers'),stale_price:phrase('أسعار قديمة','Stale price'),expired_price:phrase('أسعار منتهية','Expired price'),future_price:phrase('تاريخ سعر مستقبلي','Future price'),unknown_stock:phrase('مخزون غير معروف','Unknown stock'),out_of_stock:phrase('نفد المخزون','Out of stock')};for(const [reason,count] of Object.entries(reasons))p.append(row(labels[reason]||phrase('سبب غير معروف','Unknown reason'),int(count)));
 const noBestActions=append(el('div',null,'result-actions'));if(selection.dataset!=='expanded')noBestActions.append(action(phrase('راجع المدينة والمتجر','Review city and store'),()=>editAtFocus(0,'city')));else noBestActions.append(action(phrase('غيّر الوصفات','Change recipes'),()=>editAtFocus(1,'dataset')));append(noBestActions,action(phrase('راجع الوجبات والشروط','Review meals and restrictions'),()=>editAt(1)),action(phrase('راجع الموجود عندك','Review pantry'),()=>editAt(2)),action(phrase('راجع الميزانية','Review budget'),()=>editAtFocus(0,'budget')));p.append(noBestActions);screens.plan.append(p);
 const noCart=panel(phrase('مفيش فاتورة قابلة للحساب','No computable basket'));append(noCart,el('p',selection.dataset==='expanded'?phrase('الكتالوج الموسّع بدون أسعار، فمفيش فاتورة شراء. الخطة تبقى قابلة للحساب بس لو الموجود عندك بيغطي كل المكونات، أو ارجع لمثال الأسعار الخيالي من خطوة الوجبات.','The expanded catalog is unpriced, so there is no shopping basket. A plan is computable only if your pantry covers every ingredient, or switch back to the fictional priced example from the meals step.'):phrase('لسه مش متاح إجمالي شراء مكتمل، ومفيش أسعار بنفترضها.','No complete checkout total is available; we do not invent prices.')));const noCartActions=append(el('div',null,'result-actions'));if(selection.dataset!=='expanded')noCartActions.append(action(phrase('راجع المدينة والمتجر','Review city and store'),()=>editAtFocus(0,'city')));else noCartActions.append(action(phrase('غيّر الوصفات','Change recipes'),()=>editAtFocus(1,'dataset')));append(noCartActions,action(phrase('راجع الوجبات والوصفات','Review meals and recipes'),()=>editAt(1)),action(phrase('راجع الموجود عندك','Review pantry'),()=>editAt(2)));noCart.append(noCartActions);screens.shopping.append(noCart);
 }else{
 if(candidateOnly)screens.plan.append(el('div',phrase('دي نتيجة مرشحة بس، مش أقل تكلفة مثبتة.','Candidate only, not a proven minimum.'),'hint warning'));
 const plan=panel(phrase('خطة الوجبات','Meal plan'));plan.classList.add('meal-ledger');plan.append(el('p',phrase('الوصفات مسودات مش مجرّبة؛ راجع المكونات والملصقات.','Recipe drafts, not kitchen-tested; check ingredients and labels.'),'muted'));
 const calPlan=planCaloriesByDay(calBook,best.plan,id=>names[id]);let calSlotIndex=0;
 let prev='';for(const x of best.plan){if(x.date!==prev){const day=el('h3',formatDay(x.date),'plan-day');plan.append(day);const calDay=calPlan.days.find(d=>d.date===x.date);if(calDay)plan.append(el('small',phrase('سعرات اليوم للفرد: ','Calories today per person: ')+formatKcalRange(calDay.kcal,lang)+(calDay.missing.length?phrase(' — ناقص: ',' — missing: ')+list(calDay.missing.map(name)):''),'cal-plan-day muted'));prev=x.date}
  const left=append(el('div'),el('small',meal(x.meal),'meal-label'),el('strong',name(x.recipe)),el('small',servings(x.servings)));
  if(x.reusedServings)left.append(el('small',reusedServings(x.reusedServings),'reuse-note muted'));
  const cooked=x.batches*(names[x.recipe]?.servings??x.newServings);const prepared=!x.batches?phrase('من طبخة سابقة','From an earlier batch'):cooked!==x.servings?phrase('هنطبخ ','Cook ')+servings(cooked):'';const right=el('div',null,'meal-meta');if(prepared)right.append(el('small',prepared));
  const calSlot=calPlan.slots[calSlotIndex++];if(calSlot)right.append(el('small',formatKcalRange(calSlot.kcal,lang)+phrase(' للفرد',' per person'),'cal-meal-kcal'));
  const detail=el('details',null,'recipe-detail'),summary=el('summary',phrase('المقادير','Ingredients'));detail.append(summary);const recipe=expanded()?expandedNames[x.recipe]:initialNames[x.recipe];
  if(recipe?.items){detail.append(el('p',phrase('مقادير الدفعة · ','Batch ingredients · ')+servings(recipe.servings),'muted'));for(const one of recipe.items)detail.append(row(name(one.ingredient),quantity(one.amount,one.unit)))}
  if(calSlot){const calSources=[...new Set(calSlot.lines.filter(line=>line.entry?.source).map(line=>nutritionSourceLabel(line.entry,lang)))];if(calSources.length){const srcLine=el('small',phrase('مصادر السعرات: ','Calorie sources: '),'muted');calSources.forEach((src,i)=>{if(i)srcLine.append(document.createTextNode(' · '));srcLine.append(el('bdi',src))});detail.append(srcLine)}if(calSlot.usedOilDensityEstimate)detail.append(el('small',lang==='ar'?OIL_DENSITY_ESTIMATE.basisAr:OIL_DENSITY_ESTIMATE.basisEn,'muted'));if(calSlot.missing.length)detail.append(el('p',phrase('سعرات ناقصة لسه: ','Calories still missing for: ')+list(calSlot.missing.map(name)),'hint warning'))}
  const mealRow=el('div',null,'meal-row premium-meal');const picture=photoFor('recipes',x.recipe,'recipe-photo');if(picture){picture.setAttribute('aria-hidden','true');mealRow.append(picture);left.append(recipePhotoNote());mealRow.classList.add('has-photo')}plan.append(append(mealRow,left,right),detail)}
 const planStatus=el('p',null,'muted copy-status');planStatus.id='plan-copy-status';planStatus.setAttribute('role','status');const planText=()=>buildMealPlanText({plan:best.plan,totalPiasters:best.totalPiasters,budgetPiasters:r.budgetPiasters,people:r.people,asOf:formatDay(r.asOf),lang,nameOf:name,mealOf:meal,dayOf:formatDay,moneyOf:money});const planCsv=()=>buildMealPlanCsv({plan:best.plan,totalPiasters:best.totalPiasters,budgetPiasters:r.budgetPiasters,people:r.people,asOf:r.asOf,lang,nameOf:name,mealOf:meal,dayOf:formatDay,moneyOf:money});const planActions=el('div',null,'shopping-actions plan-actions');const planShareMenu=el('details',null,'share-menu');planShareMenu.append(el('summary',phrase('مشاركة','Share')));const planCopyBtn=action(phrase('انسخ الخطة','Copy plan'),()=>copyText(planText(),planStatus));planCopyBtn.setAttribute('aria-describedby','plan-copy-status');planShareMenu.append(planCopyBtn);if(navigator.share){const planShareBtn=action(phrase('شارك الخطة','Share plan'),()=>shareContent(phrase('خطة وجبات كفّيني — أسعار افتراضية','Kaffini meal plan — fictional prices'),planText(),planStatus));planShareBtn.setAttribute('aria-describedby','plan-copy-status');planShareMenu.append(planShareBtn)}const planCsvBtn=action(phrase('نزّل الخطة CSV (أسعار افتراضية)','Download plan CSV (fictional prices)'),()=>downloadCsv(mealPlanCsvFilename(r.asOf),planCsv(),planStatus));planCsvBtn.setAttribute('aria-describedby','plan-copy-status');planCsvBtn.dataset.csvDownload='plan';planShareMenu.append(planCsvBtn);planActions.append(planShareMenu);append(plan,planActions,planStatus);
 const explainBox=el('div',null,'ai-explain');const explainStatus=el('p',null,'muted copy-status');explainStatus.id='ai-explain-status';explainStatus.setAttribute('role','status');
 const explainBtn=action(phrase('ليه الاقتراح ده؟','Why this suggestion?'),async()=>{
  const first=best.plan[0];if(!first)return;
  explainBtn.disabled=true;explainStatus.textContent=phrase('ثانية واحدة…','One moment…');
  try{
   const recipe=names[first.recipe];const items=(recipe?.items??[]).slice(0,12);
   const answer=await aiLayer.explainSuggestion({recipeId:first.recipe,recipeAr:recipe?.ar??first.recipe,recipeEn:recipe?.en??first.recipe,meal:first.meal,people:r.people,ingredientNamesAr:items.map(i=>names[i.ingredient]?.ar??i.ingredient),ingredientNamesEn:items.map(i=>names[i.ingredient]?.en??i.ingredient),withinBudget:r.status==='within_budget'});
   explainBox.replaceChildren(el('p',lang==='ar'?answer.explanationAr:answer.explanationEn),el('small',(answer.source==='ai'?phrase('شرح من مساعد كفّيني الذكي. ','Explained by the Kaffini assistant. '):phrase('شرح جاهز من كفّيني. ','A ready-made Kaffini explanation. '))+(lang==='ar'?answer.safetyNoteAr:answer.safetyNoteEn),'muted'));
   explainStatus.textContent='';
  }catch{explainStatus.textContent=phrase('الشرح مش متاح دلوقتي، بس الخطة زي ما هي.','The explanation is not available right now; your plan is unchanged.')}
  explainBtn.disabled=false;
 });
 explainBtn.setAttribute('aria-describedby','ai-explain-status');plan.append(explainBtn,explainStatus,explainBox);
 screens.plan.append(plan);
 if(r.alternatives.length){const alt=el('details',null,'alternatives-ledger');alt.append(el('summary',phrase('بدائل تحقق نفس الشروط وعدد الوجبات','Alternatives meeting same constraints and slots')));r.alternatives.forEach(x=>alt.append(append(el('div',null,'meal-row'),el('span',x.plan.map(y=>name(y.recipe)).join(' · ')),el('bdi',money(x.totalPiasters)))));screens.plan.append(alt)}
 const shoppingHead=el('section',null,'shopping-head');const sh=el('h2',phrase('هتشتري إيه؟','Shopping list'));sh.tabIndex=-1;shoppingHead.append(sh);screens.shopping.append(shoppingHead);
 const shareText=()=>buildShoppingListText({carts:best.carts,totalPiasters:best.totalPiasters,asOf:formatDay(r.asOf),lang,nameOf:name,unitOf:unit,moneyOf:money,picked:pickedItems});
 const shopActions=el('div',null,'shopping-actions');
 const pickedCount=el('p',null,'picked-count');pickedCount.id='picked-count';pickedCount.setAttribute('role','status');
 const updatePicked=()=>{const total=best.carts.reduce((a,c)=>a+c.lines.length,0);liveText(pickedCount,total?phrase('علّمت ','Ticked ')+int(pickedItems.size)+phrase(' من ',' of ')+int(total):'');const bar=screens.shopping.querySelector('.picked-bar');if(bar){bar.max=Math.max(total,1);bar.value=pickedItems.size;bar.hidden=!total;bar.setAttribute('aria-valuetext',pickedCount.textContent)}const toggle=screens.shopping.querySelector('.remaining-toggle');if(toggle)toggle.hidden=!total;const clear=screens.shopping.querySelector('.clear-ticks');if(clear)clear.hidden=!total;const emptyNote=screens.shopping.querySelector('.remaining-empty');if(emptyNote)emptyNote.hidden=!(total&&pickedItems.size>=total&&screens.shopping.querySelector('#remaining-only')?.checked)};
 const copyStatus=el('p',null,'muted copy-status');copyStatus.id='shopping-copy-status';copyStatus.setAttribute('role','status');
 const copyBtn=action(phrase('انسخ القائمة','Copy list'),()=>copyText(shareText(),copyStatus));copyBtn.setAttribute('aria-describedby','shopping-copy-status');
 if(navigator.share){const listShareBtn=action(phrase('شارك القائمة','Share list'),()=>shareContent(phrase('قائمة شراء كفّيني — أسعار افتراضية','Kaffini shopping list — fictional prices'),shareText(),copyStatus));listShareBtn.setAttribute('aria-describedby','shopping-copy-status');shopActions.append(listShareBtn)}
 else shopActions.append(copyBtn);
 shopActions.append(action(phrase('اطبع الخطة وقائمة التسوق','Print plan & shopping list'),()=>window.print()));
 const shopMenu=el('details',null,'share-menu');shopMenu.append(el('summary',phrase('خيارات تانية','More options')));
 if(navigator.share)shopMenu.append(copyBtn);
 const listCsv=()=>buildShoppingListCsv({carts:best.carts,totalPiasters:best.totalPiasters,asOf:r.asOf,lang,nameOf:name,unitOf:unit,moneyOf:money,picked:pickedItems});
 const listCsvBtn=action(phrase('نزّل قائمة التسوق CSV (أسعار افتراضية)','Download shopping list CSV (fictional prices)'),()=>downloadCsv(shoppingListCsvFilename(r.asOf),listCsv(),copyStatus));listCsvBtn.setAttribute('aria-describedby','shopping-copy-status');listCsvBtn.dataset.csvDownload='shopping';shopMenu.append(listCsvBtn);
 const pickedBar=el('progress',null,'picked-bar');pickedBar.setAttribute('aria-label',phrase('تقدم التعليم','Ticking progress'));pickedBar.setAttribute('aria-describedby','picked-count');
 const remainingOnly=el('label',null,'check remaining-toggle');const remainingBox=el('input');remainingBox.type='checkbox';remainingBox.id='remaining-only';remainingOnly.htmlFor='remaining-only';remainingBox.setAttribute('aria-controls','shopping-basket');remainingBox.setAttribute('aria-describedby','picked-count');append(remainingOnly,remainingBox,el('span',phrase('اللي لسه ما اتعلّمش بس','Only unticked items')));
 const clearTicks=action(phrase('امسح التعليم','Clear ticks'),()=>{pickedItems.clear();screens.shopping.querySelectorAll('.cart-row.picked').forEach(rowNode=>{rowNode.classList.remove('picked');rowNode.querySelector('.pickup input').checked=false});updatePicked()},'clear-ticks');clearTicks.setAttribute('aria-controls','shopping-basket');clearTicks.setAttribute('aria-describedby','picked-count');
 shopMenu.append(remainingOnly,clearTicks);shopActions.append(shopMenu);
 const remainingEmpty=el('p',phrase('علّمت على كل حاجة في القائمة.','Everything in the list is ticked.'),'muted remaining-empty');remainingEmpty.hidden=true;append(screens.shopping,pickedCount,pickedBar,remainingEmpty,shopActions,copyStatus);updatePicked();
 const compareLine=el('p',null,'compare-line muted');{const s=best.comparison.singlePiasters,two=best.comparison.twoStorePiasters;compareLine.textContent=phrase('متجر واحد ','One store ')+(s==null?'—':money(s))+phrase(' · متجرين ',' · Two stores ')+(two==null?'—':money(two))+(s!=null&&two!=null&&s!==two?phrase(' · الفرق ',' · Difference ')+money(Math.abs(s-two)):'')}screens.shopping.append(compareLine);
 const basket=panel(phrase('إيصال المشتريات','Shopping receipt breakdown'));basket.id='shopping-basket';basket.classList.add('basket-receipt');
 if(!best.carts.length)basket.append(el('p',phrase('كل المكونات المطلوبة متغطية من الموجود.','All requirements covered by pantry.')));
 best.carts.forEach(c=>{const storeName=el('strong',phrase('متجر افتراضي ','Fictional store '));storeName.append(el('bdi',c.store==='fixture_a'?'A':c.store==='fixture_b'?'B':phrase('غير معروف','unknown')));const title=append(el('div',null,'cart-title'),storeName,el('bdi',money(c.totalPiasters)));basket.append(title,el('small',phrase('حد أدنى للطلب: ','Minimum order: ')+money(c.minimumPiasters),'minimum-note'));
  c.lines.forEach(l=>{const key=c.store+':'+l.ingredient;const rowNode=el('div',null,'cart-row');const label=el('label',null,'pickup');const tick=el('input');tick.type='checkbox';tick.id='pick-'+c.store+'-'+l.ingredient;label.htmlFor=tick.id;tick.checked=pickedItems.has(key);tick.setAttribute('aria-label',phrase('علّم في القائمة فقط: ','Mark in list only: ')+name(l.ingredient));tick.onchange=()=>{if(tick.checked)pickedItems.add(key);else pickedItems.delete(key);rowNode.classList.toggle('picked',tick.checked);updatePicked();
   // Under "remaining only" the just-ticked row is display:none, which
   // would drop keyboard focus to <body> mid-list. Move to the next
   // still-visible tick (or back to the toggle when none remain).
   if(tick.checked&&screens.shopping.classList.contains('remaining-only')){const ticks=[...screens.shopping.querySelectorAll('.cart-row .pickup input')],at=ticks.indexOf(tick);const next=ticks.slice(at+1).find(x=>!x.checked)||ticks.slice(0,at).reverse().find(x=>!x.checked);(next||remainingBox).focus()}};append(label,tick,el('span',null,'visually-hidden'));const info=append(el('div',null,'cart-item-info'),el('strong',name(l.ingredient)),el('small',phrase('محتاج ','Need ')+quantity(l.need,l.unit)+' · '+phrase('هتشتري ','Buy ')+int(l.packs)+' × '+quantity(l.packAmount,l.unit)+(l.unused?phrase(' · هيتبقى ',' · Left over ')+quantity(l.unused,l.unit):'')));info.append(extractedPriceBlock(l,r.asOf));append(rowNode,label,info,el('bdi',money(l.costPiasters)));rowNode.classList.toggle('picked',tick.checked);basket.append(rowNode)});append(basket,row(phrase('قيمة المشتريات','Basket subtotal'),money(c.subtotalPiasters)),row(phrase('توصيل','Delivery'),money(c.deliveryPiasters)));});
 const subt=best.carts.reduce((a,c)=>a+c.subtotalPiasters,0);
 append(basket,append(el('div',null,'receipt-total'),el('small',phrase('الإجمالي','Total')),el('strong',money(best.totalPiasters))));
 remainingBox.onchange=()=>{screens.shopping.classList.toggle('remaining-only',remainingBox.checked);updatePicked()};
 if(best.carts.length)screens.shopping.append(extractedBasketPanel(best.carts.flatMap(c=>c.lines),r.asOf,subt));
 screens.shopping.append(basket);
 }
 if(screens.pantry){const pantry=panel(phrase('الموجود اللي اتخصم','Pantry deducted'));pantry.classList.add('pantry-ledger');for(const x of best.pantryUsed)pantry.append(row(name(x.ingredient),quantity(x.amount,x.unit)));pantry.append(action(phrase('عدّل الموجود','Edit pantry'),()=>editAt(2)));screens.pantry.append(pantry)}
 const settings=panel(phrase('اختياراتك','Your choices'));settings.classList.add('settings-ledger');
 append(settings,row(phrase('الأشخاص','People'),int(r.people)),row(phrase('الميزانية','Budget'),money(r.budgetPiasters)),row(phrase('الوجبات','Meals'),int(r.requestedSlots.length)));
 if(selection.allergies.length)settings.append(row(phrase('حساسية من','Allergic to'),int(selection.allergies.length)));
 if(selection.dislikes.length)settings.append(row(phrase('مكونات مستبعدة','Excluded ingredients'),int(selection.dislikes.length)));
 settings.append(append(el('div',null,'result-actions'),action(phrase('عدّل الخطة','Edit plan'),()=>editAt(0))));screens.settings.append(settings);
 if(hard&&best)screens.plan.append(el('div',phrase('ما غيرناش عدد الوجبات أو أي شرط. لو حابب غيّر الميزانية أو الاختيارات وجرب تاني.','No meal slot or restriction was altered. Change the budget or options explicitly and recalculate.'),'hint warning'));
 for(const screen of Object.values(screens)){for(const heading of screen.querySelectorAll('h2'))heading.tabIndex=-1;result.append(screen)}
 switchView(resultView,false);applyCaloriesVisibility();
}
$('planner').onsubmit=e=>{e.preventDefault();const activeId=document.activeElement?.id;if(activeId==='catalog-search'){applyCatalogFilter();return}const active=document.activeElement;if(active&&!['pantry-ingredient','pantry-amount','pantry-expiry'].includes(activeId)&&(active.tagName==='SELECT'||active.type==='checkbox'))return;if(step<2){move(step+1);return}if(['pantry-ingredient','pantry-amount','pantry-expiry'].includes(activeId)){$('add-lot').click();return}
 if(!validate(0)){focusInvalidStep(0);return}if(!validate(1)){focusInvalidStep(1);return}if(pantryDraftPending()){markInvalid('pendingLot',[$('pantry-amount')]);return}if(!validate(2)){focusInvalidStep(2);return}
 try{last=solveMealBudget(read());lastSelection=prefs();changed=false;resultView='plan';pickedItems.clear();setError();render(last,lastSelection);$('result').focus()}catch(err){last=null;lastSelection=null;calcFailed=true;setError('invalidCalculation');renderPending();$('form-error').focus()}
};

// calories-ui:start
// Calories screens (Ahmed, 2026-12-27): search an item in Arabic or
// English, estimate a photographed plate, per-meal and per-day totals.
// Numbers come only from the nutrition book (USDA FoodData Central /
// Open Food Facts labels travel with them); the photo path follows the
// consent/no-retention contract in src/photo-calories.mjs and falls
// back to manual search on every failure. The in-app AI match is
// explicit-button only, deterministic-first, and its suggestion is
// labelled for review — with no endpoint it answers by rules or not
// at all, never with an invented item. The day log lives in memory
// for this session only; nothing here is stored or sent except a
// consented photo to Kaffini's own analyze endpoint.
const calBook=createNutritionBook(NUTRITION_ENTRIES);
const calPhotoIndex=photoNutritionIndex(calBook);
const calAi=aiLayer; // one endpoint base (KAFFINI_API_BASE) for AI + photo
let caloriesOpen=false,calLog=[],calLogSeq=0,calSelectedId=null,calSelectedGrams=100,calSelectedMeal=null,calLogStatusPair=null,photoStatusPair=null;
let photoFlow=initialPhotoFlow(),photoBlob=null,photoPreviewUrl=null,photoEstimates=[],photoRemoved=new Map(),photoId=null,photoAbort=null,photoCancelled=false,photoMeal=null;
const calEntry=id=>calBook.entries.find(e=>e.ingredientId===id)||null;
const calEntryName=e=>phrase(e.ar,e.en);
const calSource=e=>nutritionSourceLabel(e,lang);
function calSourceLine(entry){const line=el('small');line.append(el('span',phrase('المصدر: ','Source: ')),el('bdi',calSource(entry)));return line}
const calMealDefault=()=>{const h=new Date().getHours();return h<11?'breakfast':h<17?'lunch':'dinner'};
const calGramsText=g=>int(Math.round(g))+' '+phrase('جم','g');
function calMealSelect(id,value){const select=el('select');select.id=id;select.setAttribute('aria-label',phrase('الوجبة','Meal'));for(const m of mealKeys){const option=el('option',meal(m));option.value=m;select.append(option)}select.value=value||calMealDefault();return select}
function calKcalForEntry(entry,grams){const r=ingredientCalories(calBook,{ingredientId:entry.ingredientId,grams});return r.known?{low:r.kcal.min,likely:(r.kcal.min+r.kcal.max)/2,high:r.kcal.max}:null}
function calPer100Text(entry){const r=searchNutrition(calBook,entry.ar,{limit:50}).find(x=>x.entry.ingredientId===entry.ingredientId);return r&&r.known?formatKcalRange(r.kcalRangePer100g,lang)+' '+phrase('لكل 100 جم','per 100 g'):phrase('السعرات غير معروفة لسه','calories not known yet')}
function applyCaloriesVisibility(){const main=document.querySelector('main');$('calories').hidden=!caloriesOpen;if(caloriesOpen){document.querySelector('aside').hidden=true;$('result').hidden=true;main.dataset.state='calories'}else{$('result').hidden=false;document.querySelector('aside').hidden=!editing;main.dataset.state=editing?'pending':'result'}$('calories-toggle').textContent=caloriesOpen?phrase('الخطة','Plan'):t('calories');$('calories-toggle').setAttribute('aria-pressed',String(caloriesOpen))}
function showCalories(open){caloriesOpen=open;applyCaloriesVisibility();if(open){renderCalories();$('calories-title').focus()}else document.querySelector('main h2')?.focus()}
$('calories-toggle').onclick=()=>showCalories(!caloriesOpen);
function renderCalories(){applyCaloriesVisibility();$('cal-search').placeholder=phrase('مثال: رز مطبوخ','Example: cooked rice');renderCalDay();renderCalLog();renderCalSelected();renderPhotoStage();if(photoStatusPair)$('cal-photo-status').textContent=phrase(...photoStatusPair);if($('cal-search').value.trim())runCalSearch()}
function renderCalDay(){const box=$('cal-day');box.replaceChildren();const totals=dayLogTotals(calLog);const hero=el('div',null,'budget-ledger cal-hero');hero.append(el('small',phrase('إجمالي اليوم','Today total')));hero.append(el('strong',calLog.length?formatKcalRange(totals.day.kcal,lang):phrase('لسه ما ضفتش أكل','Nothing added yet'),'cost'));if(totals.day.partial)hero.append(el('small',phrase('في أصناف سعراتها غير معروفة، فالإجمالي جزئي.','Some items have unknown calories, so the total is partial.')));box.append(hero);for(const m of mealKeys){const bucket=totals.meals[m];box.append(row(meal(m),bucket.counted||bucket.unknown?formatKcalRange(bucket.kcal,lang):'—'))}}
function calResultButton(entry,note){const button=el('button',null,'cal-result');button.type='button';button.append(el('strong',calEntryName(entry)),el('small',calPer100Text(entry)),calSourceLine(entry));if(note)button.append(el('small',note,'cal-note'));button.onclick=()=>selectCalEntry(entry.ingredientId);return button}
function runCalSearch(){const q=$('cal-search').value.trim(),box=$('cal-results'),status=$('cal-search-status');box.replaceChildren();if(!q){status.textContent='';return}const hits=searchNutrition(calBook,q,{limit:8});if(hits.length){status.textContent=phrase('النتائج: ','Results: ')+int(hits.length);for(const hit of hits)box.append(calResultButton(hit.entry));return}status.textContent=phrase('مفيش صنف مطابق عندنا.','No matching item in our list.');const aiButton=action(phrase('جرّب مطابقة ذكية','Try a smart match'),async()=>{aiButton.disabled=true;status.textContent=phrase('بندوّر على أقرب صنف…','Looking for the closest item…');let result=null;try{result=await calAi.matchProduct({productName:q.slice(0,200),canonicalIngredients:aiNutritionCandidates(calBook)})}catch{result=null}if(result?.ingredientId&&calEntry(result.ingredientId)){status.textContent=phrase('لقينا صنف قريب — راجعه قبل ما تضيفه.','Found a close item — check it before adding.');box.replaceChildren(calResultButton(calEntry(result.ingredientId),result.source==='ai'?phrase('اقتراح ذكاء اصطناعي','AI suggestion'):phrase('أقرب صنف عندنا','Closest item we have')))}else{status.textContent=phrase('لسه مفيش مطابقة. جرّب كلمة أقصر، أو صوّر الطبق.','Still no match. Try a shorter word, or photograph the plate.');aiButton.disabled=false}},'cal-ai');box.append(aiButton)}
$('cal-search').addEventListener('input',runCalSearch);
function selectCalEntry(id){const entry=calEntry(id);if(!entry)return;calSelectedId=id;calSelectedGrams=entry.typicalUnitGrams??100;calSelectedMeal=calMealDefault();renderCalSelected();$('cal-grams')?.focus();$('cal-grams')?.select()}
function renderCalSelected(){const box=$('cal-selected');box.replaceChildren();const entry=calSelectedId?calEntry(calSelectedId):null;if(!entry)return;const panelNode=el('div',null,'cal-selected-panel');panelNode.append(el('strong',calEntryName(entry)),el('small',calPer100Text(entry)),calSourceLine(entry));const basis=entry.isEstimate?(lang==='ar'?entry.estimateBasisAr:entry.estimateBasisEn):entry.status==='pending_fetch'?(lang==='ar'?entry.fetchQuery?.noteAr:entry.fetchQuery?.noteEn):null;if(basis)panelNode.append(el('small',basis));if(entry.typicalUnitGrams)panelNode.append(el('small',phrase('الكمية الافتراضية: ','Default amount: ')+(lang==='ar'?entry.typicalUnitAr:entry.typicalUnitEn)+' ('+calGramsText(entry.typicalUnitGrams)+')'));const fields=el('div',null,'fields');const gramsLabel=el('label');gramsLabel.htmlFor='cal-grams';gramsLabel.append(el('span',phrase('الكمية (جم)','Amount (g)')));const grams=el('input');grams.id='cal-grams';grams.type='text';grams.inputMode='decimal';grams.autocomplete='off';grams.value=String(calSelectedGrams);gramsLabel.append(grams);const mealLabel=el('label');mealLabel.htmlFor='cal-meal';mealLabel.append(el('span',phrase('الوجبة','Meal')));const mealSelect=calMealSelect('cal-meal',calSelectedMeal);mealLabel.append(mealSelect);append(fields,gramsLabel,mealLabel);panelNode.append(fields);const preview=el('p',null,'cal-preview');preview.setAttribute('role','status');const updatePreview=()=>{const parsed=parsePlannerNumber(grams.value);if(parsed==null||parsed<1||parsed>5000){preview.textContent=phrase('ادخل كمية بالجرام من 1 إلى 5000.','Enter an amount in grams from 1 to 5000.');return false}calSelectedGrams=parsed;preview.textContent=formatKcalRange(calKcalForEntry(entry,parsed),lang);return true};grams.addEventListener('input',updatePreview);mealSelect.onchange=()=>{calSelectedMeal=mealSelect.value};updatePreview();const add=action(phrase('ضيف للوجبة','Add to meal'),()=>{if(!updatePreview()){grams.focus();return}calLog.push({id:++calLogSeq,meal:mealSelect.value,labelAr:entry.ar,labelEn:entry.en,entryId:entry.ingredientId,grams:calSelectedGrams,kcal:calKcalForEntry(entry,calSelectedGrams),sourceAr:nutritionSourceLabel(entry,'ar'),sourceEn:nutritionSourceLabel(entry,'en'),origin:'search'});calLogStatusPair=['اتضاف لوجبة '+({breakfast:'فطار',lunch:'غدا',dinner:'عشا'})[mealSelect.value]+'.','Added to '+mealSelect.value+'.'];renderCalDay();renderCalLog()},'primary cal-add');panelNode.append(preview,add);box.append(panelNode)}
function renderCalLog(){const box=$('cal-log');box.replaceChildren();const status=el('p',calLogStatusPair?phrase(...calLogStatusPair):'','muted');status.id='cal-log-status';status.setAttribute('role','status');box.append(status);if(!calLog.length){box.append(el('p',phrase('لسه ما ضفتش حاجة. دوّر على صنف أو صوّر طبقك.','Nothing added yet. Search an item or photograph your plate.'),'muted'));return}const totals=dayLogTotals(calLog);for(const m of mealKeys){const items=calLog.filter(x=>x.meal===m);if(!items.length)continue;const head=el('div',null,'cal-log-head');head.append(el('strong',meal(m)),el('bdi',formatKcalRange(totals.meals[m].kcal,lang)));box.append(head);for(const item of items){const rowNode=el('div',null,'cal-log-row');const copy=el('div');const logMeta=el('small');logMeta.append(el('span',calGramsText(item.grams)+(item.origin==='photo'?phrase(' · من صورة',' · from photo'):'')+' · '),el('bdi',phrase(item.sourceAr,item.sourceEn)));copy.append(el('strong',phrase(item.labelAr,item.labelEn)),logMeta);const kcalNode=el('bdi',formatKcalRange(item.kcal,lang));const grams=el('input');grams.id='cal-log-grams-'+item.id;grams.type='text';grams.inputMode='decimal';grams.autocomplete='off';grams.value=String(Math.round(item.grams));grams.setAttribute('aria-label',phrase('كمية ','Amount for ')+phrase(item.labelAr,item.labelEn)+' ('+phrase('جم','g')+')');grams.onchange=()=>{const parsed=parsePlannerNumber(grams.value);if(parsed==null||parsed<1||parsed>5000){grams.value=String(Math.round(item.grams));return}const entry=item.entryId?calEntry(item.entryId):null;if(entry)item.kcal=calKcalForEntry(entry,parsed);else if(item.kcal&&item.grams>0){const scale=parsed/item.grams;item.kcal={low:item.kcal.low*scale,likely:item.kcal.likely*scale,high:item.kcal.high*scale}}item.grams=parsed;renderCalDay();renderCalLog();$('cal-log-grams-'+item.id)?.focus()};const remove=action(phrase('حذف','Remove'),()=>{calLog=calLog.filter(x=>x.id!==item.id);calLogStatusPair=['اتحذف الصنف.','Item removed.'];renderCalDay();renderCalLog()});remove.setAttribute('aria-label',phrase('حذف ','Remove ')+phrase(item.labelAr,item.labelEn));append(rowNode,copy,kcalNode,grams,el('span',phrase('جم','g'),'muted'),remove);box.append(rowNode)}}const clear=action(phrase('امسح يومك','Clear today'),()=>{calLog=[];calLogStatusPair=['اتمسح سجل اليوم.','Today log cleared.'];renderCalDay();renderCalLog()});box.append(clear)}
function clearPhotoLocal(){if(photoPreviewUrl)URL.revokeObjectURL(photoPreviewUrl);photoPreviewUrl=null;photoBlob=null}
function photoStatus(ar,en){photoStatusPair=ar?[ar,en||ar]:null;$('cal-photo-status').textContent=photoStatusPair?phrase(...photoStatusPair):''}
async function stripPhoto(file){if(!PHOTO_LIMITS.mimeTypes.includes(file.type))throw new Error('unsupported');let bitmap=null;try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})}catch{bitmap=await createImageBitmap(file)}const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));const width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;canvas.getContext('2d').drawImage(bitmap,0,0,width,height);bitmap.close?.();const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));if(!blob||blob.size>PHOTO_LIMITS.maxBytes)throw new Error('too_large');return{blob,width,height}}
$('cal-photo').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;photoStatus('بنجهز الصورة على جهازك…','Preparing the photo on your device…');try{const stripped=await stripPhoto(file);clearPhotoLocal();photoBlob=stripped.blob;photoPreviewUrl=URL.createObjectURL(stripped.blob);photoEstimates=[];photoRemoved=new Map();photoId=null;photoMeal=calMealDefault();photoFlow=transitionPhotoFlow(initialPhotoFlow(),{type:'select_photo',photo:{mimeType:'image/jpeg',byteLength:stripped.blob.size,width:stripped.width,height:stripped.height,exifStripped:true}});photoStatus('');renderPhotoStage();$('cal-photo-grant')?.focus()}catch{photoStatus('الصورة دي مش مقروءة هنا. جرّب صورة تانية، أو دوّر على الصنف.','That photo could not be read here. Try another, or search yourself.')}});
function photoPreviewImg(){if(!photoPreviewUrl)return null;const img=el('img',null,'cal-preview-img');img.src=photoPreviewUrl;img.alt=phrase('صورة الطبق اللي اخترتها','The plate photo you chose');return img}
function deletionLine(stage){const copy=PHOTO_PRIVACY_COPY[lang];if(photoFlow.deletion.status==='confirmed')stage.append(el('p',copy.deletionConfirmed,'muted'));else if(photoFlow.deletion.status==='pending'){stage.append(el('p',copy.deletionPending,'hint warning'));if(photoId){const retry=action(phrase('حاول تمسحها دلوقتي','Try deleting it now'),deleteServerPhoto);stage.append(retry)}}}
async function deleteServerPhoto(){if(!photoId)return;try{const plan=buildDeletionRequestPlan({photoId});const res=await fetch(KAFFINI_API_BASE+plan.endpoint,{method:plan.method,credentials:plan.credentials});if(!res.ok)throw new Error('delete_failed');photoFlow=transitionPhotoFlow(photoFlow,{type:'deletion_confirmed'});photoId=null;photoStatus(PHOTO_PRIVACY_COPY.ar.deletionConfirmed,PHOTO_PRIVACY_COPY.en.deletionConfirmed)}catch{photoStatus('لسه مش قادرين نأكد المسح. هنفضل مانعين حفظ النتيجة لحد ما يتأكد.','Deletion is still unconfirmed. Saving stays blocked until it is confirmed.')}renderPhotoStage()}
function renderPhotoStage(){const stage=$('cal-photo-stage');if(!stage)return;stage.replaceChildren();const copy=PHOTO_PRIVACY_COPY[lang];if(photoFlow.status==='consent_required'){const img=photoPreviewImg();if(img)stage.append(img);stage.append(el('p',copy.consentBody),el('p',copy.estimateNote,'muted'),el('p',copy.manualFallback+' '+copy.notMedical,'muted'));const actions=el('div',null,'cal-actions');const grant=action(copy.consentGrant,()=>{photoFlow=transitionPhotoFlow(photoFlow,{type:'grant_consent',consentVersion:PHOTO_CONSENT_VERSION});analyzePhoto()},'primary');grant.id='cal-photo-grant';const decline=action(copy.consentDecline,()=>{photoFlow=transitionPhotoFlow(photoFlow,{type:'decline_consent'});clearPhotoLocal();photoStatus('الصورة اتمسحت من هنا، ومفيش حاجة اتبعتت. دوّر على الأكل من البحث.','The photo was deleted here and nothing was sent. Search for the food yourself.');renderPhotoStage();$('cal-search').focus()});const del=action(phrase('امسح الصورة','Delete photo'),()=>{photoFlow=initialPhotoFlow();clearPhotoLocal();photoStatus('الصورة اتمسحت.','Photo deleted.');renderPhotoStage()});append(actions,grant,decline,del);stage.append(actions);return}if(photoFlow.status==='analyzing'||photoFlow.status==='ready_to_upload'){const img=photoPreviewImg();if(img)stage.append(img);stage.append(el('p',phrase('بنحلل الصورة…','Analysing the photo…'),'muted'));const cancel=action(phrase('إلغاء','Cancel'),()=>{photoCancelled=true;photoAbort?.abort();try{photoFlow=transitionPhotoFlow(photoFlow,{type:'cancel'})}catch{}clearPhotoLocal();photoStatus('اتلغى التحليل.','Analysis cancelled.');renderPhotoStage()});stage.append(cancel);return}if(photoFlow.status==='review'){renderPhotoReview(stage);return}deletionLine(stage)}
async function analyzePhoto(){const plan=buildAnalyzeRequestPlan({flow:photoFlow,locale:lang});photoFlow=transitionPhotoFlow(photoFlow,{type:'start_upload'});photoCancelled=false;renderPhotoStage();const form=new FormData();form.append(plan.fileField,photoBlob,'plate.jpg');for(const [key,value] of Object.entries(plan.fields))form.append(key,value);photoAbort=new AbortController();try{const res=await fetch(KAFFINI_API_BASE+plan.endpoint,{method:plan.method,body:form,credentials:plan.credentials,signal:photoAbort.signal});const data=await res.json().catch(()=>null);if(!res.ok||!data||!Array.isArray(data.items)){const err=new Error('vision_unavailable');err.photoDeleted=data?.photoDeleted===true;err.photoId=typeof data?.photoId==='string'?data.photoId:null;throw err}const parsed=parseVisionResponse(data);photoId=typeof data.photoId==='string'?data.photoId:null;if(!parsed.items.length){photoFlow=transitionPhotoFlow(photoFlow,{type:'analysis_failed',reason:'vision_no_food_found',photoDeleted:parsed.photoDeleted});clearPhotoLocal();photoStatus('مش شايفين أكل واضح في الصورة. دوّر من البحث أو جرّب صورة أقرب للطبق.','No clear food was found in the photo. Search yourself or try a closer photo.');renderPhotoStage();$('cal-search').focus();return}photoEstimates=[...estimatePhotoCalories(parsed,calPhotoIndex).estimates];photoRemoved=new Map();photoFlow=transitionPhotoFlow(photoFlow,{type:'analysis_succeeded',result:{itemCount:photoEstimates.length},photoDeleted:parsed.photoDeleted});photoBlob=null;photoStatus('');renderPhotoStage();$('cal-review-title')?.focus()}catch(err){if(photoCancelled)return;photoId=err?.photoId??photoId;try{photoFlow=transitionPhotoFlow(photoFlow,{type:'analysis_failed',reason:'vision_unavailable',photoDeleted:err?.photoDeleted===true})}catch{}clearPhotoLocal();photoStatus('تحليل الصورة مش متاح دلوقتي. الصورة مش محفوظة في الشاشة دي — دوّر على الأكل من البحث.','Photo analysis is not available right now. The photo is not kept on this screen — search for the food yourself.');renderPhotoStage();$('cal-search').focus()}}
function photoConfidenceText(estimate){return estimate.confidence==='high'?phrase('واثقين نسبيًا','Fairly confident'):estimate.confidence==='medium'?phrase('راجع الصنف ده','Check this item'):phrase('مش متأكدين — راجعه','Not sure — check it')}
function renderPhotoReview(stage){const copy=PHOTO_PRIVACY_COPY[lang];const img=photoPreviewImg();if(img)stage.append(img);const title=el('h4',phrase('اللي شفناه في الطبق','What we saw on the plate'));title.id='cal-review-title';title.tabIndex=-1;stage.append(title,el('p',copy.estimateNote,'muted'));photoEstimates.forEach((estimate,index)=>{const item=el('div',null,'cal-item');const label=phrase(estimate.labelAr||estimate.labelEn||'',estimate.labelEn||estimate.labelAr||'');item.append(el('strong',label));if(estimate.status==='removed'){item.append(el('small',phrase('اتشال من الحساب','Removed from the estimate')));const undo=action(phrase('رجّعه','Undo'),()=>{const previous=photoRemoved.get(index);if(previous)photoEstimates[index]=previous;photoRemoved.delete(index);renderPhotoStage()});item.append(undo);stage.append(item);return}const portion=estimate.portionGrams;item.append(el('small',phrase('الكمية تقريبًا ','Portion about ')+calGramsText(portion.likely)+' (\u2066'+int(portion.low)+'–'+int(portion.high)+'\u2069 '+phrase('جم','g')+')'));item.append(el('bdi',formatKcalRange(estimate.kcal,lang),'cal-item-kcal'));item.append(el('small',photoConfidenceText(estimate)));const entry=estimate.nutritionEntryId?calEntry(estimate.nutritionEntryId):null;if(entry)item.append(calSourceLine(entry));if(estimate.status==='needs_manual_choice'){item.append(el('p',phrase('الصنف ده ممكن يكون أكتر من حاجة. اختار الصح:','This could be more than one item. Pick the right one:'),'hint warning'));const choices=el('div',null,'cal-actions');for(const candidate of estimate.candidates){const candidateEntry=calEntry(candidate.entryId);const choice=action(candidateEntry?calEntryName(candidateEntry):phrase(candidate.nameAr||'',candidate.nameEn||''),()=>{photoEstimates[index]=applyManualCorrection(estimate,{action:'select_entry',entryId:candidate.entryId},calPhotoIndex);renderPhotoStage()});choices.append(choice)}item.append(choices)}else if(estimate.status==='unmatched'){item.append(el('p',phrase('مش لقينا الصنف ده في قائمة السعرات، فمش داخل في الإجمالي. غيّر اسمه من «عدّل» أو شيله.','This item is not in the calorie list, so it is not in the total. Rename it under Correct, or remove it.'),'hint warning'))}else if(estimate.status==='nutrition_unavailable'){item.append(el('p',phrase('الصنف معروف، بس سعراته لسه من غير مصدر موثق، فمش داخل في الإجمالي.','The item is known, but its calories have no verified source yet, so it is not in the total.'),'hint warning'))}const details=el('details',null,'cal-correct');details.append(el('summary',phrase('عدّل','Correct')));const portionLabel=el('label');portionLabel.htmlFor='cal-portion-'+index;portionLabel.append(el('span',phrase('الكمية (جم)','Amount (g)')));const portionInput=el('input');portionInput.id='cal-portion-'+index;portionInput.type='text';portionInput.inputMode='decimal';portionInput.autocomplete='off';portionInput.value=String(portion.likely);portionLabel.append(portionInput);const weighedLabel=el('label',null,'check');weighedLabel.htmlFor='cal-weighed-'+index;const weighed=el('input');weighed.type='checkbox';weighed.id='cal-weighed-'+index;weighedLabel.append(weighed,el('span',phrase('وزنتها بميزان','I weighed it')));const applyPortion=action(phrase('طبّق الكمية','Apply amount'),()=>{const parsed=parsePlannerNumber(portionInput.value);if(parsed==null||parsed<1||parsed>3000){portionInput.focus();return}photoEstimates[index]=applyManualCorrection(estimate,{action:'set_portion',portionGrams:parsed,weighed:weighed.checked},calPhotoIndex);renderPhotoStage()});const renameLabel=el('label');renameLabel.htmlFor='cal-rename-'+index;renameLabel.append(el('span',phrase('اسم تاني للصنف','Another name for this item')));const renameInput=el('input');renameInput.id='cal-rename-'+index;renameInput.type='text';renameInput.dir='auto';renameInput.autocomplete='off';renameInput.value=label;renameLabel.append(renameInput);const applyRename=action(phrase('دوّر بالاسم ده','Search this name'),()=>{const value=renameInput.value.trim();if(!value){renameInput.focus();return}const arabic=/[\u0600-\u06ff]/.test(value);photoEstimates[index]=applyManualCorrection(estimate,{action:'rename',labelAr:arabic?value:null,labelEn:arabic?null:value},calPhotoIndex);renderPhotoStage()});const remove=action(phrase('شيل الصنف','Remove item'),()=>{photoRemoved.set(index,estimate);photoEstimates[index]=applyManualCorrection(estimate,{action:'remove'},calPhotoIndex);renderPhotoStage()});append(details,portionLabel,weighedLabel,applyPortion,renameLabel,applyRename,remove);if(estimate.alternatives?.length){const alternatives=el('div',null,'cal-actions');for(const alternative of estimate.alternatives){const altLabel=phrase(alternative.labelAr||alternative.labelEn||'',alternative.labelEn||alternative.labelAr||'');alternatives.append(action(altLabel,()=>{photoEstimates[index]=applyManualCorrection(estimate,{action:'rename',labelAr:alternative.labelAr,labelEn:alternative.labelEn},calPhotoIndex);renderPhotoStage()}))}details.append(el('small',phrase('ممكن يكون:','It might be:')),alternatives)}item.append(details);stage.append(item)});const total=totalPhotoEstimate(photoEstimates);const totalRow=el('div',null,'cal-total');totalRow.append(el('strong',phrase('إجمالي الطبق','Plate total')),el('bdi',formatKcalRange(total.kcal,lang)));stage.append(totalRow);if(total.partial)stage.append(el('p',phrase('الإجمالي جزئي: في أصناف مش محسوبة لسه.','The total is partial: some items are not counted yet.'),'hint warning'));deletionLine(stage);const mealLabel=el('label');mealLabel.htmlFor='cal-photo-meal';mealLabel.append(el('span',phrase('الوجبة','Meal')));const mealSelect=calMealSelect('cal-photo-meal',photoMeal);mealSelect.onchange=()=>{photoMeal=mealSelect.value};mealLabel.append(mealSelect);stage.append(mealLabel);const actions=el('div',null,'cal-actions');const addPlate=action(phrase('ضيف الطبق للوجبة','Add plate to meal'),()=>{for(const estimate of photoEstimates){if(estimate.status==='removed')continue;const entry=estimate.nutritionEntryId?calEntry(estimate.nutritionEntryId):null;calLog.push({id:++calLogSeq,meal:mealSelect.value,labelAr:estimate.labelAr||estimate.labelEn||'',labelEn:estimate.labelEn||estimate.labelAr||'',entryId:estimate.nutritionEntryId,grams:estimate.portionGrams.likely,kcal:estimate.kcal,sourceAr:entry?nutritionSourceLabel(entry,'ar'):'تقدير من صورة',sourceEn:entry?nutritionSourceLabel(entry,'en'):'Photo estimate',origin:'photo'})}photoFlow=transitionPhotoFlow(photoFlow,{type:'confirm'});clearPhotoLocal();photoEstimates=[];photoRemoved=new Map();calLogStatusPair=['اتضاف الطبق لوجبة '+({breakfast:'فطار',lunch:'غدا',dinner:'عشا'})[mealSelect.value]+'.','Plate added to '+mealSelect.value+'.'];photoStatus('');renderCalDay();renderCalLog();renderPhotoStage();$('cal-log-title').focus()},'primary');if(photoFlow.deletion.status==='pending')addPlate.disabled=true;const discard=action(phrase('امسح النتيجة والصورة','Delete result and photo'),()=>{try{photoFlow=transitionPhotoFlow(photoFlow,{type:'cancel'})}catch{photoFlow=initialPhotoFlow()}clearPhotoLocal();photoEstimates=[];photoRemoved=new Map();photoStatus('اتمسحت النتيجة والصورة من هنا.','Result and photo deleted here.');renderPhotoStage()});append(actions,addPlate,discard);stage.append(actions)}
// calories-ui:end

restorePlanner();$('pantry-expiry').value=inputDates[1];pantryDraftBase={ingredient:$('pantry-ingredient').value,expiry:inputDates[1]};labels();renderPending();

$('api-retry').onclick=()=>refreshLiveApi();
refreshLiveApi();

// app-shell:start — bottom navigation screens (home/plan/shopping/
// calories/recipes) over the existing planner, result tabs, calories
// section and recipe catalog. No engine or data behaviour changes:
// the catalog section is moved into the recipes screen (its input
// events still reach plannerInput via #recipes-host), shopping is the
// result's shopping tab, calories is the existing calories section.
let appScreen='home',settingsReturnScreen='home';
function homeStats(){
 const budget=$('budget')?.value?.trim(),people=$('people')?.value?.trim();
 $('home-budget-value').textContent=budget?phrase(budget+' جنيه',budget+' EGP'):phrase('حدّدها','Set it');
 $('home-people-value').textContent=people?phrase('لـ'+people+' أشخاص','for '+people+' people'):'';
 $('home-recipes-value').textContent=String(CATALOG.recipes.length);
 $('home-prices-note').textContent=apiState.status==='live'
  ?phrase('رصد أسعار البائعين من خدمة كفّيني: '+apiState.count+' سعر، كل سعر بمصدره وتاريخه.','Dated seller observations from the Kaffini service: '+apiState.count+' prices, each with its source and date.')
  :phrase('بنعرض النسخة المحفوظة من أسعار البائعين، كل سعر بمصدره وتاريخه.','Showing the saved copy of seller prices, each with its source and date.');
 $('app-nav').setAttribute('aria-label',phrase('أقسام كفّيني','Kaffini sections'));
}
function showScreen(name,focus=true){
 if(name==='settings'&&appScreen!=='settings')settingsReturnScreen=appScreen;
 appScreen=name;document.body.dataset.screen=name;
 $('screen-home').hidden=name!=='home';
 $('screen-recipes').hidden=name!=='recipes';
 $('screen-settings').hidden=name!=='settings';
 $('settings-toggle').setAttribute('aria-expanded',String(name==='settings'));
 if(name!=='shopping')$('screen-shopping-empty').hidden=true;
 document.querySelectorAll('[data-screen-btn]').forEach(b=>{
  const active=b.dataset.screenBtn===name;
  b.classList.toggle('active',active);
  b.setAttribute('aria-current',active?'page':'false');
 });
 if(name==='calories'){if(!caloriesOpen)showCalories(true)}
 else if(caloriesOpen){caloriesOpen=false;applyCaloriesVisibility()}
 if(name==='shopping'){
  const tab=$('result-tab-shopping');
  $('screen-shopping-empty').hidden=!!tab;
  if(tab)tab.click();
 }
 if(name==='plan'&&!editing)$('result-tab-plan')?.click();
 // Merely browsing recipes must not invalidate a calculated plan or change the recipe scope.
 if(name==='home')homeStats();
 scrollTo(0,0);
 if(focus){
  const heading={home:'home-title',recipes:'recipes-screen-title',settings:'settings-title',
   shopping:$('result-tab-shopping')?null:'shopping-empty-title'}[name];
  if(heading)$(heading)?.focus();
 }
}
{
 $('settings-toggle').addEventListener('click',()=>showScreen(appScreen==='settings'?settingsReturnScreen:'settings'));
 $('settings-back').addEventListener('click',()=>showScreen(settingsReturnScreen));
 const catalogSection=document.querySelector('.catalog-mode');
 if(catalogSection)$('recipes-host').append(catalogSection);
 document.querySelectorAll('[data-screen-btn]').forEach(b=>
  b.addEventListener('click',()=>showScreen(b.dataset.screenBtn)));
 document.querySelectorAll('[data-goto]').forEach(b=>
  b.addEventListener('click',()=>showScreen(b.dataset.goto)));
 $('budget')?.addEventListener('input',homeStats);
 $('people')?.addEventListener('input',homeStats);
 new MutationObserver(homeStats).observe($('api-status'),
  {childList:true,characterData:true,subtree:true});
 new MutationObserver(()=>{homeStats();
  if(appScreen==='shopping')$('screen-shopping-empty').hidden=!!$('result-tab-shopping')})
  .observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 showScreen('home',false);
}
// app-shell:end
