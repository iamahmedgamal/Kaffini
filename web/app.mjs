import {solveMealBudget,egpToPiasters,formatEgp} from '../src/engine.mjs';
import {demoInput,INGREDIENTS,RECIPES} from '../src/fixtures.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
import {catalogScope,applyCatalogScope,MAX_CANDIDATES} from '../src/catalog-adapter.mjs';
import {buildShoppingListText} from '../src/share-list.mjs';
import {buildMealPlanText} from '../src/share-plan.mjs';
import {costBreakdown} from '../src/cost-breakdown.mjs';
import {budgetScenarios} from '../src/budget-scenarios.mjs';
const $=id=>document.getElementById(id);
const dict={
 brand:['كفّيني','Kaffini'],
 lab:['تجربة داخلية · أسعار ومخزون خياليين','Internal lab · fictional prices and inventory'],
 title:['خطّة أكل على قد الميزانية','Meal plan within a budget'],
 subtitle:['احسب اللي هتدفعه فعلًا في الكاشير، مش سعر الكمية المستخدمة بس.','Calculate the full checkout cost, not a prorated ingredient estimate.'],
 household:['البيت والميزانية','Household & budget'],people:['عدد الأشخاص','People'],budget:['الميزانية بالجنيه','Budget (EGP)'],
 slots:['الوجبات المطلوبة','Requested meals'],allSlots:['مش هنقلل عدد الوجبات من غير اختيارك.','We never silently remove requested meals.'],equipment:['المتاح في المطبخ','Equipment'],exclusions:['حاجات مش مناسبة','Exclusions'],unknownAllergy:['مع أي حساسية، هنستبعد المكونات اللي معلوماتها ناقصة. دي تجربة خيالية، مش ضمان سلامة غذائية.','Any declared allergy excludes ingredients with unknown labels. This fictional lab is not a food-safety guarantee.'],
 dislike:['مكونات مش بتحبها (اختياري)','Disliked ingredients (optional)'],pantry:['الموجود عندك','Pantry'],pantryHelp:['أدخل الموجود اللي متأكد من كميته وصلاحيته؛ الحساب بيخصمه مرة واحدة.','Enter only pantry amounts and dates you have verified; each amount is subtracted once.'],
 rice:['أرز (جرام)','Rice (g)'],oil:['زيت (مل)','Oil (ml)'],expiry:['صالح لحد (تاريخ افتراضي)','Usable through (fixture date)'],checkout:['طريقة الشراء','Checkout'],split:['قارن شراء من متجرين، لو كل الحاجة متاحة','Compare two stores only if every item is covered'],missing:['اختبر عدم وجود أسعار ومخزون موثّق','Test missing verified prices and stock'],
 appearance:['المظهر','Appearance'],system:['النظام','System'],light:['فاتح','Light'],dark:['داكن','Dark'],
 step1:['الميزانية','Budget'],step2:['الوجبات','Meals'],step3:['الموجود','Pantry'],next:['التالي','Next'],back:['رجوع','Back'],
 householdHelp:['كل التكلفة لكل الأشخاص والوجبات المختارة، شاملة العبوات والتوصيل.','The total covers all selected people and meals, including packs and delivery.'],
 city:['المدينة (اختيار تجريبي)','City (fixture preference)'],cairo:['القاهرة — مثال خيالي','Cairo — fictional example'],giza:['الجيزة — بدون بيانات','Giza — no fixture data'],alex:['الإسكندرية — بدون بيانات','Alexandria — no fixture data'],otherCity:['مدينة أخرى — بدون بيانات','Other city — no fixture data'],
 store:['تفضيل المتجر (افتراضي)','Store preference (fictional)'],anyStore:['أي متجر افتراضي متاح','Any fictional store'],storeA:['متجر A افتراضي فقط','Fictional store A only'],storeB:['متجر B افتراضي فقط','Fictional store B only'],testOnly:['خيارات اختبار البيانات فقط','Data test controls only'],allergenTitle:['حساسيات معلنة','Declared allergies'],
 addLot:['إضافة كمية موجودة','Add a pantry lot'],ingredient:['المكوّن','Ingredient'],amount:['الكمية','Amount'],add:['إضافة للموجود','Add to pantry'],clearDraft:['مسح المدخلات','Clear draft'],review:['راجع اختياراتك','Review your choices'],reviewHelp:['لو محتاج تعدّل اختيار، ارجع للخطوة السابقة. مش هنغيّر حاجة تلقائيًا.','Go back to edit choices. Nothing changes automatically.'],localMemory:['الاختيارات في الذاكرة أثناء الجلسة فقط؛ لا حساب ولا إرسال بيانات.','Choices stay in session memory only; no account or data transmission.'],
 catalogTitle:['كتالوج الوصفات','Recipe catalog'],catalogMode:['نطاق الوصفات في الخطة','Recipe scope for planning'],initialMode:['مثال الأسعار الخيالي الأصلي','Original fictional priced example'],expandedMode:['كتالوج موسّع أصلي — بدون أسعار','Expanded original catalog — unpriced'],catalogHelp:['اختار بنفسك من 31 وصفة وجبة رئيسية، بحد أقصى 12 وصفة للخطة. الوصفة الخفيفة مش بديل عن وجبة كاملة.','Explicitly select from 31 main-meal draft recipes, at most 12 in the plan. The one light recipe cannot replace a full meal.'],catalogSafety:['الوصفات مسودات أصلية، مش مجرّبة في المطبخ. الملصقات الحقيقية والتلوث التبادلي غير متحقق منهم، مفيش ضمان حساسية أو تغذية. لا أسعار حقيقية أو محسوبة للكتالوج ده.','Original untested recipe drafts. Real package labels and cross-contact are unverified; no allergy or nutrition guarantee. This catalog has no retailer prices or estimates.'],
 catalogSearch:['ابحث في الوصفات','Search recipes'],catalogSearchHelp:['ابحث باسم الوصفة أو مكوّن فيها، بالعربي أو الإنجليزي. البحث بيخفي من العرض بس، ومش بيلغي أي وصفة اخترتها.','Search by recipe name or ingredient, in Arabic or English. Filtering only hides rows; it never deselects a recipe you picked.'],catalogMealFilter:['اعرض وجبات','Show meals'],allMeals:['كل الوجبات','All meals'],breakfast:['فطار','Breakfast'],lunch:['غدا','Lunch'],dinner:['عشا','Dinner'],clearSearch:['امسح البحث والفلتر','Clear search and filter'],
 calculate:['احسب الخطة','Calculate plan'],footer:['مفيش اتصال بمتاجر أو شراء أو أسعار حقيقية. الوصفات أمثلة أصلية افتراضية، ومش خطة غذائية متوازنة أو نصيحة صحية.','No store connection, purchases or real prices. Original fictional meal fixtures; not a balanced nutrition plan or health advice.']
};
let lang='ar';try{const storedLang=localStorage.getItem('kaffini-lang');if(['ar','en'].includes(storedLang))lang=storedLang}catch{}
let last=null,step=0,furthest=0,errorKey='',lastSelection=null,changed=false,resultView='plan',editing=true;
let pickedItems=new Set();
let pantryLots=[{ingredient:'rice',amount:300,unit:'g',expiresOn:'2026-12-27'},{ingredient:'oil',amount:100,unit:'ml',expiresOn:'2026-12-27'}];const phrase=(a,b)=>lang==='ar'?a:b,t=k=>phrase(...dict[k]);const initialNames=Object.fromEntries([...INGREDIENTS,...RECIPES].map(x=>[x.id,x]));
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
const reusedServings=n=>counted(n,{zero:'حصة من طبخة سابقة (افتراضي)',one:'حصة من طبخة سابقة (افتراضي)',two:'حصتين من طبخة سابقة (افتراضي)',few:'حصص من طبخة سابقة (افتراضي)',many:'حصة من طبخة سابقة (افتراضي)',other:'حصة من طبخة سابقة (افتراضي)'},{one:'modeled reused serving',other:'modeled reused servings'});
const mealCount=n=>counted(n,{zero:'وجبة',one:'وجبة',two:'وجبتين',few:'وجبات',many:'وجبة',other:'وجبة'},{one:'meal',other:'meals'});
const recipeCounted=n=>counted(n,{zero:'وصفة',one:'وصفة',two:'وصفتين',few:'وصفات',many:'وصفة',other:'وصفة'},{one:'recipe',other:'recipes'});
const quantity=(n,u)=>u==='unit'?counted(n,{zero:'وحدة',one:'وحدة',two:'وحدتين',few:'وحدات',many:'وحدة',other:'وحدة'},{one:'unit',other:'units'}):int(n)+' '+unit(u);
const meal=m=>({breakfast:phrase('فطار','Breakfast'),lunch:phrase('غدا','Lunch'),dinner:phrase('عشا','Dinner')}[m]||phrase('وجبة','Meal'));
const money=n=>{if(n==null)return '—';formatEgp(n);return new Intl.NumberFormat(locale(),{minimumFractionDigits:2,maximumFractionDigits:2}).format(n/100)+' '+phrase('ج.م','EGP')};const snap='2026-12-26';
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
function append(parent,...children){for(const child of children)parent.append(child);return parent}
function check(id,ar,en,checked){const label=el('label',null,'check'),input=el('input');input.type='checkbox';input.id=id;input.checked=checked;const s=el('span');s.dataset.ar=ar;s.dataset.en=en;append(label,input,s);return label}
const inputDates=['2026-12-26','2026-12-27'];
const mealKeys=['breakfast','lunch','dinner'];
const equipmentKeys=['stove','oven','fridge','food_thermometer'];
const allergyKeys=['milk','egg','wheat','gluten','sesame','fish'];
const cityLabels={cairo:'cairo',giza:'giza',alex:'alex',other:'otherCity'};
const storeLabels={any:'anyStore',fixture_a:'storeA',fixture_b:'storeB'};
const messages={
 invalidBasic:['ادخل عدد أشخاص من 1 لـ12 وميزانية صحيحة.','Enter 1–12 people and a valid budget.'],
 noMeal:['اختار وجبة واحدة على الأقل.','Select at least one meal.'],
 invalidLot:['ادخل كمية صحيحة وتاريخ صالح للمكوّن.','Enter a valid whole quantity and date for the ingredient.'],
 pendingLot:['في كمية موجودة لسه ما اتضافتش. ضيفها أو امسح المدخلات قبل الحساب.','A pantry lot is still a draft. Add it or clear it before calculating.'],
 tooManyLots:['الحد الأقصى 60 كمية موجودة.','Maximum 60 pantry lots.'],
 invalidCalculation:['راجع البيانات والاختيارات. الخطة لم تتحسب.','Check inputs and choices. The plan was not calculated.'],
 catalogEmpty:['اختار وصفة واحدة على الأقل من الكتالوج الموسّع.','Select at least one recipe from the expanded catalog.'],
 catalogLimit:['الحد الأقصى 12 وصفة مختارة. احذف وصفة بنفسك قبل إضافة وصفة تانية.','Maximum 12 selected recipes. Remove a recipe yourself before adding another.'],
 catalogInvalid:['في وصفات مختارة مبقتش مناسبة لشروطك. راجع السبب واحذفها بنفسك.','Some selected recipes no longer meet your restrictions. Review the reason and remove them yourself.'],
 catalogCoverage:['في وجبات مطلوبة من غير وصفة مختارة مناسبة. ضيف وصفة أو عدل الوجبات بنفسك.','Some requested slots lack an eligible selected recipe. Add a recipe or explicitly edit meal slots.'],
 
};
function selectedSlots(){const slots=[];for(const [i,date] of inputDates.entries())for(const m of mealKeys)if($('slot_'+i+'_'+m).checked)slots.push({date,meal:m});return slots}
function selectedDislikes(){return allIngredients.filter(x=>$('dislike_'+x.id).checked).map(x=>x.id)}
function chosenRecipes(){return [...$('catalog-rows').querySelectorAll('input:checked')].map(x=>x.value)}
function restrictionPrefs(){return {equipment:equipmentKeys.filter(x=>$(x).checked),allergies:allergyKeys.filter(x=>$('allergy_'+x).checked),dislikes:selectedDislikes()}}
function currentScope(){return catalogScope(CATALOG,chosenRecipes(),restrictionPrefs(),selectedSlots())}
function equipmentName(id){return ({stove:phrase('بوتاجاز','Stovetop'),oven:phrase('فرن','Oven'),fridge:phrase('تلاجة','Fridge'),food_thermometer:phrase('ترمومتر طعام','Food thermometer')})[id]||phrase('معدّة غير معروفة','Unknown equipment')}
function catalogReason(c){return c.reasons.map(reason=>({
 light_not_full_meal:phrase('طبق خفيف مش وجبة كاملة','Light dish, not a full meal'),
 missing_equipment:phrase('محتاج: ','Requires: ')+list(c.missingEquipment.map(equipmentName)),
 disliked_ingredient:phrase('مكوّن مستبعد: ','Excluded ingredient: ')+list(c.disliked.map(name)),
 declared_allergen:phrase('حساسية معلنة في: ','Declared allergen in: ')+list(c.known.map(name)),
 unknown_allergen:phrase('معلومات حساسية غير مكتملة: ','Unknown allergen label: ')+list(c.unknown.map(name)),
 invalid_ingredient:phrase('بيانات مكونات غير صالحة','Invalid ingredient data')
 }[reason]||phrase('سبب غير معروف','Unknown reason'))).join(' · ')}
const normalizeSearchText=value=>String(value??'').normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640\u0300-\u036F]/g,'').replace(/[إأآٱ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/ؤ/g,'و').replace(/ئ/g,'ي').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const recipeSearchText=r=>normalizeSearchText([r.ar,r.en,...(r.items??[]).flatMap(x=>{const i=names[x.ingredient];return i?[i.ar,i.en]:[]})].join(' '));
function catalogFilterActive(){return Boolean($('catalog-search').value.trim())||$('catalog-meal-filter').value!=='all'}
function clearCatalogFilter(focus=false){$('catalog-search').value='';$('catalog-meal-filter').value='all';applyCatalogFilter();if(focus)$('catalog-search').focus()}
function applyCatalogFilter(){
 const terms=normalizeSearchText($('catalog-search').value).split(' ').filter(Boolean),mealFilter=$('catalog-meal-filter').value;let shown=0;
 for(const r of CATALOG.recipes){const row=$('recipe_'+r.id)?.closest('.recipe-choice');if(!row)continue;const haystack=recipeSearchText(r);const visible=(mealFilter==='all'||r.meals.includes(mealFilter))&&terms.every(term=>haystack.includes(term));row.hidden=!visible;if(visible)shown++}
 const total=CATALOG.recipes.length,active=catalogFilterActive();
 $('catalog-search-status').textContent=!shown?phrase('مفيش وصفات مطابقة للبحث ده. امسح البحث أو غيّر الفلتر علشان تشوف الكل.','No recipes match this search. Clear the search or change the filter to see all recipes.'):active?phrase('ظاهر ','Showing ')+int(shown)+phrase(' من ',' of ')+recipeCounted(total)+phrase(' — الوصفات المختارة المخفية لسه مختارة.',' — selected recipes that are hidden stay selected.'):phrase('ظاهر الكل: ','Showing all: ')+recipeCounted(total);
 $('catalog-search-clear').hidden=!active;
 return shown;
}
function updateCatalog(){
 $('catalog-panel').hidden=!expanded();if(!expanded())return;
 const r=currentScope();
 $('catalog-count').textContent=phrase('المختار: ','Selected: ')+int(r.count)+' / '+int(r.limit)+' · '+phrase('31 وجبة رئيسية وطبق خفيف واحد مستبعد','31 mains and one excluded light dish')+' · '+phrase('متاح حسب الشروط: ','Eligible by constraints: ')+int(r.eligibleCount);
 for(const c of r.candidates){const cb=$('recipe_'+c.recipe.id),meta=$('recipe_meta_'+c.recipe.id),reason=$('recipe_reason_'+c.recipe.id);cb.disabled=c.recipe.recipeRole!=='main'||(!c.eligible&&!cb.checked);meta.textContent=c.recipe.meals.map(meal).join(' · ')+' · '+plannedServings(c.recipe.servings)+' · '+phrase('سعر غير متاح','Unpriced');reason.hidden=c.eligible;reason.textContent=catalogReason(c);reason.className='recipe-reason'+(c.eligible?'':' recipe-ineligible')}
 const uncovered=$('catalog-uncovered');uncovered.hidden=!r.uncovered.length;uncovered.textContent=r.uncovered.length?phrase('وجبات مطلوبة من غير مرشح مناسب: ','Requested slots without an eligible candidate: ')+list(r.uncovered.map(x=>formatDay(x.date)+' '+meal(x.meal))):'';
 applyCatalogFilter();
}
let invalidIds=[];
function clearInvalidMarks(){for(const n of document.querySelectorAll('[aria-invalid="true"]')){n.removeAttribute('aria-invalid');const ids=(n.getAttribute('aria-describedby')||'').split(/\s+/).filter(x=>x&&x!=='form-error');if(ids.length)n.setAttribute('aria-describedby',ids.join(' '));else n.removeAttribute('aria-describedby')}}
function applyInvalidMarks(list){for(const n of list){n.setAttribute('aria-invalid','true');const ids=new Set((n.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));ids.add('form-error');n.setAttribute('aria-describedby',[...ids].join(' '))}}
function setError(key=''){const same=key===errorKey;errorKey=key;clearInvalidMarks();if(!same)invalidIds=[];const e=$('form-error');e.hidden=!key;e.textContent=key?phrase(...messages[key]):'';if(key&&invalidIds.length)applyInvalidMarks(invalidIds.map(id=>$(id)).filter(Boolean))}
function markInvalid(key,fields){setError(key);clearInvalidMarks();const list=fields.filter(Boolean);invalidIds=list.map(n=>n.id).filter(Boolean);applyInvalidMarks(list);list[0]?.focus();return false}
function focusInvalidStep(i){if(step!==i){step=i;furthest=Math.max(furthest,step);status()}invalidIds.map(id=>$(id)).find(Boolean)?.focus()}
function optionLabels(){$('dataset').setAttribute('aria-label',t('catalogMode'));$('pantry-ingredient').setAttribute('aria-label',t('ingredient'));$('city').setAttribute('aria-label',t('city'));$('store').setAttribute('aria-label',t('store'));for(const o of $('pantry-ingredient').options)o.text=name(o.value);const selected=names[$('pantry-ingredient').value];$('pantry-amount-label').textContent=t('amount')+' ('+unit(selected.unit)+')'}
function status(){const slots=selectedSlots().length;for(const [i,date] of inputDates.entries())for(const m of mealKeys)$('slot_'+i+'_'+m).setAttribute('aria-label',formatDay(date)+' '+meal(m));$('meal-count').textContent=phrase('عدد الوجبات المطلوبة: ','Requested meals: ')+int(slots)+' / '+int(6);$('dislike-count').textContent=phrase('مكونات مستبعدة: ','Excluded ingredients: ')+int(selectedDislikes().length);
 const covered=$('city').value==='cairo';$('coverage').className='hint'+(covered?'':' warning');$('coverage').textContent=covered?phrase('الأسعار والمخزون في مثال القاهرة خياليين فقط، مش أسعار سوق حقيقية.','Cairo has fictional prices and inventory only, not real market prices.'):phrase('مفيش بيانات متاجر للمدينة دي. هنوضح إن السعر مش قابل للحساب، مش هنستخدم مثال القاهرة مكانها.','No store data for this city. Cost may be not computable; we will not substitute Cairo fixtures.');
 $('split').disabled=$('store').value!=='any';$('split-note').textContent=$('split').disabled?phrase('اختيار متجر واحد بيوقف المقارنة بين متجرين.','Choosing one store disables two-store comparison.'):phrase('الأسعار والرسوم الافتراضية بتتحسب لكل متجر.','Fictional prices and fees are calculated per store.');
 $('step-count').textContent=phrase('خطوة ','Step ')+int(step+1)+phrase(' من ',' of ')+int(3);
 $('wizard-progress').setAttribute('aria-label',phrase('خطوات التخطيط','Planner steps'));
 for(const btn of $('wizard-progress').querySelectorAll('button')){const i=Number(btn.dataset.step);btn.disabled=i>furthest;btn.classList.toggle('active',i===step);if(i===step)btn.setAttribute('aria-current','step');else btn.removeAttribute('aria-current')}
 for(const view of document.querySelectorAll('[data-view]'))view.hidden=Number(view.dataset.view)!==step;
 optionLabels();updateCatalog();review();
}
function renderLots(){const box=$('pantry-lots');box.replaceChildren();if(!pantryLots.length)box.append(el('p',phrase('مفيش موجود مضاف.','No pantry lots added.'),'muted'));
 pantryLots.forEach((lot,i)=>{const content=append(el('div'),el('strong',name(lot.ingredient)),el('small',quantity(lot.amount,lot.unit)+' · '+phrase('صالح لحد ','Usable through ')+formatDay(lot.expiresOn)));const remove=el('button',phrase('حذف','Remove'));remove.type='button';remove.setAttribute('aria-label',phrase('حذف ','Remove ')+name(lot.ingredient)+' '+int(i+1));remove.onclick=()=>{pantryLots.splice(i,1);invalidate();renderLots();review();$('add-lot').focus()};box.append(append(el('div',null,'lot-row'),content,remove))});
}
const themeStorage='kaffini-appearance';let theme='system';
try{const stored=localStorage.getItem(themeStorage);if(['system','light','dark'].includes(stored))theme=stored}catch{}
const systemDark=window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme(){const value=theme==='system'?(systemDark.matches?'dark':'light'):theme;document.documentElement.dataset.theme=value;document.documentElement.style.colorScheme=value;$('appearance').value=theme}
$('appearance').onchange=()=>{theme=$('appearance').value;try{localStorage.setItem(themeStorage,theme)}catch{}applyTheme()};
systemDark.addEventListener('change',()=>{if(theme==='system')applyTheme()});
applyTheme();
function labels(){document.title=phrase('كفّيني · تجربة داخلية','Kaffini · Internal lab');document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';$('lang').textContent=lang==='ar'?'English':'العربية';document.querySelectorAll('[data-i18n]').forEach(e=>e.textContent=t(e.dataset.i18n));document.querySelectorAll('[data-ar]').forEach(e=>e.textContent=e.dataset[lang]);document.querySelectorAll('.slot-day>strong[data-date]').forEach(e=>e.textContent=formatDay(e.dataset.date));$('appearance').setAttribute('aria-label',t('appearance'));$('catalog-search').placeholder=phrase('مثال: عدس','Example: lentil');$('catalog-search').setAttribute('aria-label',t('catalogSearch'));$('catalog-meal-filter').setAttribute('aria-label',t('catalogMealFilter'));setError(errorKey);renderLots();status()}
for(const [i,date] of inputDates.entries()){const group=el('div',null,'slot-day');const hd=el('strong',formatDay(date));hd.dataset.date=date;const row=el('div');for(const m of mealKeys){const l=check('slot_'+i+'_'+m,({breakfast:'فطار',lunch:'غدا',dinner:'عشا'})[m],({breakfast:'Breakfast',lunch:'Lunch',dinner:'Dinner'})[m],m!=='dinner');l.querySelector('input').setAttribute('aria-label',formatDay(date)+' '+meal(m));row.append(l)}append(group,hd,row);$('slot-options').append(group)}
for(const [id,ar,en,on] of [['stove','بوتاجاز / عين نار','Stovetop',true],['oven','فرن','Oven',false],['fridge','تلاجة (إعادة استخدام افتراضية)','Fridge (modeled reuse)',true],['food_thermometer','ترمومتر طعام (مطلوب لمسودات الفراخ)','Food thermometer (required by poultry drafts)',false]])$('equipment-options').append(check(id,ar,en,on));
for(const [id,ar,en] of [['milk','حليب ومنتجاته','Milk'],['egg','بيض','Egg'],['wheat','قمح','Wheat'],['gluten','جلوتين','Gluten'],['sesame','سمسم','Sesame'],['fish','سمك','Fish']])$('allergy-options').append(check('allergy_'+id,ar,en,false));
for(const i of allIngredients){$('dislike-options').append(check('dislike_'+i.id,i.ar,i.en,false));const opt=el('option');opt.value=i.id;$('pantry-ingredient').append(opt)}
for(const r of CATALOG.recipes){const l=el('label',null,'recipe-choice'),cb=el('input');cb.type='checkbox';cb.id='recipe_'+r.id;cb.value=r.id;const content=el('div',null,'recipe-copy');const title=el('strong');title.dataset.ar=r.ar;title.dataset.en=r.en;const meta=el('small');meta.id='recipe_meta_'+r.id;const reason=el('small');reason.id='recipe_reason_'+r.id;reason.hidden=true;cb.setAttribute('aria-describedby',meta.id+' '+reason.id);append(content,title,meta,reason);append(l,cb,content);$('catalog-rows').append(l)}
$('lang').onclick=()=>{lang=lang==='ar'?'en':'ar';try{localStorage.setItem('kaffini-lang',lang)}catch{}labels();if(last&&!editing)render(last,lastSelection);else renderPending()};
function read(){let model=demoInput({people:Number($('people').value),budgetPiasters:egpToPiasters(Number($('budget').value)),slots:selectedSlots(),equipment:equipmentKeys.filter(x=>$(x).checked),allergies:allergyKeys.filter(x=>$('allergy_'+x).checked),dislikes:selectedDislikes(),pantry:pantryLots.map(x=>({...x})),allowTwoStores:$('store').value==='any'&&$('split').checked});
 if(expanded())return applyCatalogScope(model,CATALOG,chosenRecipes()).model;
 // Keep all initial price/ingredient meanings; extra confirmed pantry lots may be present but unused.
 const extras=new Set(pantryLots.map(x=>x.ingredient));model.ingredients.push(...CATALOG.ingredients.filter(x=>extras.has(x.id)&&!model.ingredients.some(i=>i.id===x.id)));
 if($('city').value!=='cairo')model.stores=[];
 else if($('store').value!=='any')model.stores=model.stores.filter(x=>x.id===$('store').value);
 if($('missing').checked)model.stores.forEach(s=>{s.offers.forEach(x=>{x.pricePiasters=null;x.stockPacks=null})});
 return model;
}
function prefs(){return {dataset:$('dataset').value,recipeCount:chosenRecipes().length,city:$('city').value,store:$('store').value,split:$('store').value==='any'&&$('split').checked,allergies:allergyKeys.filter(x=>$('allergy_'+x).checked),dislikes:selectedDislikes(),equipment:equipmentKeys.filter(x=>$(x).checked),pantryCount:pantryLots.length}}
function review(){const sel=prefs(),box=$('review-summary');box.replaceChildren();
 let budget='—';try{if($('budget').value!=='')budget=money(egpToPiasters(Number($('budget').value)))}catch{}
 append(box,row(phrase('الميزانية','Budget'),budget),row(phrase('الأشخاص','People'),/^\d+$/.test($('people').value)?int(Number($('people').value)):($('people').value||'—')),row(phrase('الوجبات المطلوبة','Requested meals'),int(selectedSlots().length)),row(phrase('المدينة','City'),t(cityLabels[sel.city])),row(phrase('المتجر','Store'),sel.dataset==='expanded'?phrase('لا أسعار في الكتالوج الموسّع','No expanded-catalog prices'):t(storeLabels[sel.store])),row(t('catalogMode'),sel.dataset==='expanded'?int(sel.recipeCount)+' / '+int(12)+' · '+t('expandedMode'):t('initialMode')),row(phrase('الحساسيات','Declared allergies'),int(sel.allergies.length)),row(phrase('مكونات مستبعدة','Excluded ingredients'),int(sel.dislikes.length)),row(phrase('كميات موجودة','Pantry lots'),int(sel.pantryCount)));
}
function renderPending(){editing=true;document.querySelector('main').dataset.state='pending';document.querySelector('aside').hidden=false;const p=panel(changed?phrase('الاختيارات اتغيرت','Choices changed'):phrase('ابدأ خطتك','Start your plan'));append(p,el('p',changed?phrase('النتيجة القديمة اتشالت علشان ما نعتمدش على تكلفة مش مطابقة. احسب الخطة بعد مراجعة اختياراتك.','The previous result was cleared to avoid stale costs. Review choices and calculate again.'):phrase('اختار الميزانية والوجبات والموجود عندك. هنعرض تكلفة شراء كاملة أو سبب واضح لو مش ممكن حسابها.','Set the budget, meals and pantry. We will show complete checkout cost or an explicit reason if it cannot be calculated.')),el('p',phrase('مافيش أي بيانات حقيقية أو أسعار متجر مباشر في التجربة.','No real user data or live store prices in this lab.'),'muted'));if(last&&!changed){const back=el('button',phrase('ارجع للنتيجة السابقة','Return to unchanged result'));back.type='button';back.onclick=()=>{editing=false;render(last,lastSelection);$('result').focus()};p.append(back)}$('result').replaceChildren(p)}
function invalidate(){last=null;lastSelection=null;changed=true;pickedItems.clear();setError();renderPending();status()}
function validate(i){if(i===0){const bad=[$('people'),$('budget')].filter(n=>!n.checkValidity());if(bad.length)return markInvalid('invalidBasic',bad);try{egpToPiasters(Number($('budget').value))}catch{return markInvalid('invalidBasic',[$('budget')])}}if(i===1&&!selectedSlots().length)return markInvalid('noMeal',[$('slot_0_breakfast')]);
 if(i===1&&expanded()){const r=currentScope();if((!r.count||r.count>r.limit||r.invalid.length)&&catalogFilterActive())clearCatalogFilter();if(!r.count)return markInvalid('catalogEmpty',[$('catalog-rows').querySelector('input:not(:disabled)')||$('dataset')]);if(r.count>r.limit)return markInvalid('catalogLimit',[...$('catalog-rows').querySelectorAll('input:checked')].slice(0,1));if(r.invalid.length)return markInvalid('catalogInvalid',r.invalid.map(x=>$('recipe_'+x.id)));if(r.uncovered.length)return markInvalid('catalogCoverage',r.uncovered.map(x=>$('slot_'+inputDates.indexOf(x.date)+'_'+x.meal)))}return true}
function move(index){if(!editing){renderPending()}if(index>step){for(let i=step;i<index;i++)if(!validate(i)){focusInvalidStep(i);return false}}setError();step=index;furthest=Math.max(furthest,step);status();document.querySelector('[data-view="'+step+'"] h2')?.focus();return true}
$('next1').onclick=()=>move(1);$('next2').onclick=()=>move(2);$('back1').onclick=()=>move(0);$('back2').onclick=()=>move(1);
for(const b of $('wizard-progress').querySelectorAll('button'))b.onclick=()=>move(Number(b.dataset.step));
$('pantry-ingredient').onchange=optionLabels;
$('add-lot').onclick=()=>{const amt=Number($('pantry-amount').value),ingredient=$('pantry-ingredient').value,expiresOn=$('pantry-expiry').value;const bad=[];if(!$('pantry-amount').value||!Number.isInteger(amt)||amt<1||amt>1000000)bad.push($('pantry-amount'));if(!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)||!$('pantry-expiry').checkValidity())bad.push($('pantry-expiry'));if(bad.length){markInvalid('invalidLot',bad);return}if(pantryLots.length>=60){setError('tooManyLots');$('add-lot').setAttribute('aria-describedby','form-error');$('add-lot').focus();return}pantryLots.push({ingredient,amount:amt,unit:names[ingredient].unit,expiresOn});$('pantry-amount').value='';invalidate();renderLots();review();$('pantry-ingredient').focus()};
$('clear-lot').onclick=()=>{$('pantry-amount').value='';setError();$('pantry-ingredient').focus()};
$('catalog-search').addEventListener('input',applyCatalogFilter);
$('catalog-search').addEventListener('keydown',e=>{if(e.key==='Escape'&&catalogFilterActive()){e.preventDefault();clearCatalogFilter(true)}});
$('catalog-meal-filter').addEventListener('change',applyCatalogFilter);
$('catalog-search-clear').onclick=()=>clearCatalogFilter(true);
$('planner').addEventListener('input',e=>{if(['pantry-ingredient','pantry-amount','pantry-expiry','catalog-search','catalog-meal-filter'].includes(e.target.id)){if(!['catalog-search','catalog-meal-filter'].includes(e.target.id))setError();return}
 if(e.target.id.startsWith('recipe_')&&chosenRecipes().length>MAX_CANDIDATES){e.target.checked=false;invalidate();markInvalid('catalogLimit',[e.target]);return}invalidate()});
function row(label,value){return append(el('div',null,'metric-row'),el('span',label),el('bdi',value))}
function panel(title){return append(el('section',null,'panel'),el('h2',title))}
function formatDay(date){return new Intl.DateTimeFormat(locale(),{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'))}
function action(txt,fn,cls=''){const n=el('button',txt,cls);n.type='button';n.onclick=fn;return n}
async function copyText(text,statusNode){try{await navigator.clipboard.writeText(text);statusNode.textContent=phrase('اتنسخت. الصقها في أي مكان.','Copied. Paste it anywhere.')}catch{const ta=el('textarea');ta.value=text;ta.setAttribute('readonly','');ta.style.position='fixed';ta.style.opacity='0';document.body.append(ta);ta.select();let ok=false;try{ok=document.execCommand('copy')}catch{}ta.remove();statusNode.textContent=ok?phrase('اتنسخت. الصقها في أي مكان.','Copied. Paste it anywhere.'):phrase('النسخ مش متاح في المتصفح ده.','Copy is not available in this browser.')}}
async function shareContent(title,text,statusNode){try{await navigator.share({title,text});statusNode.textContent=phrase('اتشاركت.','Shared.')}catch(err){statusNode.textContent=err?.name==='AbortError'?phrase('المشاركة اتلغت، مفيش حاجة اتبعتت.','Sharing was cancelled; nothing was sent.'):phrase('المشاركة مش متاحة دلوقتي. انسخ النص والصقه بنفسك.','Sharing is not available right now. Copy the text and paste it yourself.')}}
function editAt(index){move(index);document.querySelector('[data-view="'+step+'"] h2')?.focus()}
const tabLabels=()=>({plan:phrase('الخطة','Plan'),shopping:phrase('التسوق','Shopping'),pantry:phrase('الموجود','Pantry'),settings:phrase('الإعدادات','Settings')});
let printHandlers=null;
function render(r,selection){
 editing=false;if(printHandlers){removeEventListener('beforeprint',printHandlers.before);removeEventListener('afterprint',printHandlers.after);printHandlers=null}document.querySelector('main').dataset.state='result';document.querySelector('aside').hidden=true;
 const result=$('result');result.replaceChildren();
 const best=r.best,hard=r.classification==='infeasible',unknown=r.classification==='not_computable';
 const heading={within_budget:phrase('الخطة في حدود الميزانية','Within budget'),over_budget:phrase('الميزانية مش كفاية للخطة المطلوبة','Budget too low for requested plan'),no_feasible_menu:phrase('مفيش قائمة وجبات تحقق الشروط','No menu meets constraints'),no_priced_plan:unknown?phrase('التكلفة مش قابلة للحساب بالبيانات دي','Cost not computable with current data'):phrase('مفيش طلب شراء يحقق الشروط','No checkout satisfies constraints'),search_limited:phrase('البحث مش مكتمل، مفيش أقل سعر مؤكد','Search incomplete; minimum unproven')}[r.status];
 const screens={},nav=el('nav',null,'result-nav');nav.setAttribute('aria-label',phrase('أقسام الخطة','Plan sections'));nav.setAttribute('role','tablist');
 const labels=tabLabels();
 function switchView(v,focus=true){resultView=v;for(const [k,screen] of Object.entries(screens))screen.hidden=k!==v;for(const [k,button] of Object.entries(buttons)){button.setAttribute('aria-selected',String(k===v));button.tabIndex=k===v?0:-1;button.classList.toggle('active',k===v)}if(focus){screens[v].querySelector('h2')?.focus()}}
 const buttons={};for(const [k,label] of Object.entries(labels)){const button=action(label,()=>switchView(k));button.dataset.resultTab=k;button.setAttribute('role','tab');button.id='result-tab-'+k;button.setAttribute('aria-controls','result-panel-'+k);buttons[k]=button;nav.append(button);const screen=el('section',null,'result-screen '+k+'-screen');screen.dataset.resultView=k;screen.setAttribute('role','tabpanel');screen.id='result-panel-'+k;screen.setAttribute('aria-labelledby',button.id);screens[k]=screen}
 nav.addEventListener('keydown',e=>{const keys=Object.keys(buttons);const i=keys.indexOf(resultView);const rtl=document.documentElement.dir==='rtl';let next=null;if(e.key==='ArrowRight')next=keys[(i+(rtl?-1:1)+keys.length)%keys.length];else if(e.key==='ArrowLeft')next=keys[(i+(rtl?1:-1)+keys.length)%keys.length];else if(e.key==='Home')next=keys[0];else if(e.key==='End')next=keys[keys.length-1];if(next){e.preventDefault();switchView(next,false);buttons[next].focus()}});
 result.append(nav);
 const hero=el('section',null,'result-header budget-ledger '+(hard?'over':unknown?'unavailable':''));const ledgerHead=append(el('div',null,'ledger-head'),el('span',phrase('ميزانية الوجبات المطلوبة','Requested meal budget'),'ledger-kicker'),el('span',phrase('تجربة','Lab'),'ledger-label'));hero.append(ledgerHead);
 const h=el('h2',heading);h.tabIndex=-1;hero.append(h);const total=el('strong',money(r.minimumFeasiblePiasters),'cost');hero.append(total);
 const ledgerFacts=el('div',null,'ledger-facts');ledgerFacts.append(append(el('div'),el('small',phrase('الميزانية','Budget')),el('strong',money(r.budgetPiasters))));
 if(r.status==='within_budget')ledgerFacts.append(append(el('div'),el('small',phrase('فاضل بعد الشراء','Remaining after checkout')),el('strong',money(r.budgetPiasters-r.minimumFeasiblePiasters))));
 if(r.status==='over_budget')ledgerFacts.append(append(el('div'),el('small',phrase('فرق الميزانية:','Budget gap:')),el('strong',money(r.budgetGapPiasters))));
 ledgerFacts.append(append(el('div'),el('small',phrase('الوجبات المطلوبة','Requested meals')),el('strong',best?int(best.plan.length)+' / '+int(r.requestedSlots.length):int(r.requestedSlots.length))));
 const breakdown=best?costBreakdown({totalPiasters:r.minimumFeasiblePiasters,people:r.people,meals:r.requestedSlots.length}):null;
 if(breakdown){const approx=x=>x.exact?'':phrase('تقريبًا ','approx. ');ledgerFacts.append(append(el('div'),el('small',phrase('للفرد','Per person')),el('strong',approx(breakdown.perPerson)+money(breakdown.perPerson.piasters))));ledgerFacts.append(append(el('div'),el('small',phrase('للوجبة','Per meal')),el('strong',approx(breakdown.perMeal)+money(breakdown.perMeal.piasters))))}
 hero.append(ledgerFacts);
 if(Number.isFinite(r.minimumFeasiblePiasters)&&r.budgetPiasters>0&&(r.status==='within_budget'||r.status==='over_budget')){const bar=el('progress');bar.max=r.budgetPiasters;bar.value=Math.min(r.minimumFeasiblePiasters,r.budgetPiasters);bar.setAttribute('aria-label',phrase('تكلفة الشراء المتوقعة مقابل الميزانية','Expected checkout versus budget'));hero.append(bar)}
 if(best&&Number.isFinite(r.minimumFeasiblePiasters)&&(r.status==='within_budget'||r.status==='over_budget')){const sc=budgetScenarios({totalPiasters:r.minimumFeasiblePiasters,budgetPiasters:r.budgetPiasters,days:new Set(r.requestedSlots.map(x=>x.date)).size,people:r.people});const det=el('details',null,'budget-scenarios');det.append(el('summary',phrase('سيناريوهات الميزانية','Budget scenarios')));det.append(el('p',sc.labels.summary[lang]));const ul=el('ul');for(const x of [...sc.scenarios,...sc.tiers])ul.append(el('li',x.labels[lang]));det.append(ul,el('small',sc.labels.disclaimer[lang]));hero.append(det)}
 hero.append(el('small',phrase('أقل تكلفة شراء مكتملة من العروض الخيالية الصالحة فقط · ','Lowest complete checkout among valid fictional offers only · ')+formatDay(r.asOf)));
 hero.append(el('small',t(cityLabels[selection.city])+' · '+(selection.dataset==='expanded'?t('expandedMode'):t(storeLabels[selection.store]))));
 if(selection.dataset==='expanded'){hero.append(el('p',phrase('نطاق البحث: ','Search scope: ')+recipeCounted(selection.recipeCount)+phrase(' مختارة صراحة من 31 وجبة رئيسية. مفيش أسعار في الكتالوج؛ مش هنستخدم أسعار المثال الخيالي بدلها.',' explicitly selected from 31 main meals. No catalog prices; initial fictional prices are not reused.')));hero.append(el('small',phrase('مفيش تنفيذ تلقائي لإعادة استخدام البقايا في الكتالوج الموسّع.','Expanded catalog has no automatic leftover reuse.')))}
 const ledgerActions=el('div',null,'ledger-actions');if(best)ledgerActions.append(action(phrase('قائمة الشرا','Shopping list'),()=>switchView('shopping'),'ledger-primary'));ledgerActions.append(action(phrase('عدّل الخطة','Edit plan'),()=>editAt(0),'ledger-secondary'));hero.append(ledgerActions);screens.plan.append(hero);
 if(r.status==='over_budget'){const p=panel(phrase('اختياراتك لو الميزانية مش كفاية','Your options when the budget is too low'));p.classList.add('decision-note');append(p,el('p',phrase('المطلوب '+money(r.budgetGapPiasters)+' زيادة علشان نفس الوجبات والشروط. مش هنقلل الوجبات أو نخفف الحساسية تلقائيًا.','Add '+money(r.budgetGapPiasters)+' to cover the same meals and restrictions. We never remove meals or relax allergies automatically.')));const min=action(phrase('استخدم أقل تكلفة كميزانية','Use minimum as budget'),()=>{$('budget').value=formatEgp(r.minimumFeasiblePiasters);invalidate();editAt(0)});append(p,append(el('div',null,'result-actions'),min,action(phrase('راجع الوجبات المطلوبة','Review requested meals'),()=>editAt(1)),action(phrase('راجع الموجود عندك','Review pantry'),()=>editAt(2))));screens.plan.append(p)}
 if(!best){const p=panel(phrase('محتاج تغييرات بإيدك','Changes require your choice'));p.classList.add('decision-note');append(p,el('p',phrase('مفيش تغيير تلقائي للوجبات أو الحساسية. راجع الأسعار والمخزون، أو اختار تعديل المعدات أو عدد الوجبات بنفسك.','No automatic change to meals or allergies. Verify prices and inventory, or explicitly change equipment or requested slots.')));if(r.diagnostics.missingSlots.length)p.append(el('p',phrase('وجبات من غير بديل مناسب: ','Slots with no eligible option: ')+list(r.diagnostics.missingSlots.map(x=>formatDay(x.date)+' '+meal(x.meal)))));if(r.diagnostics.missingIngredients?.length)p.append(el('p',phrase('مكونات بدون عرض كافي: ','Ingredients without sufficient eligible offers: ')+list(r.diagnostics.missingIngredients.map(name))));
 const reasons=Object.create(null);for(const o of r.diagnostics.unavailableOffers??[])reasons[o.reason]=(reasons[o.reason]||0)+1;const labels={incomplete_offer:phrase('عروض ناقصة','Incomplete offers'),stale_price:phrase('أسعار قديمة','Stale price'),expired_price:phrase('أسعار منتهية','Expired price'),future_price:phrase('تاريخ سعر مستقبلي','Future price'),unknown_stock:phrase('مخزون غير معروف','Unknown stock'),out_of_stock:phrase('نفد المخزون','Out of stock')};for(const [reason,count] of Object.entries(reasons))p.append(row(labels[reason]||phrase('سبب غير معروف','Unknown reason'),int(count)));
 append(p,append(el('div',null,'result-actions'),action(phrase('راجع المدينة والمتجر','Review city and store'),()=>editAt(0)),action(phrase('راجع الوجبات والشروط','Review meals and restrictions'),()=>editAt(1))));screens.plan.append(p);
 const noCart=panel(phrase('مفيش فاتورة قابلة للحساب','No computable basket'));append(noCart,el('p',phrase('لسه مش متاح إجمالي شراء مكتمل، ومفيش أسعار بنفترضها.','No complete checkout total is available; we do not invent prices.')),action(phrase('راجع المدينة والمتجر','Review city and store'),()=>editAt(0)));screens.shopping.append(noCart);
 }else{
 if(unknown)screens.plan.append(el('div',phrase('دي نتيجة مرشحة بس، مش أقل تكلفة مثبتة.','Candidate only, not a proven minimum.'),'hint warning'));
 const plan=panel(phrase('دفتر الوجبات','Meal ledger'));plan.classList.add('meal-ledger');plan.append(el('p',int(best.plan.length)+' / '+int(r.requestedSlots.length)+' · '+mealCount(best.plan.length),'muted'));
 let prev='';for(const x of best.plan){if(x.date!==prev){const day=el('h3',formatDay(x.date),'plan-day');plan.append(day);prev=x.date}
  const left=append(el('div'),el('small',meal(x.meal),'meal-label'),el('strong',name(x.recipe)),el('small',servings(x.servings)));
  if(x.reusedServings)left.append(el('span',reusedServings(x.reusedServings),'badge'));
  const cooked=x.batches*(names[x.recipe]?.servings??x.newServings);const prepared=x.batches?phrase('هنطبخ ','Cook ')+servings(cooked):phrase('إعادة استخدام افتراضية','Modeled reuse');const right=el('div',null,'meal-meta');right.append(el('small',prepared));
  const detail=el('details',null,'recipe-detail'),summary=el('summary',phrase('المقادير','Ingredients'));detail.append(summary);const recipe=expanded()?expandedNames[x.recipe]:initialNames[x.recipe];
  if(recipe?.items){detail.append(el('p',phrase('مقادير الدفعة الأصلية · ','Original batch ingredients · ')+servings(recipe.servings),'muted'));for(const one of recipe.items)detail.append(row(name(one.ingredient),quantity(one.amount,one.unit)));detail.append(el('p',phrase('وصفة افتراضية غير مجرّبة في المطبخ. لا ضمان تغذية أو حساسية، راجع المكونات والملصقات.','Draft not kitchen-tested. No nutrition or allergy guarantee; check ingredients and labels.'),'muted'))}
  plan.append(append(el('div',null,'meal-row premium-meal'),left,right),detail)}
 const planStatus=el('p',null,'muted copy-status');planStatus.setAttribute('role','status');const planText=()=>buildMealPlanText({plan:best.plan,totalPiasters:best.totalPiasters,budgetPiasters:r.budgetPiasters,people:r.people,asOf:formatDay(r.asOf),lang,nameOf:name,mealOf:meal,dayOf:formatDay,moneyOf:money});const planActions=el('div',null,'shopping-actions plan-actions');planActions.append(action(phrase('انسخ الخطة','Copy plan'),()=>copyText(planText(),planStatus)));if(navigator.share)planActions.append(action(phrase('شارك الخطة','Share plan'),()=>shareContent(phrase('خطة وجبات كفّيني','Kaffini meal plan'),planText(),planStatus)));append(plan,planActions,planStatus);
 screens.plan.append(plan);
 if(r.alternatives.length){const alt=el('details',null,'alternatives-ledger');alt.append(el('summary',phrase('بدائل تحقق نفس الشروط وعدد الوجبات','Alternatives meeting same constraints and slots')));r.alternatives.forEach(x=>alt.append(append(el('div',null,'meal-row'),el('span',x.plan.map(y=>name(y.recipe)).join(' · ')),el('bdi',money(x.totalPiasters)))));screens.plan.append(alt)}
 const shoppingHead=el('section',null,'shopping-head');const sh=el('h2',phrase('هتشتري إيه؟','Shopping receipt'));sh.tabIndex=-1;append(shoppingHead,sh,el('strong',money(best.totalPiasters),'shopping-total'),el('small',phrase('قائمة شراء افتراضية كاملة · ','Complete fictional checkout · ')+formatDay(r.asOf)));screens.shopping.append(shoppingHead);
 const shareText=()=>buildShoppingListText({carts:best.carts,totalPiasters:best.totalPiasters,asOf:formatDay(r.asOf),lang,nameOf:name,unitOf:unit,moneyOf:money,picked:pickedItems});
 const shopActions=el('div',null,'shopping-actions');
 const pickedCount=el('p',null,'picked-count');pickedCount.setAttribute('role','status');
 const updatePicked=()=>{const total=best.carts.reduce((a,c)=>a+c.lines.length,0);pickedCount.textContent=total?phrase('علّمت ','Ticked ')+int(pickedItems.size)+phrase(' من ',' of ')+int(total)+phrase(' في القائمة',' in the list'):'';const bar=screens.shopping.querySelector('.picked-bar');if(bar){bar.max=Math.max(total,1);bar.value=pickedItems.size;bar.hidden=!total}const toggle=screens.shopping.querySelector('.remaining-toggle');if(toggle)toggle.hidden=!total};
 const copyStatus=el('p',null,'muted copy-status');copyStatus.setAttribute('role','status');
 const copyBtn=action(phrase('انسخ قائمة الشرا','Copy shopping list'),()=>copyText(shareText(),copyStatus));
 shopActions.append(copyBtn);
 if(navigator.share)shopActions.append(action(phrase('شارك القائمة','Share list'),()=>shareContent(phrase('قائمة شراء كفّيني','Kaffini shopping list'),shareText(),copyStatus)));
 shopActions.append(action(phrase('اطبع الإيصال','Print receipt'),()=>window.print()));
 const pickedBar=el('progress',null,'picked-bar');pickedBar.setAttribute('aria-label',phrase('تقدم تعليم قائمة الشرا','Shopping list ticking progress'));
 const remainingOnly=el('label',null,'check remaining-toggle');const remainingBox=el('input');remainingBox.type='checkbox';remainingBox.id='remaining-only';append(remainingOnly,remainingBox,el('span',phrase('اعرض اللي لسه ما اتعلّمش بس','Show only items not ticked yet')));
 const clearTicks=action(phrase('امسح التعليم','Clear ticks'),()=>{pickedItems.clear();screens.shopping.querySelectorAll('.cart-row.picked').forEach(rowNode=>{rowNode.classList.remove('picked');rowNode.querySelector('.pickup input').checked=false});updatePicked()});
 shopActions.append(clearTicks);
 append(screens.shopping,pickedCount,pickedBar,remainingOnly,shopActions,copyStatus);updatePicked();
 const compare=panel(phrase('مقارنة الشراء والتوصيل','Checkout comparison'));compare.classList.add('compare-ledger');append(compare,row(phrase('متجر واحد لنفس الخطة','One store for this menu'),money(best.comparison.singlePiasters)),row(phrase('متجرين لنفس الخطة','Two stores for this menu'),money(best.comparison.twoStorePiasters)),el('p',phrase('— معناها مفيش خيار مكتمل ومتأكد من بياناته في التجربة، مش مجاني.','— means no complete verified option in this fixture, not zero cost.'),'muted'));if(best.comparison.singlePiasters!=null&&best.comparison.twoStorePiasters!=null){const diff=Math.abs(best.comparison.singlePiasters-best.comparison.twoStorePiasters);compare.append(el('small',diff?phrase('الفرق بين الخيارين الكاملين: ','Difference between complete options: ')+money(diff):phrase('الخيارين بنفس التكلفة.','Both options have equal cost.')))}screens.shopping.append(compare);
 const basket=panel(phrase('إيصال المشتريات','Shopping receipt breakdown'));basket.classList.add('basket-receipt');
 if(!best.carts.length)basket.append(el('p',phrase('كل المكونات المطلوبة متغطية من الموجود.','All requirements covered by pantry.')));
 best.carts.forEach(c=>{const title=append(el('div',null,'cart-title'),el('strong',phrase('متجر افتراضي ','Fictional store ')+(c.store==='fixture_a'?'A':c.store==='fixture_b'?'B':phrase('غير معروف','unknown'))),el('bdi',money(c.totalPiasters)));basket.append(title,el('small',phrase('الحد الأدنى المطلوب (شرط اتحقق، مش مبلغ إضافي): ','Minimum order (met requirement, not an extra charge): ')+money(c.minimumPiasters),'minimum-note'));
  c.lines.forEach(l=>{const key=c.store+':'+l.ingredient;const rowNode=el('div',null,'cart-row');const label=el('label',null,'pickup');const tick=el('input');tick.type='checkbox';tick.checked=pickedItems.has(key);tick.setAttribute('aria-label',phrase('علّم في القائمة فقط: ','Mark in list only: ')+name(l.ingredient));tick.onchange=()=>{if(tick.checked)pickedItems.add(key);else pickedItems.delete(key);rowNode.classList.toggle('picked',tick.checked);updatePicked()};append(label,tick,el('span',null,'visually-hidden'));const info=append(el('div',null,'cart-item-info'),el('strong',name(l.ingredient)),el('small',phrase('محتاج ','Need ')+quantity(l.need,l.unit)+' · '+phrase('هتشتري ','Buy ')+int(l.packs)+' × '+quantity(l.packAmount,l.unit)),el('small',phrase('هيتبقى من العبوة: ','Pack surplus: ')+quantity(l.unused,l.unit)));append(rowNode,label,info,el('bdi',money(l.costPiasters)));rowNode.classList.toggle('picked',tick.checked);basket.append(rowNode)});append(basket,row(phrase('قيمة المشتريات','Basket subtotal'),money(c.subtotalPiasters)),row(phrase('توصيل','Delivery'),money(c.deliveryPiasters)));});
 const subt=best.carts.reduce((a,c)=>a+c.subtotalPiasters,0),delivery=best.carts.reduce((a,c)=>a+c.deliveryPiasters,0);
 append(basket,append(el('div',null,'receipt-total'),el('small',phrase('مشتريات ','Basket ')+money(subt)+' + '+phrase('توصيل ','Delivery ')+money(delivery)),el('strong',money(best.totalPiasters))),el('p',phrase('علامة الاختيار لتنظيم القائمة بس، مش شراء فعلي ولا تغيير الإجمالي.','Ticking a row organizes the list only; it is not a purchase and does not change the total.'),'muted'));
 remainingBox.onchange=()=>{screens.shopping.classList.toggle('remaining-only',remainingBox.checked)};
 const printHeader=el('div',null,'print-header');printHeader.hidden=true;append(printHeader,el('strong',phrase('كفّيني — إيصال المشتريات','Kaffini — shopping receipt')),el('p',phrase('تحذير: الأسعار والمخزون خياليين للتجربة الداخلية، مش أسعار سوق حقيقية.','Warning: prices and inventory are fictional for this internal lab, not real market prices.')+' '+phrase('بتاريخ ','As of ')+formatDay(r.asOf)));basket.prepend(printHeader);
 printHandlers={before:()=>{screens.shopping.classList.remove('remaining-only');printHeader.hidden=false},after:()=>{printHeader.hidden=true;if(remainingBox.checked)screens.shopping.classList.add('remaining-only')}};
 addEventListener('beforeprint',printHandlers.before);addEventListener('afterprint',printHandlers.after);
 screens.shopping.append(basket)
 }
 const pantry=panel(phrase('دفتر الموجود','Pantry ledger'));pantry.classList.add('pantry-ledger');if(!pantryLots.length)pantry.append(el('p',phrase('لسه مفيش حاجة مضافة.','No pantry lots added yet.')));else for(const l of pantryLots)pantry.append(append(el('div',null,'pantry-receipt-row'),append(el('div'),el('strong',name(l.ingredient)),el('small',phrase('تاريخ افتراضي للرصد: ','Fixture validity date: ')+formatDay(l.expiresOn))),el('bdi',quantity(l.amount,l.unit))));
 pantry.append(el('h3',phrase('الموجود اللي اتخصم','Pantry deducted')));if(!best?.pantryUsed?.length)pantry.append(el('p',phrase('مفيش كميات محسوبة اتخصمت','No calculated pantry deductions')));else for(const x of best.pantryUsed)pantry.append(row(name(x.ingredient),quantity(x.amount,x.unit)));pantry.append(action(phrase('عدّل الموجود','Edit pantry'),()=>editAt(2)));screens.pantry.append(pantry);
 const settings=panel(phrase('اختيارات الخطة','Plan settings'));settings.classList.add('settings-ledger');
 append(settings,row(phrase('الأشخاص','People'),int(r.people)),row(phrase('الميزانية','Budget'),money(r.budgetPiasters)),row(phrase('الوجبات المطلوبة','Requested meals'),int(r.requestedSlots.length)),row(phrase('المدينة','City'),t(cityLabels[selection.city])),row(phrase('المتجر','Store'),selection.dataset==='expanded'?t('expandedMode'):t(storeLabels[selection.store])),row(phrase('حساسيات معلنة','Declared allergies'),int(selection.allergies.length)),row(phrase('مكونات مستبعدة','Excluded ingredients'),int(selection.dislikes.length)),el('p',t('localMemory'),'muted'),append(el('div',null,'result-actions'),action(phrase('عدّل الميزانية والمتجر','Edit budget and store'),()=>editAt(0)),action(phrase('عدّل الوجبات والشروط','Edit meals and restrictions'),()=>editAt(1)),action(phrase('عدّل الموجود','Edit pantry'),()=>editAt(2))));screens.settings.append(settings);
 if(hard&&best)screens.plan.append(el('div',phrase('ما غيرناش عدد الوجبات أو أي شرط. لو حابب غيّر الميزانية أو الاختيارات بإيدك وجرب تاني.','No meal slot or restriction was altered. Change the budget or options explicitly and recalculate.'),'hint warning'));
 for(const screen of Object.values(screens)){for(const heading of screen.querySelectorAll('h2'))heading.tabIndex=-1;result.append(screen)}
 switchView(resultView,false);
}
$('planner').onsubmit=e=>{e.preventDefault();if(step!==2)return;
 if(!validate(0)){focusInvalidStep(0);return}if(!validate(1)){focusInvalidStep(1);return}if($('pantry-amount').value){markInvalid('pendingLot',[$('pantry-amount')]);return}
 try{last=solveMealBudget(read());lastSelection=prefs();changed=false;resultView='plan';pickedItems.clear();setError();render(last,lastSelection);$('result').focus()}catch(err){last=null;lastSelection=null;setError('invalidCalculation');renderPending();$('form-error').focus()}
};
labels();renderPending();
