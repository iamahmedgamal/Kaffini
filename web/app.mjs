import {solveMealBudget,egpToPiasters,formatEgp} from '../src/engine.mjs';
import {demoInput,INGREDIENTS,RECIPES} from '../src/fixtures.mjs';
const $=id=>document.getElementById(id);
const dict={
 brand:['كفّيني','Kaffini'],
 lab:['تجربة داخلية · أسعار ومخزون خياليين','Internal lab · fictional prices and inventory'],
 title:['خطّة أكل على قد الميزانية','Meal plan within a budget'],
 subtitle:['احسب اللي هتدفعه فعلًا في الكاشير، مش سعر الكمية المستخدمة بس.','Calculate the full checkout cost, not a prorated ingredient estimate.'],
 household:['البيت والميزانية','Household & budget'],people:['عدد الأشخاص','People'],budget:['الميزانية بالجنيه','Budget (EGP)'],
 slots:['الوجبات المطلوبة','Requested meals'],allSlots:['مش هنقلل عدد الوجبات من غير اختيارك.','We never silently remove requested meals.'],equipment:['المتاح في المطبخ','Equipment'],exclusions:['حاجات مش مناسبة','Exclusions'],unknownAllergy:['مع أي حساسية، هنستبعد المكونات اللي معلوماتها ناقصة. دي تجربة خيالية، مش ضمان سلامة غذائية.','Any declared allergy excludes ingredients with unknown labels. This fictional lab is not a food-safety guarantee.'],
 dislike:['مكوّن مش بتحبه','Disliked ingredient'],pantry:['الموجود عندك','Pantry'],pantryHelp:['أدخل الموجود اللي متأكد من كميته وصلاحيته؛ الحساب بيخصمه مرة واحدة.','Enter only pantry amounts and dates you have verified; each amount is subtracted once.'],
 rice:['أرز (جرام)','Rice (g)'],oil:['زيت (مل)','Oil (ml)'],expiry:['صالح لحد (تاريخ افتراضي)','Usable through (fixture date)'],checkout:['طريقة الشراء','Checkout'],split:['قارن شراء من متجرين، لو كل الحاجة متاحة','Compare two stores only if every item is covered'],missing:['اختبر عدم وجود أسعار ومخزون موثّق','Test missing verified prices and stock'],
 calculate:['احسب الخطة','Calculate plan'],footer:['مفيش اتصال بمتاجر أو شراء أو أسعار حقيقية. الوصفات أمثلة أصلية افتراضية، ومش خطة غذائية متوازنة أو نصيحة صحية.','No store connection, purchases or real prices. Original fictional meal fixtures; not a balanced nutrition plan or health advice.']
};
let lang='ar',last=null;const phrase=(a,b)=>lang==='ar'?a:b,t=k=>phrase(...dict[k]);const names=Object.fromEntries([...INGREDIENTS,...RECIPES].map(x=>[x.id,x]));
const name=id=>names[id]?phrase(names[id].ar,names[id].en):id;
const unit=u=>({g:phrase('جم','g'),ml:phrase('مل','ml'),unit:phrase('وحدة','unit')}[u]||u);
const meal=m=>({breakfast:phrase('فطار','Breakfast'),lunch:phrase('غدا','Lunch'),dinner:phrase('عشا','Dinner')}[m]);
const money=n=>n==null?'—':formatEgp(n)+' '+phrase('ج.م','EGP');const snap='2026-12-26';
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
function append(parent,...children){for(const child of children)parent.append(child);return parent}
function check(id,ar,en,checked){const label=el('label',null,'check'),input=el('input');input.type='checkbox';input.id=id;input.checked=checked;const s=el('span');s.dataset.ar=ar;s.dataset.en=en;append(label,input,s);return label}
function labels(){document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';$('lang').textContent=lang==='ar'?'English':'العربية';document.querySelectorAll('[data-i18n]').forEach(e=>e.textContent=t(e.dataset.i18n));document.querySelectorAll('[data-ar]').forEach(e=>e.textContent=e.dataset[lang]);for(const o of $('dislike').options)o.text=name(o.value)||phrase('ولا حاجة','None');$('dislike').options[0].text=phrase('ولا حاجة','None')}
for(const [i,date] of ['2026-12-26','2026-12-27'].entries()){const group=el('div',null,'slot-day');const hd=el('strong',date);const row=el('div');for(const m of ['breakfast','lunch','dinner']){const l=check('slot_'+i+'_'+m,({breakfast:'فطار',lunch:'غدا',dinner:'عشا'})[m],({breakfast:'Breakfast',lunch:'Lunch',dinner:'Dinner'})[m],m!=='dinner');row.append(l)}append(group,hd,row);$('slot-options').append(group)}
for(const [id,ar,en,on] of [['stove','بوتاجاز / عين نار','Stovetop',true],['oven','فرن','Oven',false],['fridge','تلاجة (إعادة استخدام افتراضية)','Fridge (modeled reuse)',true]])$('equipment-options').append(check(id,ar,en,on));
for(const [id,ar,en] of [['milk','حليب ومنتجاته','Milk'],['egg','بيض','Egg'],['wheat','قمح','Wheat'],['gluten','جلوتين','Gluten']])$('allergy-options').append(check('allergy_'+id,ar,en,false));
for(const id of ['',...INGREDIENTS.map(x=>x.id)]){const opt=el('option');opt.value=id;$('dislike').append(opt)}
$('lang').onclick=()=>{lang=lang==='ar'?'en':'ar';labels();if(last)render(last)};
function read(){const slots=[];for(const [i,date] of ['2026-12-26','2026-12-27'].entries())for(const m of ['breakfast','lunch','dinner'])if($('slot_'+i+'_'+m).checked)slots.push({date,meal:m});
 const pantry=[];for(const [key,unit] of [['rice','g'],['oil','ml']])if(Number($(key).value)>0)pantry.push({ingredient:key,amount:Number($(key).value),unit,expiresOn:$('expiry').value});
 const model=demoInput({people:Number($('people').value),budgetPiasters:egpToPiasters(Number($('budget').value)),slots,equipment:['stove','oven','fridge'].filter(x=>$(x).checked),allergies:['milk','egg','wheat','gluten'].filter(x=>$('allergy_'+x).checked),dislikes:$('dislike').value?[$('dislike').value]:[],pantry,allowTwoStores:$('split').checked});
 if($('missing').checked)model.stores.forEach(s=>{s.offers.forEach(x=>{x.pricePiasters=null;x.stockPacks=null})});
 return model;
}
function row(label,value){return append(el('div',null,'metric-row'),el('span',label),el('bdi',value))}
function panel(title){return append(el('section',null,'panel'),el('h2',title))}
function render(r){
 const result=$('result');result.replaceChildren();
 const hard=r.classification==='infeasible',unknown=r.classification==='not_computable';
 const heading={within_budget:phrase('الخطة في حدود الميزانية','Within budget'),over_budget:phrase('الميزانية مش كفاية للخطة المطلوبة','Budget too low for requested plan'),no_feasible_menu:phrase('مفيش قائمة وجبات تحقق الشروط','No menu meets constraints'),no_priced_plan:unknown?phrase('التكلفة مش قابلة للحساب بالبيانات دي','Cost not computable with current data'):phrase('مفيش طلب شراء يحقق الشروط','No checkout satisfies constraints'),search_limited:phrase('البحث مش مكتمل، مفيش أقل سعر مؤكد','Search incomplete; minimum unproven')}[r.status];
 const hero=el('section',null,'result-header '+(hard?'over':unknown?'unavailable':''));append(hero,el('h2',heading),el('strong',money(r.minimumFeasiblePiasters),'cost'),el('p',phrase('أقل تكلفة شراء مكتملة من العروض الخيالية الصالحة فقط','Lowest complete checkout among valid fictional offers')),el('small',phrase('تاريخ بيانات تجريبي: ','Fixture price date: ')+r.asOf+' · '+phrase('عدد الوجبات المطلوبة: ','Requested meals: ')+r.requestedSlots.length),el('small',phrase('الميزانية: ','Budget: ')+money(r.budgetPiasters)));
 if(r.status==='over_budget')hero.append(el('p',phrase('فرق الميزانية: ','Budget gap: ')+money(r.budgetGapPiasters)));
 result.append(hero);
 if(!r.best){const p=panel(phrase('محتاج تغييرات بإيدك','Changes require your choice'));append(p,el('p',phrase('مفيش تغيير تلقائي للوجبات أو الحساسية. راجع الأسعار والمخزون، أو اختار تعديل المعدات أو عدد الوجبات بنفسك.','No automatic change to meals or allergies. Verify prices and inventory, or explicitly change equipment or requested slots.')));if(r.diagnostics.missingSlots.length)p.append(el('p',phrase('وجبات من غير بديل مناسب: ','Slots with no eligible option: ')+r.diagnostics.missingSlots.map(x=>x.date+' '+meal(x.meal)).join('، ')));if(r.diagnostics.missingIngredients?.length)p.append(el('p',phrase('مكونات بدون عرض كافي: ','Ingredients without sufficient eligible offers: ')+r.diagnostics.missingIngredients.map(name).join('، ')));result.append(p);return}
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
$('planner').onsubmit=e=>{e.preventDefault();try{last=solveMealBudget(read());render(last)}catch(err){last=null;$('result').replaceChildren(el('p',phrase('راجع البيانات، لازم تختار وجبة واحدة على الأقل وتدخل أرقام وتاريخ صالحين.','Check inputs: choose at least one meal, valid amounts and a valid date.'),'hint warning'))}};
labels();$('planner').requestSubmit();
