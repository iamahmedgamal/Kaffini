import {solveMealBudget,egpToPiasters,formatEgp} from '../src/engine.mjs';
import {demoInput,INGREDIENTS,RECIPES} from '../src/fixtures.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
import {catalogScope,applyCatalogScope,MAX_CANDIDATES} from '../src/catalog-adapter.mjs';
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
 step1:['الميزانية','Budget'],step2:['الوجبات','Meals'],step3:['الموجود','Pantry'],next:['التالي','Next'],back:['رجوع','Back'],
 householdHelp:['كل التكلفة لكل الأشخاص والوجبات المختارة، شاملة العبوات والتوصيل.','The total covers all selected people and meals, including packs and delivery.'],
 city:['المدينة (اختيار تجريبي)','City (fixture preference)'],cairo:['القاهرة — مثال خيالي','Cairo — fictional example'],giza:['الجيزة — بدون بيانات','Giza — no fixture data'],alex:['الإسكندرية — بدون بيانات','Alexandria — no fixture data'],otherCity:['مدينة أخرى — بدون بيانات','Other city — no fixture data'],
 store:['تفضيل المتجر (افتراضي)','Store preference (fictional)'],anyStore:['أي متجر افتراضي متاح','Any fictional store'],storeA:['متجر A افتراضي فقط','Fictional store A only'],storeB:['متجر B افتراضي فقط','Fictional store B only'],testOnly:['خيارات اختبار البيانات فقط','Data test controls only'],allergenTitle:['حساسيات معلنة','Declared allergies'],
 addLot:['إضافة كمية موجودة','Add a pantry lot'],ingredient:['المكوّن','Ingredient'],amount:['الكمية','Amount'],add:['إضافة للموجود','Add to pantry'],clearDraft:['مسح المدخلات','Clear draft'],review:['راجع اختياراتك','Review your choices'],reviewHelp:['لو محتاج تعدّل اختيار، ارجع للخطوة السابقة. مش هنغيّر حاجة تلقائيًا.','Go back to edit choices. Nothing changes automatically.'],localMemory:['الاختيارات في الذاكرة أثناء الجلسة فقط؛ لا حساب ولا إرسال بيانات.','Choices stay in session memory only; no account or data transmission.'],
 catalogTitle:['كتالوج الوصفات','Recipe catalog'],catalogMode:['نطاق الوصفات في الخطة','Recipe scope for planning'],initialMode:['مثال الأسعار الخيالي الأصلي','Original fictional priced example'],expandedMode:['كتالوج موسّع أصلي — بدون أسعار','Expanded original catalog — unpriced'],catalogHelp:['اختار بنفسك من 23 وصفة وجبة رئيسية، بحد أقصى 12 وصفة للخطة. الوصفة الخفيفة مش بديل عن وجبة كاملة.','Explicitly select from 23 main-meal draft recipes, at most 12 in the plan. The one light recipe cannot replace a full meal.'],catalogSafety:['الوصفات مسودات أصلية، مش مجرّبة في المطبخ. الملصقات الحقيقية والتلوث التبادلي غير متحقق منهم، مفيش ضمان حساسية أو تغذية. لا أسعار حقيقية أو محسوبة للكتالوج ده.','Original untested recipe drafts. Real package labels and cross-contact are unverified; no allergy or nutrition guarantee. This catalog has no retailer prices or estimates.'],
 calculate:['احسب الخطة','Calculate plan'],footer:['مفيش اتصال بمتاجر أو شراء أو أسعار حقيقية. الوصفات أمثلة أصلية افتراضية، ومش خطة غذائية متوازنة أو نصيحة صحية.','No store connection, purchases or real prices. Original fictional meal fixtures; not a balanced nutrition plan or health advice.']
};
let lang='ar',last=null,step=0,furthest=0,errorKey='',lastSelection=null,changed=false;
let pantryLots=[{ingredient:'rice',amount:300,unit:'g',expiresOn:'2026-12-27'},{ingredient:'oil',amount:100,unit:'ml',expiresOn:'2026-12-27'}];const phrase=(a,b)=>lang==='ar'?a:b,t=k=>phrase(...dict[k]);const initialNames=Object.fromEntries([...INGREDIENTS,...RECIPES].map(x=>[x.id,x]));
const expandedNames=Object.fromEntries([...CATALOG.ingredients,...CATALOG.recipes].map(x=>[x.id,x]));
const names={...expandedNames,...initialNames};
const allIngredients=[...INGREDIENTS,...CATALOG.ingredients.filter(x=>!INGREDIENTS.some(i=>i.id===x.id))];
const expanded=()=>$('dataset').value==='expanded';
const name=id=>{const item=(expanded()?expandedNames[id]:initialNames[id])||names[id];return item?phrase(item.ar,item.en):id};
const unit=u=>({g:phrase('جم','g'),ml:phrase('مل','ml'),unit:phrase('وحدة','unit')}[u]||u);
const meal=m=>({breakfast:phrase('فطار','Breakfast'),lunch:phrase('غدا','Lunch'),dinner:phrase('عشا','Dinner')}[m]);
const money=n=>n==null?'—':formatEgp(n)+' '+phrase('ج.م','EGP');const snap='2026-12-26';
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
function equipmentName(id){return ({stove:phrase('بوتاجاز','Stovetop'),oven:phrase('فرن','Oven'),fridge:phrase('تلاجة','Fridge'),food_thermometer:phrase('ترمومتر طعام','Food thermometer')})[id]||id}
function catalogReason(c){return c.reasons.map(reason=>({
 light_not_full_meal:phrase('طبق خفيف مش وجبة كاملة','Light dish, not a full meal'),
 missing_equipment:phrase('محتاج: ','Requires: ')+c.missingEquipment.map(equipmentName).join('، '),
 disliked_ingredient:phrase('مكوّن مستبعد: ','Excluded ingredient: ')+c.disliked.map(name).join('، '),
 declared_allergen:phrase('حساسية معلنة في: ','Declared allergen in: ')+c.known.map(name).join('، '),
 unknown_allergen:phrase('معلومات حساسية غير مكتملة: ','Unknown allergen label: ')+c.unknown.map(name).join('، '),
 invalid_ingredient:phrase('بيانات مكونات غير صالحة','Invalid ingredient data')
 }[reason]||reason)).join(' · ')}
function updateCatalog(){
 $('catalog-panel').hidden=!expanded();if(!expanded())return;
 const r=currentScope();
 $('catalog-count').textContent=phrase('المختار: ','Selected: ')+r.count+' / '+r.limit+' · '+phrase('23 وجبة رئيسية وطبق خفيف واحد مستبعد','23 mains and one excluded light dish')+' · '+phrase('متاح حسب الشروط: ','Eligible by constraints: ')+r.eligibleCount;
 for(const c of r.candidates){const cb=$('recipe_'+c.recipe.id),meta=$('recipe_meta_'+c.recipe.id),reason=$('recipe_reason_'+c.recipe.id);cb.disabled=c.recipe.recipeRole!=='main'||(!c.eligible&&!cb.checked);meta.textContent=c.recipe.meals.map(meal).join(' · ')+' · '+c.recipe.servings+' '+phrase('حصة تخطيطية','planned servings')+' · '+phrase('سعر غير متاح','Unpriced');reason.hidden=c.eligible;reason.textContent=catalogReason(c);reason.className='recipe-reason'+(c.eligible?'':' recipe-ineligible')}
 const uncovered=$('catalog-uncovered');uncovered.hidden=!r.uncovered.length;uncovered.textContent=r.uncovered.length?phrase('وجبات مطلوبة من غير مرشح مناسب: ','Requested slots without an eligible candidate: ')+r.uncovered.map(x=>x.date+' '+meal(x.meal)).join('، '):'';
}
function setError(key=''){errorKey=key;const e=$('form-error');e.hidden=!key;e.textContent=key?phrase(...messages[key]):''}
function optionLabels(){$('dataset').setAttribute('aria-label',t('catalogMode'));$('pantry-ingredient').setAttribute('aria-label',t('ingredient'));$('city').setAttribute('aria-label',t('city'));$('store').setAttribute('aria-label',t('store'));for(const o of $('pantry-ingredient').options)o.text=name(o.value);const selected=names[$('pantry-ingredient').value];$('pantry-amount-label').textContent=t('amount')+' ('+unit(selected.unit)+')'}
function status(){const slots=selectedSlots().length;for(const [i,date] of inputDates.entries())for(const m of mealKeys)$('slot_'+i+'_'+m).setAttribute('aria-label',date+' '+meal(m));$('meal-count').textContent=phrase('عدد الوجبات المطلوبة: ','Requested meals: ')+slots+' / 6';$('dislike-count').textContent=phrase('مكونات مستبعدة: ','Excluded ingredients: ')+selectedDislikes().length;
 const covered=$('city').value==='cairo';$('coverage').className='hint'+(covered?'':' warning');$('coverage').textContent=covered?phrase('الأسعار والمخزون في مثال القاهرة خياليين فقط، مش أسعار سوق حقيقية.','Cairo has fictional prices and inventory only, not real market prices.'):phrase('مفيش بيانات متاجر للمدينة دي. هنوضح إن السعر مش قابل للحساب، مش هنستخدم مثال القاهرة مكانها.','No store data for this city. Cost may be not computable; we will not substitute Cairo fixtures.');
 $('split').disabled=$('store').value!=='any';$('split-note').textContent=$('split').disabled?phrase('اختيار متجر واحد بيوقف المقارنة بين متجرين.','Choosing one store disables two-store comparison.'):phrase('الأسعار والرسوم الافتراضية بتتحسب لكل متجر.','Fictional prices and fees are calculated per store.');
 $('step-count').textContent=phrase('خطوة ','Step ')+(step+1)+phrase(' من 3',' of 3');
 $('wizard-progress').setAttribute('aria-label',phrase('خطوات التخطيط','Planner steps'));
 for(const btn of $('wizard-progress').querySelectorAll('button')){const i=Number(btn.dataset.step);btn.disabled=i>furthest;btn.classList.toggle('active',i===step);if(i===step)btn.setAttribute('aria-current','step');else btn.removeAttribute('aria-current')}
 for(const view of document.querySelectorAll('[data-view]'))view.hidden=Number(view.dataset.view)!==step;
 optionLabels();updateCatalog();review();
}
function renderLots(){const box=$('pantry-lots');box.replaceChildren();if(!pantryLots.length)box.append(el('p',phrase('مفيش موجود مضاف.','No pantry lots added.'),'muted'));
 pantryLots.forEach((lot,i)=>{const content=append(el('div'),el('strong',name(lot.ingredient)),el('small',lot.amount+' '+unit(lot.unit)+' · '+lot.expiresOn));const remove=el('button',phrase('حذف','Remove'));remove.type='button';remove.setAttribute('aria-label',phrase('حذف ','Remove ')+name(lot.ingredient)+' '+(i+1));remove.onclick=()=>{pantryLots.splice(i,1);invalidate();renderLots();review();$('add-lot').focus()};box.append(append(el('div',null,'lot-row'),content,remove))});
}
function labels(){document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';$('lang').textContent=lang==='ar'?'English':'العربية';document.querySelectorAll('[data-i18n]').forEach(e=>e.textContent=t(e.dataset.i18n));document.querySelectorAll('[data-ar]').forEach(e=>e.textContent=e.dataset[lang]);setError(errorKey);renderLots();status()}
for(const [i,date] of inputDates.entries()){const group=el('div',null,'slot-day');const hd=el('strong',date);const row=el('div');for(const m of mealKeys){const l=check('slot_'+i+'_'+m,({breakfast:'فطار',lunch:'غدا',dinner:'عشا'})[m],({breakfast:'Breakfast',lunch:'Lunch',dinner:'Dinner'})[m],m!=='dinner');l.querySelector('input').setAttribute('aria-label',date+' '+m);row.append(l)}append(group,hd,row);$('slot-options').append(group)}
for(const [id,ar,en,on] of [['stove','بوتاجاز / عين نار','Stovetop',true],['oven','فرن','Oven',false],['fridge','تلاجة (إعادة استخدام افتراضية)','Fridge (modeled reuse)',true],['food_thermometer','ترمومتر طعام (مطلوب لمسودات الفراخ)','Food thermometer (required by poultry drafts)',false]])$('equipment-options').append(check(id,ar,en,on));
for(const [id,ar,en] of [['milk','حليب ومنتجاته','Milk'],['egg','بيض','Egg'],['wheat','قمح','Wheat'],['gluten','جلوتين','Gluten'],['sesame','سمسم','Sesame'],['fish','سمك','Fish']])$('allergy-options').append(check('allergy_'+id,ar,en,false));
for(const i of allIngredients){$('dislike-options').append(check('dislike_'+i.id,i.ar,i.en,false));const opt=el('option');opt.value=i.id;$('pantry-ingredient').append(opt)}
for(const r of CATALOG.recipes){const l=el('label',null,'recipe-choice'),cb=el('input');cb.type='checkbox';cb.id='recipe_'+r.id;cb.value=r.id;const content=el('div',null,'recipe-copy');const title=el('strong');title.dataset.ar=r.ar;title.dataset.en=r.en;const meta=el('small');meta.id='recipe_meta_'+r.id;const reason=el('small');reason.id='recipe_reason_'+r.id;reason.hidden=true;cb.setAttribute('aria-describedby',meta.id+' '+reason.id);append(content,title,meta,reason);append(l,cb,content);$('catalog-rows').append(l)}
$('lang').onclick=()=>{lang=lang==='ar'?'en':'ar';labels();if(last)render(last,lastSelection);else renderPending()};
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
 append(box,row(phrase('الميزانية','Budget'),budget),row(phrase('الأشخاص','People'),$('people').value||'—'),row(phrase('الوجبات المطلوبة','Requested meals'),String(selectedSlots().length)),row(phrase('المدينة','City'),t(cityLabels[sel.city])),row(phrase('المتجر','Store'),sel.dataset==='expanded'?phrase('لا أسعار في الكتالوج الموسّع','No expanded-catalog prices'):t(storeLabels[sel.store])),row(t('catalogMode'),sel.dataset==='expanded'?sel.recipeCount+' / 12 · '+t('expandedMode'):t('initialMode')),row(phrase('الحساسيات','Declared allergies'),String(sel.allergies.length)),row(phrase('مكونات مستبعدة','Excluded ingredients'),String(sel.dislikes.length)),row(phrase('كميات موجودة','Pantry lots'),String(sel.pantryCount)));
}
function renderPending(){document.querySelector('main').dataset.state='pending';const p=panel(changed?phrase('الاختيارات اتغيرت','Choices changed'):phrase('ابدأ خطتك','Start your plan'));append(p,el('p',changed?phrase('النتيجة القديمة اتشالت علشان ما نعتمدش على تكلفة مش مطابقة. احسب الخطة بعد مراجعة اختياراتك.','The previous result was cleared to avoid stale costs. Review choices and calculate again.'):phrase('اختار الميزانية والوجبات والموجود عندك. هنعرض تكلفة شراء كاملة أو سبب واضح لو مش ممكن حسابها.','Set the budget, meals and pantry. We will show complete checkout cost or an explicit reason if it cannot be calculated.')),el('p',phrase('مافيش أي بيانات حقيقية أو أسعار متجر مباشر في التجربة.','No real user data or live store prices in this lab.'),'muted'));$('result').replaceChildren(p)}
function invalidate(){last=null;lastSelection=null;changed=true;setError();renderPending();status()}
function validate(i){if(i===0){if(!$('people').checkValidity()||!$('budget').checkValidity()){setError('invalidBasic');return false}try{egpToPiasters(Number($('budget').value))}catch{setError('invalidBasic');return false}}if(i===1&&!selectedSlots().length){setError('noMeal');return false}
 if(i===1&&expanded()){const r=currentScope();if(!r.count){setError('catalogEmpty');return false}if(r.count>r.limit){setError('catalogLimit');return false}if(r.invalid.length){setError('catalogInvalid');return false}if(r.uncovered.length){setError('catalogCoverage');return false}}return true}
function move(index){if(index>step){for(let i=step;i<index;i++)if(!validate(i))return false}setError();step=index;furthest=Math.max(furthest,step);status();document.querySelector('[data-view="'+step+'"] h2')?.focus();return true}
$('next1').onclick=()=>move(1);$('next2').onclick=()=>move(2);$('back1').onclick=()=>move(0);$('back2').onclick=()=>move(1);
for(const b of $('wizard-progress').querySelectorAll('button'))b.onclick=()=>move(Number(b.dataset.step));
$('pantry-ingredient').onchange=optionLabels;
$('add-lot').onclick=()=>{const amt=Number($('pantry-amount').value),ingredient=$('pantry-ingredient').value,expiresOn=$('pantry-expiry').value;if(!$('pantry-amount').value||!Number.isInteger(amt)||amt<1||amt>1000000||!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)||!$('pantry-expiry').checkValidity()){setError('invalidLot');return}if(pantryLots.length>=60){setError('tooManyLots');return}pantryLots.push({ingredient,amount:amt,unit:names[ingredient].unit,expiresOn});$('pantry-amount').value='';invalidate();renderLots();review();$('pantry-ingredient').focus()};
$('clear-lot').onclick=()=>{$('pantry-amount').value='';setError();$('pantry-ingredient').focus()};
$('planner').addEventListener('input',e=>{if(['pantry-ingredient','pantry-amount','pantry-expiry'].includes(e.target.id)){setError();return}
 if(e.target.id.startsWith('recipe_')&&chosenRecipes().length>MAX_CANDIDATES){e.target.checked=false;invalidate();setError('catalogLimit');return}invalidate()});
function row(label,value){return append(el('div',null,'metric-row'),el('span',label),el('bdi',value))}
function panel(title){return append(el('section',null,'panel'),el('h2',title))}
function render(r,selection){
 document.querySelector('main').dataset.state='result';const result=$('result');result.replaceChildren();
 const hard=r.classification==='infeasible',unknown=r.classification==='not_computable';
 const heading={within_budget:phrase('الخطة في حدود الميزانية','Within budget'),over_budget:phrase('الميزانية مش كفاية للخطة المطلوبة','Budget too low for requested plan'),no_feasible_menu:phrase('مفيش قائمة وجبات تحقق الشروط','No menu meets constraints'),no_priced_plan:unknown?phrase('التكلفة مش قابلة للحساب بالبيانات دي','Cost not computable with current data'):phrase('مفيش طلب شراء يحقق الشروط','No checkout satisfies constraints'),search_limited:phrase('البحث مش مكتمل، مفيش أقل سعر مؤكد','Search incomplete; minimum unproven')}[r.status];
 const hero=el('section',null,'result-header '+(hard?'over':unknown?'unavailable':''));append(hero,el('h2',heading),el('strong',money(r.minimumFeasiblePiasters),'cost'),el('p',phrase('أقل تكلفة شراء مكتملة من العروض الخيالية الصالحة فقط','Lowest complete checkout among valid fictional offers')),el('small',phrase('تاريخ بيانات تجريبي: ','Fixture price date: ')+r.asOf+' · '+phrase('عدد الوجبات المطلوبة: ','Requested meals: ')+r.requestedSlots.length),el('small',phrase('الميزانية: ','Budget: ')+money(r.budgetPiasters)));
 if(r.status==='over_budget')hero.append(el('p',phrase('فرق الميزانية: ','Budget gap: ')+money(r.budgetGapPiasters)));
 hero.append(el('small',t(cityLabels[selection.city])+' · '+(selection.dataset==='expanded'?t('expandedMode'):t(storeLabels[selection.store]))));
 if(selection.dataset==='expanded'){hero.append(el('p',phrase('نطاق البحث: ','Search scope: ')+selection.recipeCount+phrase(' وصفة مختارة صراحة من 23 وجبة رئيسية. مفيش أسعار في الكتالوج؛ مش هنستخدم أسعار المثال الخيالي بدلها.',' recipes explicitly selected from 23 main meals. No catalog prices; initial fictional prices are not reused.')));hero.append(el('small',phrase('مفيش تنفيذ تلقائي لإعادة استخدام البقايا في الكتالوج الموسّع.','Expanded catalog has no automatic leftover reuse.')))}

 result.append(hero);
 if(r.status==='over_budget'){const p=panel(phrase('اختياراتك لو الميزانية مش كفاية','Your options when the budget is too low'));append(p,el('p',phrase('المطلوب '+money(r.budgetGapPiasters)+' زيادة علشان نفس الوجبات والشروط. مش هنقلل الوجبات أو نخفف الحساسية تلقائيًا.','Add '+money(r.budgetGapPiasters)+' to cover the same meals and restrictions. We never remove meals or relax allergies automatically.')));const min=el('button',phrase('استخدم أقل تكلفة كميزانية','Use minimum as budget'));min.type='button';min.onclick=()=>{$('budget').value=formatEgp(r.minimumFeasiblePiasters);invalidate();move(0)};const meals=el('button',phrase('راجع الوجبات المطلوبة','Review requested meals'));meals.type='button';meals.onclick=()=>move(1);const stock=el('button',phrase('راجع الموجود عندك','Review pantry'));stock.type='button';stock.onclick=()=>move(2);append(p,append(el('div',null,'result-actions'),min,meals,stock));result.append(p)}
 if(!r.best){const p=panel(phrase('محتاج تغييرات بإيدك','Changes require your choice'));append(p,el('p',phrase('مفيش تغيير تلقائي للوجبات أو الحساسية. راجع الأسعار والمخزون، أو اختار تعديل المعدات أو عدد الوجبات بنفسك.','No automatic change to meals or allergies. Verify prices and inventory, or explicitly change equipment or requested slots.')));if(r.diagnostics.missingSlots.length)p.append(el('p',phrase('وجبات من غير بديل مناسب: ','Slots with no eligible option: ')+r.diagnostics.missingSlots.map(x=>x.date+' '+meal(x.meal)).join('، ')));if(r.diagnostics.missingIngredients?.length)p.append(el('p',phrase('مكونات بدون عرض كافي: ','Ingredients without sufficient eligible offers: ')+r.diagnostics.missingIngredients.map(name).join('، ')));const reasons=Object.create(null);for(const o of r.diagnostics.unavailableOffers??[])reasons[o.reason]=(reasons[o.reason]||0)+1;const labels={incomplete_offer:phrase('عروض ناقصة','Incomplete offers'),stale_price:phrase('أسعار قديمة','Stale price'),expired_price:phrase('أسعار منتهية','Expired price'),future_price:phrase('تاريخ سعر مستقبلي','Future price'),unknown_stock:phrase('مخزون غير معروف','Unknown stock'),out_of_stock:phrase('نفد المخزون','Out of stock')};for(const [reason,count] of Object.entries(reasons))p.append(row(labels[reason]||reason,String(count)));
 const edit=el('button',phrase('راجع المدينة والمتجر','Review city and store'));edit.type='button';edit.onclick=()=>move(0);const meals=el('button',phrase('راجع الوجبات والشروط','Review meals and restrictions'));meals.type='button';meals.onclick=()=>move(1);append(p,append(el('div',null,'result-actions'),edit,meals));result.append(p);return}
 const best=r.best;if(unknown)result.append(el('div',phrase('دي نتيجة مرشحة بس، مش أقل تكلفة مثبتة.','Candidate only, not a proven minimum.'),'hint warning'));
 const plan=panel(phrase('خطة كل الوجبات المطلوبة','Complete requested meal plan'));plan.append(el('p',best.plan.length+' / '+r.requestedSlots.length+' '+phrase('وجبة','meals'),'muted'));
 let prev='';for(const x of best.plan){if(x.date!==prev){plan.append(el('h3',x.date,'plan-day'));prev=x.date}const left=append(el('div'),el('strong',name(x.recipe)),el('small',meal(x.meal)+' · '+x.servings+' '+phrase('حصة','servings')));if(x.reusedServings)left.append(el('span',x.reusedServings+' '+phrase('حصة من طبخة سابقة (افتراضي)','modeled reused servings'),'badge'));append(plan,append(el('div',null,'meal-row'),left,el('bdi',x.batches+' '+phrase('دفعة','batch'))))}
 result.append(plan);
 const compare=panel(phrase('مقارنة الشراء والتوصيل','Checkout comparison'));append(compare,row(phrase('متجر واحد لنفس الخطة','One store for this menu'),money(best.comparison.singlePiasters)),row(phrase('متجرين لنفس الخطة','Two stores for this menu'),money(best.comparison.twoStorePiasters)),el('p',phrase('— معناها مفيش خيار مكتمل ومتأكد من بياناته في التجربة، مش مجاني.','— means no complete verified option in this fixture, not zero cost.'),'muted'));result.append(compare);
 const basket=panel(phrase('القائمة اللي هتدفع تمنها كامل','Pay the full shopping basket'));
 if(!best.carts.length)basket.append(el('p',phrase('كل المكونات المطلوبة متغطية من الموجود.','All requirements covered by pantry.')));
 best.carts.forEach((c,i)=>{append(basket,append(el('div',null,'cart-title'),el('strong',phrase('متجر افتراضي ','Fictional store ')+(c.store==='fixture_a'?'A':'B')),el('bdi',money(c.totalPiasters))));
 c.lines.forEach(l=>{const info=append(el('div'),el('strong',name(l.ingredient)),el('small',phrase('محتاج ','Need ')+l.need+' '+unit(l.unit)+' · '+phrase('هتشتري ','Buy ')+l.packs+' × '+l.packAmount+' '+unit(l.unit)),el('small',phrase('زيادة في العبوة: ','Pack surplus: ')+l.unused+' '+unit(l.unit)));basket.append(append(el('div',null,'cart-row'),info,el('bdi',money(l.costPiasters))))});append(basket,row(phrase('قيمة المشتريات','Basket subtotal'),money(c.subtotalPiasters)),row(phrase('حد أدنى','Minimum order'),money(c.minimumPiasters)),row(phrase('توصيل','Delivery'),money(c.deliveryPiasters)));});result.append(basket);
 const pantry=panel(phrase('الموجود اللي اتخصم','Pantry deducted'));if(!best.pantryUsed.length)pantry.append(el('p',phrase('مفيش كميات اتخصمت','No pantry quantities used')));else for(const x of best.pantryUsed)pantry.append(row(name(x.ingredient),x.amount+' '+unit(x.unit)));result.append(pantry);
 if(r.alternatives.length){const alt=panel(phrase('بدائل تحقق نفس الشروط وعدد الوجبات','Alternatives meeting same constraints and slots'));r.alternatives.forEach(x=>{const p=append(el('div',null,'meal-row'),el('span',x.plan.map(y=>name(y.recipe)).join(' · ')),el('bdi',money(x.totalPiasters)));alt.append(p)});result.append(alt)}
 if(hard)result.append(el('div',phrase('ما غيرناش عدد الوجبات أو أي شرط. لو حابب غيّر الميزانية أو الاختيارات بإيدك وجرب تاني.','No meal slot or restriction was altered. Change the budget or options explicitly and recalculate.'),'hint warning'));
}
$('planner').onsubmit=e=>{e.preventDefault();if(step!==2)return;
 if(!validate(0)){move(0);setError('invalidBasic');return}if(!validate(1)){move(1);setError('noMeal');return}if($('pantry-amount').value){setError('pendingLot');$('pantry-amount').focus();return}
 try{last=solveMealBudget(read());lastSelection=prefs();changed=false;setError();render(last,lastSelection);$('result').focus()}catch(err){last=null;lastSelection=null;setError('invalidCalculation');renderPending()}
};
labels();renderPending();
