import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
const root=process.env.QA_URL||'http://127.0.0.1:4297';
const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',timezoneId:'Africa/Cairo'});
const page=await context.newPage(),errors=[];
page.on('pageerror',e=>errors.push(String(e)));
// No external access; only the already shipped dated fallback observations.
await context.route('**/*',r=>r.request().url().startsWith(root+'/')||r.request().url().startsWith('data:')?r.continue():r.abort());
try{
 await page.clock.install({time:new Date('2026-12-28T12:00:00+02:00')});
 await page.goto(root+'/web/');
 await page.locator('#api-status[data-state=fallback]').waitFor();
 await page.locator('[data-screen-btn=plan]').click();
 await page.locator('#budget').fill('300');
 await page.locator('#next1').click();await page.locator('#next2').click();
 await page.locator('#next2').click();await page.locator('#next2').click();
 await page.locator('#planner button[type=submit]').click();await page.waitForSelector('#result .cost');
 const cost=await page.locator('#result .cost').innerText();
 await page.locator('[data-screen-btn=shopping]').click();
 const panel=page.locator('.extracted-ledger');
 await panel.waitFor();
 assert.match(await panel.innerText(),/تاريخ تقييم المراجع/);
 const linesBefore=await page.locator('.cart-row').count();
 assert.ok(linesBefore>0);
 const blocks=()=>page.locator('.cart-row .extracted-price');
 const coverage=async()=>{
  const values=await panel.locator('.metric-row bdi').allTextContents();
  return values.map(s=>s.match(/[0-9]+/g).map(Number));
 };
 const [recent,old,missing]=await coverage();
 assert.equal(recent[1],linesBefore);assert.equal(recent[0]+old[0]+missing[0],linesBefore);
 assert.ok(recent[0]>0);
 assert.equal(await blocks().count(),linesBefore);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 // A later viewing date uses current clock, not the original plan day.
 await page.clock.setSystemTime(new Date('2027-06-01T12:00:00+03:00'));
 await page.locator('#settings-toggle').click();
 await page.locator('#lang').click();
 await page.locator('#settings-back').click();
 await page.locator('[data-screen-btn=shopping]').click();
 assert.match(await panel.innerText(),/Items with recent observations/);
 const [later,stale,missingLater]=await coverage();
 assert.deepEqual(later,[0,linesBefore]);
 assert.equal(stale[0],recent[0]+old[0]);
 assert.equal(missingLater[0],missing[0]);
 assert.equal(await page.locator('.extracted-price.stale').count(),stale[0]);
 assert.equal(await page.locator('.extracted-price.stale summary').first().innerText(),'Old price references only');
 assert.equal((await page.locator('#result .cost').innerText()).match(/[0-9.,]+/)[0],cost.match(/[0-9.,]+/)[0]);
 await page.setViewportSize({width:320,height:820});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.deepEqual(errors,[]);
 console.log('PASS Arabic 390px, English 320px, recent/stale/missing partition, clock advance, same original trial cost, no browser errors or external requests.');
}finally{await browser.close()}
