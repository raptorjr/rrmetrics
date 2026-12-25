// Process-wide conservative non-history budget for known RR Metrics
// ProjectX REST traffic. Direct devices report counts, never credentials
// or order bodies. External clients, other processes and lost reports are
// outside this accounting: this is not a provider quota oracle.
const BASE='https://api.topstepx.com/api/';
const WINDOW=60000,QUIET=20000;
const ROUTES=new Set(['Auth/loginKey','Auth/validate','Account/search','Contract/search','Contract/available','Contract/searchById','Order/v2/query','Order/searchOpen','Position/searchOpen','Order/searchById','Order/search','Trade/search','Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract']);
type ServerSource='mirror'|'foreground'|'background';
type Source=ServerSource|'browser';
type Bucket={expires:number;source:Source;route:string;count:number};
type LimitSource='local'|'provider';
const LIMITS:Record<ServerSource,number>={mirror:170,foreground:140,background:100};
const isObject=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function projectXGeneralRoute(url:string):string|null{
 if(!url.startsWith(BASE))return null;
 const route=url.slice(BASE.length);
 return route==='History/retrieveBars'?null:ROUTES.has(route)?route:'other';
}
export function projectXRetryDelay(header:string|null,now=Date.now()){
 const raw=header?.trim()??'',ms=/^\d+$/.test(raw)?Number(raw)*1000:raw?Date.parse(raw)-now:0;
 return Math.max(WINDOW,Math.min(86400000,Number.isFinite(ms)?Math.ceil(ms):0));
}
export class ProjectXBudgetError extends Error{
 constructor(public readonly source:LimitSource,public readonly route:string,public readonly retryAfterMs:number){
  super(source==='provider'?'TopstepX API rate limit reached.':'TopstepX API budget reserved for active trading. Retry later.');
 }
}
export function createProjectXGeneralBudget(now=Date.now){
 const buckets=new Map<string,Bucket>();
 let blockedUntil=0,backgroundUntil=0,last429:{source:Source;route:string}|null=null;
 const prune=(at:number)=>{for(const [k,b] of buckets)if(b.expires<=at)buckets.delete(k);};
 // Fixed route/source/second buckets bound memory. Round expiry up
 // (at most one extra second) to conservatively count the rolling minute.
 const record=(source:Source,route:string,count:number,at:number)=>{
  const second=Math.floor(at/1000),key=second+':'+source+':'+route,prior=buckets.get(key);
  buckets.set(key,{expires:(second+1)*1000+WINDOW,source,route,count:Math.min(1000000,(prior?.count??0)+count)});
 };
 const backoff=(source:Source,route:string,ms:number,at=now())=>{
  blockedUntil=Math.max(blockedUntil,at+Math.max(WINDOW,Math.min(86400000,ms)));
  last429={source,route};
 };
 const waiting=(source:ServerSource,at:number)=>{
  prune(at);
  if(blockedUntil>at)return {source:'provider' as const,retryAfterMs:Math.ceil(blockedUntil-at)};
  let total=0;for(const b of buckets.values())total+=b.count;
  let quotaWait=0;
  if(total>=LIMITS[source]){
   for(const b of [...buckets.values()].sort((a,b)=>a.expires-b.expires)){
    total-=b.count;quotaWait=b.expires-at;
    if(total<LIMITS[source])break;
   }
  }
  const retryAfterMs=Math.ceil(Math.max(0,quotaWait,source==='background'?backgroundUntil-at:0));
  return {source:'local' as const,retryAfterMs};
 };
 function reserve(source:ServerSource,route:string){
  const at=now(),wait=waiting(source,at);
  if(wait.retryAfterMs>0)return {allowed:false as const,...wait};
  record(source,ROUTES.has(route)?route:'other',1,at);return {allowed:true as const};
 }
 // Bounded deltas from an authorized device. No client timestamps or
 // claimed provider identity. Reports never grant execution authority.
 function reportBrowser(counts:unknown,rateLimit:unknown=null){
  if(!isObject(counts)||Object.keys(counts).length>ROUTES.size)return false;
  let total=0;const entries=Object.entries(counts);
  for(const [route,count] of entries){
   if(!ROUTES.has(route)||typeof count!=='number'||!Number.isSafeInteger(count)||count<1||count>32)return false;
   total+=count;
  }
  if(total>32)return false;
  if(rateLimit!==null&&(!isObject(rateLimit)||typeof rateLimit.route!=='string'||!ROUTES.has(rateLimit.route)||typeof rateLimit.retryAfterMs!=='number'||!Number.isSafeInteger(rateLimit.retryAfterMs)||rateLimit.retryAfterMs<60000||rateLimit.retryAfterMs>86400000))return false;
  const at=now();prune(at);
  for(const [route,count] of entries)record('browser',route,count as number,at);
  if(total>0||rateLimit!==null)backgroundUntil=Math.max(backgroundUntil,at+QUIET);
  if(isObject(rateLimit))backoff('browser',rateLimit.route as string,rateLimit.retryAfterMs as number,at);
  return true;
 }
 function snapshot(){
  const at=now();prune(at);
  const bySource:Record<string,number>={},byRoute:Record<string,number>={};let attempts=0;
  for(const b of buckets.values()){attempts+=b.count;bySource[b.source]=(bySource[b.source]??0)+b.count;byRoute[b.route]=(byRoute[b.route]??0)+b.count;}
  return {windowSeconds:60,attempts,bySource,byRoute,providerCooldownMs:Math.max(0,Math.ceil(blockedUntil-at)),backgroundDeferredMs:Math.max(0,Math.ceil(backgroundUntil-at)),lastRateLimit:blockedUntil>at?last429:null,limits:{...LIMITS},scope:'Observed RR Metrics general REST traffic; external clients and missed device reports excluded'};
 }
 function wrap(source:ServerSource,fetcher?:typeof fetch):typeof fetch{
  return async(input,init)=>{
   const url=typeof input==='string'?input:input instanceof URL?input.href:input.url,route=projectXGeneralRoute(url);
   if(!route)return (fetcher??fetch)(input,init);
   const admission=reserve(source,route);
   if(!admission.allowed)throw new ProjectXBudgetError(admission.source,route,admission.retryAfterMs);
   const response=await (fetcher??fetch)(input,init);
   if(response.status===429)backoff(source,route,projectXRetryDelay(response.headers.get('Retry-After'),now()));
   return response;
  };
 }
 return {reserve,reportBrowser,snapshot,wrap,backgroundWait:()=>waiting('background',now()),backgroundWaitMs:()=>waiting('background',now()).retryAfterMs};
}
export const projectXGeneralBudget=createProjectXGeneralBudget();
export const mirrorProjectXFetch=projectXGeneralBudget.wrap('mirror');
export const foregroundProjectXFetch=projectXGeneralBudget.wrap('foreground');
export const backgroundProjectXFetch=projectXGeneralBudget.wrap('background');
