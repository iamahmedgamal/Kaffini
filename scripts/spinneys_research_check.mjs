// Explicit one-shot research-only read. No API endpoints, retries, persistence or scheduler.
import {SPINNEYS_PRODUCTS,parseSpinneysPublicReference,assertReviewedSpinneysRobots} from '../src/spinneys-reference.mjs';
if(process.argv.slice(2).join(' ')!=='--research-only'){
 console.error('Use --research-only to inspect exactly 8 public product pages. No checkout or planner eligibility.');
 process.exit(2);
}
// Refuse to perform product GETs if the reviewed robots policy changes.
try {
 const response=await fetch('https://www.spinneys-egypt.com/robots.txt',{redirect:'error',signal:AbortSignal.timeout(10000),headers:{'user-agent':'Kaffini source-research (single public GET; no login)'}});
 if(response.status!==200)throw Error('robots_not_available');
 const chunks=[];let size=0;for await(const part of response.body){size+=part.byteLength;if(size>4096)throw Error('robots_body_too_large');chunks.push(Buffer.from(part))}
 assertReviewedSpinneysRobots(Buffer.concat(chunks).toString('utf8'));
}catch(e){console.error(JSON.stringify({status:'blocked',error:e.code??e.message,attempted:0,noDataPersisted:true}));process.exit(1)}
const result=[];
for(const d of SPINNEYS_PRODUCTS){
 try{
  const response=await fetch(d.url,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{'user-agent':'Kaffini source-research (single public GET; no login)','accept':'text/html'}});
  if(response.status!==200||!response.headers.get('content-type')?.includes('text/html'))throw Error('not_public_product_html');
  // Stream with a hard byte ceiling instead of unbounded download.
  let size=0;const chunks=[];
  for await(const part of response.body){size+=part.byteLength;if(size>1500000)throw Error('public_body_too_large');chunks.push(Buffer.from(part));}
  const parsed=parseSpinneysPublicReference({id:d.id,html:Buffer.concat(chunks).toString('utf8'),responseUrl:response.url,httpStatus:response.status,httpDate:response.headers.get('date'),observedAt:new Date().toISOString()});
  result.push(parsed);
 }catch(e){
  // Stop rather than silently publish incomplete or retry on a block.
  console.error(JSON.stringify({status:'incomplete',attempted:result.length+1,failed:d.id,error:e.code??e.message,referenceOnly:true,noDataPersisted:true}));process.exit(1);
 }
 await new Promise(r=>setTimeout(r,750));
}
console.log(JSON.stringify({status:'research_only',complete:result.length===8,observations:result},null,2));
