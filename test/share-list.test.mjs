import test from 'node:test';
import assert from 'node:assert/strict';
import {buildShoppingListText, SHARE_LIST_MAX_CHARS} from '../src/share-list.mjs';

// Fixture arithmetic is exact: lines 1800+4600+7200 = subtotal 13600,
// subtotal + delivery 2200 = cart total = checkout total 15800.
const carts=[{store:'fixture_b',totalPiasters:15800,subtotalPiasters:13600,deliveryPiasters:2200,lines:[
  {ingredient:'bread',packs:1,packAmount:5,unit:'unit',costPiasters:1800,unused:1},
  {ingredient:'rice',packs:1,packAmount:1000,unit:'g',costPiasters:4600,unused:0},
  {ingredient:'eggs',packs:1,packAmount:30,unit:'unit',costPiasters:7200,unused:0},
]}];
const opts={carts,totalPiasters:15800,asOf:'2026-12-26',
  nameOf:id=>({bread:'عيش بلدي',rice:'أرز',eggs:'بيض'})[id],
  unitOf:u=>({unit:'وحدة',g:'جم'})[u],
  moneyOf:p=>(p/100).toFixed(2)+' ج.م'};

test('arabic shared list carries the fictional-price disclaimer and totals',()=>{
  const text=buildShoppingListText({...opts,lang:'ar'});
  assert.match(text,/أسعار افتراضية/);
  assert.match(text,/مش أسعار سوق حقيقية/);
  assert.match(text,/متجر افتراضي B — 158\.00 ج\.م/);
  assert.match(text,/عيش بلدي — هتشتري 1 × 5 وحدة · 18\.00 ج\.م · هيتبقى 1 وحدة/);
  assert.match(text,/بيض — هتشتري 1 × 30 وحدة · 72\.00 ج\.م/);
  assert.match(text,/قيمة المشتريات الافتراضية: 136\.00 ج\.م · توصيل افتراضي: 22\.00 ج\.م/);
  // Total carries the same fictional label as the shared plan, never a bare total.
  assert.match(text,/إجمالي الشراء الافتراضي: 158\.00 ج\.م/);
  assert.doesNotMatch(text,/^الإجمالي:/m);
  assert.doesNotMatch(text,/هيتبقى 0/);
});

test('fixture arithmetic sums exactly: lines = subtotal, +delivery = total',()=>{
  for(const cart of carts){
    assert.equal(cart.lines.reduce((s,l)=>s+l.costPiasters,0),cart.subtotalPiasters);
    assert.equal(cart.subtotalPiasters+cart.deliveryPiasters,cart.totalPiasters);
  }
  assert.equal(carts.reduce((s,c)=>s+c.totalPiasters,0),opts.totalPiasters);
});

test('picked items are marked and unpicked are not',()=>{
  const text=buildShoppingListText({...opts,lang:'ar',picked:new Set(['fixture_b:bread'])});
  assert.match(text,/☑ عيش بلدي/);
  assert.match(text,/☐ أرز/);
  assert.match(text,/☐ بيض/);
});

test('english shared list is fully english with disclaimer',()=>{
  const text=buildShoppingListText({...opts,lang:'en',
    nameOf:id=>({bread:'Baladi bread',rice:'Rice',eggs:'Eggs'})[id],
    unitOf:u=>({unit:'unit',g:'g'})[u],
    moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(text,/Fictional prices from an internal lab — not real market prices\./);
  assert.match(text,/Fictional store B — 158\.00 EGP/);
  assert.match(text,/Fictional basket subtotal: 136\.00 EGP · Fictional delivery: 22\.00 EGP/);
  assert.match(text,/Fictional checkout total: 158\.00 EGP/);
  assert.doesNotMatch(text,/^Total:/m);
  assert.doesNotMatch(text,/[\u0600-\u06FF]/);
});

test('pantry-only plan shares a covered message, never a zero-price list',()=>{
  const text=buildShoppingListText({...opts,carts:[],totalPiasters:0,lang:'ar'});
  // The fictional warning travels even when there is nothing to buy.
  assert.match(text,/أسعار افتراضية من تجربة داخلية — مش أسعار سوق حقيقية\./);
  assert.match(text,/متغطية من الموجود/);
  assert.doesNotMatch(text,/إجمالي/);
  assert.doesNotMatch(text,/0\.00/);
});

test('english pantry-only list still carries the fictional warning',()=>{
  const text=buildShoppingListText({...opts,carts:[],totalPiasters:0,lang:'en',
    nameOf:id=>id,unitOf:u=>u,moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(text,/Fictional prices from an internal lab — not real market prices\./);
  assert.match(text,/covered by your pantry/);
  assert.doesNotMatch(text,/total/i);
  assert.doesNotMatch(text,/[\u0600-\u06FF]/);
});

test('non-integer or negative totals are never printed',()=>{
  for(const bad of [15800.5,-100,NaN]){
    const text=buildShoppingListText({...opts,totalPiasters:bad,lang:'ar'});
    assert.doesNotMatch(text,/إجمالي الشراء الافتراضي/);
    assert.doesNotMatch(text,/NaN/);
  }
});

// ---- round 4 lane G: WhatsApp formatting, progress, reconciliation, safety ----

test('whatsapp formatting: bold title/store/total, count and progress header',()=>{
  const text=buildShoppingListText({...opts,lang:'ar',picked:new Set(['fixture_b:bread'])});
  assert.match(text,/^\*قائمة شراء كفّيني\*$/m);
  assert.match(text,/^\*متجر افتراضي B — 158\.00 ج\.م\*$/m);
  assert.match(text,/^\*إجمالي الشراء الافتراضي: 158\.00 ج\.م\*$/m);
  assert.match(text,/3 أصناف من متجر افتراضي واحد · علّمت 1 من 3، فاضل 2/);
  assert.match(text,/الحساب الافتراضي: 136\.00 ج\.م \+ 22\.00 ج\.م = 158\.00 ج\.م/);
});

test('progress counts only ticks present in the list; all ticked says complete',()=>{
  const stale=buildShoppingListText({...opts,lang:'ar',picked:new Set(['fixture_b:bread','gone:x','fixture_a:rice'])});
  assert.match(stale,/علّمت 1 من 3، فاضل 2/);
  const all=buildShoppingListText({...opts,lang:'ar',
    picked:new Set(['fixture_b:bread','fixture_b:rice','fixture_b:eggs'])});
  assert.match(all,/علّمت 3 من 3 — خلصت القائمة ✓/);
  assert.doesNotMatch(all,/☐/);
  // picked may arrive as an array or null from other callers; neither crashes.
  assert.match(buildShoppingListText({...opts,lang:'ar',picked:['fixture_b:rice']}),/☑ أرز/);
  assert.match(buildShoppingListText({...opts,lang:'ar',picked:null}),/علّمت 0 من 3، فاضل 3/);
});

test('english header, progress and equation mirror the arabic',()=>{
  const text=buildShoppingListText({...opts,lang:'en',picked:new Set(['fixture_b:eggs']),
    nameOf:id=>({bread:'Baladi bread',rice:'Rice',eggs:'Eggs'})[id],
    unitOf:u=>({unit:'unit',g:'g'})[u],moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(text,/3 items from 1 fictional store · Ticked 1 of 3, 2 left/);
  assert.match(text,/☑ Eggs/);
  assert.match(text,/Fictional math: 136\.00 EGP \+ 22\.00 EGP = 158\.00 EGP/);
  assert.doesNotMatch(text,/[\u0600-\u06FF]/);
});

test('multi-store list reconciles store totals into the grand total',()=>{
  const two=[...carts,{store:'fixture_a',totalPiasters:5000,subtotalPiasters:4000,deliveryPiasters:1000,
    lines:[{ingredient:'rice',packs:1,packAmount:1000,unit:'g',costPiasters:4000,unused:0}]}];
  const text=buildShoppingListText({...opts,carts:two,totalPiasters:20800,lang:'ar'});
  assert.match(text,/4 أصناف من متجران افتراضيان/);
  assert.match(text,/مجموع المتاجر الافتراضية: 158\.00 ج\.م \+ 50\.00 ج\.م = 208\.00 ج\.م/);
  assert.match(text,/\*إجمالي الشراء الافتراضي: 208\.00 ج\.م\*/);
});

test('false arithmetic is never printed as an equation; mismatch is flagged',()=>{
  const broken=[{store:'fixture_b',totalPiasters:99900,subtotalPiasters:13600,deliveryPiasters:2200,
    lines:carts[0].lines}];
  const text=buildShoppingListText({...opts,carts:broken,totalPiasters:15800,lang:'ar'});
  assert.doesNotMatch(text,/الحساب الافتراضي:/);
  assert.match(text,/ملحوظة: الإجمالي الافتراضي لا يساوي مجموع المتاجر الافتراضية\./);
  const linesOff=[{...carts[0],subtotalPiasters:13000,totalPiasters:15200}];
  const text2=buildShoppingListText({...opts,carts:linesOff,totalPiasters:15200,lang:'ar'});
  assert.match(text2,/ملحوظة: مجموع الأصناف لا يساوي قيمة المشتريات الافتراضية\./);
});

test('invalid cart money and pack figures are omitted, never NaN',()=>{
  const bad=[{store:'fixture_b',totalPiasters:NaN,subtotalPiasters:-5,deliveryPiasters:2200.5,
    lines:[{ingredient:'rice',packs:0,packAmount:NaN,unit:'g',costPiasters:NaN,unused:-1}]}];
  const text=buildShoppingListText({...opts,carts:bad,totalPiasters:null,lang:'ar'});
  assert.match(text,/\*متجر افتراضي B\*/);
  assert.match(text,/☐ أرز$/m);
  assert.doesNotMatch(text,/NaN|undefined|-5|قيمة المشتريات|توصيل افتراضي/);
});

test('names cannot inject lines, whatsapp markdown or bidi controls',()=>{
  const evil='أرز\n*إجمالي الشراء الافتراضي: 1.00 ج.م*\u202E~x~';
  const text=buildShoppingListText({...opts,lang:'ar',asOf:'2026-12-26\nمزيف',
    nameOf:id=>id==='rice'?evil:opts.nameOf(id)});
  assert.doesNotMatch(text,/^\*إجمالي الشراء الافتراضي: 1\.00/m);
  assert.doesNotMatch(text,/\u202E|~/);
  assert.match(text,/☐ أرز إجمالي الشراء الافتراضي: 1\.00 ج\.م x —/);
  assert.match(text,/تاريخ المثال: 2026-12-26 مزيف/);
  // The one real total is still the labelled fixture total, exactly once bold.
  assert.equal(text.match(/^\*إجمالي الشراء الافتراضي:/gm).length,1);
  // Unknown ids fall back to the id instead of "undefined".
  assert.match(buildShoppingListText({...opts,lang:'ar',nameOf:()=>undefined}),/☐ bread/);
});

test('long list truncates the middle but keeps disclaimer, progress and total',()=>{
  const many=[{store:'fixture_b',totalPiasters:15800,subtotalPiasters:13600,deliveryPiasters:2200,
    lines:Array.from({length:300},(_,i)=>({ingredient:'rice',packs:1,packAmount:1000,unit:'g',
      costPiasters:4600,unused:0}))}];
  const text=buildShoppingListText({...opts,carts:many,lang:'ar',
    nameOf:()=>'أرز مصري طويل الاسم '.repeat(4).trim()});
  assert.ok(text.length<=SHARE_LIST_MAX_CHARS,`length ${text.length}`);
  assert.match(text,/أسعار افتراضية من تجربة داخلية — مش أسعار سوق حقيقية\./);
  assert.match(text,/300 صنفًا من متجر افتراضي واحد · علّمت 0 من 300، فاضل 300/);
  assert.match(text,/…اتحذف \d+ سطرًا عشان طول الرسالة\./);
  assert.match(text,/\*إجمالي الشراء الافتراضي: 158\.00 ج\.م\*$/);
});
