// Persistent source refusal guard. Hard refusals need explicit reviewed clearance;
// 429 defers no less than 24h and respects any longer Retry-After. No new fetches here.
const HOUR=3600000, MAX=256;
const validHost=h=>typeof h==='string'&&h.length<=253&&/^[a-z0-9.-]+$/.test(h)&&h.includes('.');
const validSeller=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=200;
const validTime=t=>typeof t==='string'&&Number.isFinite(Date.parse(t));
const hostOf=u=>{try{const x=new URL(u);return x.protocol==='https:'&&validHost(x.hostname)?x.hostname:null}catch{return null}};
export function readRefreshGuard(health,now){
 if(!Number.isFinite(Date.parse(now)))throw Error('invalid guard clock');
 if(health==null)return {version:1,entries:[]};
 if(typeof health!=='object'||Array.isArray(health))throw Error('invalid persisted refresh health');
 if(health.blockGuard!==undefined){
  const g=health.blockGuard;if(g?.version!==1||!Array.isArray(g.entries)||g.entries.length>MAX)throw Error('invalid persisted source guard');
  const seen=new Set();for(const e of g.entries){if(!e||(!validSeller(e.seller)&&!validHost(e.host))||e.seller!=null&&!validSeller(e.seller)||e.host!=null&&!validHost(e.host)||!validTime(e.blockedAt)||e.retryAt!==null&&!validTime(e.retryAt)||!['hard-refusal','rate-limit'].includes(e.reason)||e.reason==='hard-refusal'&&e.retryAt!==null||e.reason==='rate-limit'&&(e.retryAt===null||Date.parse(e.retryAt)<Date.parse(e.blockedAt)+24*HOUR))throw Error('invalid guard entry');const k=JSON.stringify([e.seller??null,e.host??null]);if(seen.has(k))throw Error('duplicate guard entry');seen.add(k)}
  return {version:1,entries:g.entries.map(e=>({seller:e.seller??null,host:e.host??null,reason:e.reason,blockedAt:e.blockedAt,retryAt:e.retryAt}))};
 }
 // Previous Worker health had per-slice status only. Conservatively preserve
 // legacy denials as review-required holds, never infer a successful release.
 if(!Array.isArray(health.sellers)||health.sellers.length>MAX)throw Error('invalid legacy source health');
 const entries=[];for(const s of health.sellers){if(s?.status!=='blocked')continue;if(!validSeller(s.seller))throw Error('invalid legacy blocked seller');const blocked=(s.errors??[]).find(e=>e?.kind==='blocked');entries.push({seller:s.seller,host:hostOf(blocked?.url),reason:'hard-refusal',blockedAt:validTime(health.generatedAt)?health.generatedAt:now,retryAt:null})}
 return {version:1,entries};
}
export function activeRefreshGuard(guard,now){
 const time=Date.parse(now);const active=guard.entries.filter(e=>e.retryAt===null||Date.parse(e.retryAt)>time);
 return {sellers:new Set(active.map(e=>e.seller).filter(Boolean)),hosts:new Set(active.map(e=>e.host).filter(Boolean)),count:active.length};
}
export function mergeRefreshGuard(guard,sellers,now){
 const entries=new Map(guard.entries.map(e=>[JSON.stringify([e.seller,e.host]),e]));const time=Date.parse(now);
 for(const s of sellers){if(s.status!=='blocked'||!s.actualBlock)continue;const b=s.actualBlock;if(!validSeller(s.seller)||!validHost(b.host))throw Error('invalid fresh block evidence');let retryAt=null,reason='hard-refusal';if(b.status===429&&b.challenge!==true){reason='rate-limit';const raw=b.retryAfter;const seconds=typeof raw==='string'&&/^\d+$/.test(raw)?Number(raw):NaN;const explicit=Number.isSafeInteger(seconds)&&seconds>=0?time+seconds*1000:typeof raw==='string'?Date.parse(raw):NaN;const max=Math.max(time+24*HOUR,Number.isFinite(explicit)?explicit:0);if(!Number.isFinite(new Date(max).getTime())){reason='hard-refusal'}else retryAt=new Date(max).toISOString()}
  const k=JSON.stringify([s.seller,b.host]);const old=entries.get(k);if(old?.reason==='hard-refusal')continue;entries.set(k,{seller:s.seller,host:b.host,reason,blockedAt:now,retryAt});
 }
 if(entries.size>MAX)throw Error('source guard capacity requires owner review');return {version:1,entries:[...entries.values()]};
}
