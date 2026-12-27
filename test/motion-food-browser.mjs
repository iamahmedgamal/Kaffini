import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.QA_URL||'http://127.0.0.1:4293',out=process.env.QA_OUTPUT||'evidence';
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
const ctx=await browser.newContext({viewport:{width:390,height:844},colorScheme:'light',serviceWorkers:'block'}),p=await ctx.newPage(),errors=[];
p.on('pageerror',e=>errors.push(String(e)));
await ctx.route('**/*',r=>r.request().url().startsWith(root+'/')||r.request().url().startsWith('data:')?r.continue():r.abort());
const nav=k=>p.locator('[data-screen-btn='+k+']'),shot=async n=>{await p.waitForTimeout(190);return p.screenshot({path:out+'/'+n+'.png'})},fit=()=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
try{
 await p.goto(root+'/web/');
 await nav('plan').click();await p.locator('#budget').fill('1800');
 await p.locator('#next1').click();await p.locator('#duration-days').selectOption('7');await p.locator('#fill-meals').click();
 await p.locator('#next2').click();await p.locator('#next2').click();
 await p.locator('#suggest-week').click();await p.waitForFunction(()=>document.querySelector('#suggest-status').textContent.trim().length>0);
 const suggestion=await p.locator('#suggest-status').textContent();assert.ok(suggestion);assert.equal(await p.locator('#suggest-again').isVisible(),true);
 await p.locator('#suggest-again').click();await p.waitForFunction(()=>document.querySelector('#suggest-status').classList.contains('suggest-updated'));
 const reroll=await p.locator('#suggest-status').textContent();assert.ok(reroll);await p.locator('#suggest-status').scrollIntoViewIfNeeded();await shot('suggestion-reroll-ar-390');
 await p.locator('#next2').click();await p.locator('#planner button[type=submit]').click();await p.waitForSelector('#result .cost',{timeout:30000});
 const cost=await p.locator('#result .cost').innerText();assert.match(cost,/491[.,]00/);
 const days=p.locator('.week-day-button');assert.equal(await days.count(),7);
 await days.nth(3).click();assert.equal(await days.nth(3).getAttribute('aria-pressed'),'true');assert.equal(await p.locator('.plan-day-section:visible').count(),1);
 await days.nth(6).click();assert.equal(await days.nth(6).getAttribute('aria-pressed'),'true');assert.equal(await p.locator('#week-view-toggle svg').count(),1);assert.equal(await p.locator('#week-view-toggle svg').getAttribute('aria-hidden'),'true');await p.locator('.week-day-strip').scrollIntoViewIfNeeded();await shot('calendar-day-seven-ar-390');
 await p.locator('#week-view-toggle').click();assert.equal(await p.locator('.plan-day-section:visible').count(),7);await p.locator('#week-view-toggle').click();assert.equal(await p.locator('.plan-day-section:visible').count(),1);
 await nav('shopping').click();const photo=p.locator('.purchase-photo').first();await photo.scrollIntoViewIfNeeded();await p.waitForFunction(el=>el.complete&&el.naturalWidth>0&&el.dataset.photoState==='ready',await photo.elementHandle());
 await p.locator('.cart-row').first().scrollIntoViewIfNeeded();await shot('shopping-photos-ar-390');
 const tick=p.locator('.cart-row .pickup input').first();await tick.check();assert.ok(await tick.isChecked());assert.ok(await tick.locator('xpath=ancestor::div[contains(@class,"cart-row")]').evaluate(e=>e.classList.contains('picked')));await shot('shopping-picked-ar-390');
 assert.equal(await p.locator('.receipt-total strong').innerText(),cost);
 await p.emulateMedia({reducedMotion:'reduce'});assert.equal(await photo.evaluate(e=>getComputedStyle(e).animationName),'none');assert.equal(await p.locator('.cart-row').first().evaluate(e=>getComputedStyle(e).transitionDuration),'0s');
 await p.setViewportSize({width:320,height:820});assert.ok(await fit());await shot('shopping-reduced-ar-320');
 await p.setViewportSize({width:390,height:844});await nav('recipes').click();await p.locator('#dataset').selectOption('expanded');
 for(const id of ['shakshuka_pan','chickpea_tahini_bread']){const choice=p.locator('#recipe_'+id).locator('..');const img=choice.locator('img');await p.locator('#catalog-search').fill(id==='shakshuka_pan'?'شكشوكة بالطماطم':'حمص بالطحينة');await choice.scrollIntoViewIfNeeded();await p.waitForFunction(el=>el.complete&&el.naturalWidth>0,await img.elementHandle());assert.equal(await img.getAttribute('aria-hidden'),'true');await shot(id+'-ar-390')}
 const missing=await ctx.newPage();await missing.route('**/meal-shakshuka.webp',r=>r.abort());await missing.goto(root+'/web/');await missing.locator('[data-screen-btn=recipes]').click();await missing.locator('#dataset').selectOption('expanded');await missing.locator('#catalog-search').fill('شكشوكة بالطماطم');const failed=missing.locator('#recipe_shakshuka_pan').locator('..');await failed.scrollIntoViewIfNeeded();await missing.waitForFunction(()=>document.querySelector('#recipe_shakshuka_pan').closest('label').querySelector('img').dataset.photoState==='failed');assert.equal(await failed.locator('img').isVisible(),false);assert.equal(await failed.locator('.photo-caption').count(),0);await missing.close();
 assert.deepEqual(errors,[]);
 console.log('PASS actual seven-day fictional 491 EGP unchanged, day selection/all-week return, SVG calendar, ingredient image loads, checked row state, reduced-motion 0s, 320 RTL fit, two new licensed dish images, suggestion/reroll UI and zero page errors. No external network.');
}finally{await browser.close()}
