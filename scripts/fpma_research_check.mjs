#!/usr/bin/env node
// Explicit opt-in private research probe. Never writes a repository dataset,
// price-book, Worker, scheduler or checkout input. No login or API key.
import { FPMA, inspectFpmaCatalog, assessFpmaResearchCatalog } from '../src/fpma-reference.mjs';
const args=process.argv.slice(2);
if(!args.includes('--research-only') || args.some(a=>!['--research-only','--include-private-values'].includes(a))){
 console.error('Usage: node scripts/fpma_research_check.mjs --research-only [--include-private-values]');
 process.exit(2);
}
async function read(url){
 const origin=new URL(url);
 if(origin.origin!=='https://fpma.fao.org')throw new Error('unexpected_origin');
 const response=await fetch(url,{method:'GET',redirect:'error',headers:{Accept:'application/json','User-Agent':'KaffiniResearch/1.0'},signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw new Error(`http_${response.status}`);
 if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('non_json');
 const text=await response.text();
 if(Buffer.byteLength(text)>1024*1024)throw new Error('response_too_large');
 return JSON.parse(text);
}
try{
 const catalog=await read(FPMA.catalogUrl);
 const entries=inspectFpmaCatalog(catalog);
 const latest=entries.map(e=>e.month).sort().at(-1);
 const valuesByUuid={}, skipped=[];
 // Latest common-month observations only. No retries; strictly bounded 13/16
 // requests as of 2026-12. Historical months from other series are recorded
 // only as coverage gaps, never substituted or fetched pretending "today".
 for(const item of entries){
  if(item.month!==latest){skipped.push({commodity:item.commodity,month:item.month,status:'older_series_not_fetched'});continue;}
  try{valuesByUuid[item.uuid]=await read(FPMA.valuesBase+item.uuid+'/');}
  catch(e){skipped.push({commodity:item.commodity,month:item.month,status:'request_failed',reason:e.message});}
 }
 const asOf=new Date().toISOString().slice(0,10);
 const result=assessFpmaResearchCatalog({catalog,valuesByUuid,asOf});
 let rows=result.rows.map(({commodity,commodityVariant,unit,observationMonth,freshness,ageDaysSinceMonthEnd,valuePiasters})=>{
  const row={commodity,commodityVariant,unit,observationMonth,freshness,ageDaysSinceMonthEnd};
  if(args.includes('--include-private-values'))row.privateResearchValuePiasters=valuePiasters;
  return row;
 });
 console.log(JSON.stringify({status:result.status,rightsStatus:result.rightsStatus,asOf,latestMonth:latest.slice(0,7),series:entries.length,verified:rows.length,rows,skipped,issues:result.issues,checkoutEligible:false,plannerEligible:false},null,2));
}catch(e){
 console.error(JSON.stringify({status:'research_probe_failed',reason:e.message,checkoutEligible:false,plannerEligible:false}));
 process.exit(1);
}
