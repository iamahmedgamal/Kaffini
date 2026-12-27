import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
const ctx=await browser.newContext({viewport:{width:320,height:820}}),page=await ctx.newPage(),errors=[],offsite=[];
const root=process.env.QA_URL||'http://127.0.0.1:4290',out=process.env.QA_OUTPUT||'evidence';
await fs.mkdir(out,{recursive:true});page.on('pageerror',()=>errors.push('pageerror'));page.on('request',r=>{if(!r.url().startsWith(root+'/')&&!r.url().startsWith('data:'))offsite.push(r.url())});
const b=n=>page.getByRole('button',{name:n,exact:true}), shot=n=>page.screenshot({path:out+'/'+n+'.png',fullPage:true});
const check=id=>page.locator('#recipe_'+id), count=()=>page.locator('#catalog-rows input:checked').count();
async function fit(){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))}
async function next(){await b('Next').press('Enter')}
async function current(n){assert.equal(await page.locator('[aria-current=step]').getAttribute('data-step'),String(n))}
async function err(txt){await page.getByRole('alert').getByText(txt,{exact:true}).waitFor()}
try{
 await page.goto(root+'/web/');await b('English').click();await next();await current(1);
 await page.getByLabel('Recipe scope for planning').selectOption('expanded');assert.equal(await page.locator('.recipe-choice').count(),158);assert.equal(await count(),0);assert.equal(await check('milk_rice_pudding').isDisabled(),true);assert.equal(await check('chicken_rice_onepot').isDisabled(),true);
 await page.getByText('Light dish, not a full meal',{exact:true}).waitFor();await next();await err('Select at least one recipe from the expanded catalog.');
 await check('cheese_cucumber').check();await next();await err('Some requested slots lack an eligible selected recipe. Add a recipe or explicitly edit meal slots.');
 assert.equal(await page.locator('#slot-options input:checked').count(),4);
 await check('cheese_cucumber').uncheck();await check('shakshuka_pan').check();await page.locator('#allergy_sesame').check();assert.equal(await check('shakshuka_pan').isChecked(),true);await page.locator('#recipe_reason_shakshuka_pan').getByText('Unknown allergen label:',{exact:false}).waitFor();assert.equal(await check('fava_tahini').isDisabled(),true);await next();await err('Some selected recipes no longer meet your restrictions. Review the reason and remove them yourself.');await check('shakshuka_pan').uncheck();await page.locator('#allergy_sesame').uncheck();
 await fit();await shot('catalog-en-mobile-criteria');
 await page.locator('#food_thermometer').check();assert.equal(await check('chicken_rice_onepot').isEnabled(),true);await check('chicken_rice_onepot').check();await page.locator('#food_thermometer').uncheck();assert.equal(await check('chicken_rice_onepot').isChecked(),true);await page.locator('#recipe_reason_chicken_rice_onepot').getByText('Requires: Food thermometer',{exact:true}).waitFor();await check('chicken_rice_onepot').uncheck();await page.locator('#food_thermometer').check();await page.locator('#oven').check();
 const ids=await page.locator('#catalog-rows input:not([disabled])').evaluateAll(es=>es.map(e=>e.value));assert.equal(ids.length,150);for(const id of ids.slice(0,12))await check(id).check();assert.equal(await count(),12);await check(ids[12]).click();await err('Maximum 12 selected recipes. Remove a recipe yourself before adding another.');assert.equal(await count(),12);assert.equal(await check(ids[12]).isChecked(),false);
 await page.setViewportSize({width:1440,height:960});await fit();await shot('catalog-en-desktop-explicit-limit');
 for(const id of ids.slice(0,12))await check(id).uncheck();
 await check('fava_lemon_plate').check();await check('lentil_rice_onions').check();await next();await current(2);assert.ok((await page.locator('#review-summary').innerText()).includes('2 / 12'));await b('Calculate plan').press('Enter');await page.getByRole('heading',{name:'Cost not computable with current data'}).waitFor();assert.equal(await page.locator('.cost').innerText(),'—');assert.equal(await page.locator('.cart-row').count(),0);assert.match(await page.locator('.ledger-facts>div').last().innerText(),/Requested meals\s+4/);assert.ok((await page.locator('#result').innerText()).includes('2 recipes explicitly selected from 150 main meals'));assert.ok((await page.locator('#result').innerText()).includes('initial fictional prices are not reused'));
 await fit();await shot('catalog-en-unpriced-result-desktop');await b('العربية').click();await page.getByRole('heading',{name:'التكلفة مش قابلة للحساب بالبيانات دي'}).waitFor();await page.setViewportSize({width:320,height:820});await fit();assert.equal(await page.locator('html').getAttribute('dir'),'rtl');assert.ok((await page.locator('#result').innerText()).includes('2 وصفة مختارة صراحة من 150'));await shot('catalog-ar-unpriced-result-320');
 assert.deepEqual(errors,[]);assert.deepEqual(offsite,[]);console.log('PASS actual 158 visible, main/light distinction, explicit 12 cap, missing slot, selected ineligible retained, unknown and known allergen/thermometer checks, AR/EN 320/1440 unpriced catalog no synthetic substitution or external traffic');
}finally{await browser.close()}
