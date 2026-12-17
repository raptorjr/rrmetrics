const tradingTrace=require('./tradingDiagnostics');
// Read-only bulk evidence for exact native OCO identities. No order sends.
// Missing timestamps, truncated pages or absent identities use the existing
// exact-lookup path. Provider/network errors and invalid scope never retry.
async function readNativeOrderSet({context,ids,parents=false,terminal=false,query,lookup,now=Date.now}){
 if(!Array.isArray(ids)||ids.length<1||ids.length>6||new Set(ids).size!==ids.length||ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw Error('Native exact order identities unavailable.');
 const exact=()=>Promise.all(ids.map(lookup));
 const end=now(),stamps=context.orders.map(o=>Date.parse(o.creationTimestamp)),start=Math.min(...stamps)-(parents?86400000:60000);
 if(ids.length===1||!context.orders.length||!stamps.every(Number.isFinite)||!Number.isFinite(end)||start>=end||end-start>7*86400000||stamps.some(t=>t>end))return exact();
 const filter={accountId:context.accountId,contractId:context.contractId,createdAfter:new Date(start).toISOString(),createdBefore:new Date(end).toISOString(),...(parents?{statuses:[2]}:{})};
 const result=await query({filter,pageSize:500,pageOffset:0,includeTotalCount:true});
 if(!Array.isArray(result?.orders)||!Number.isSafeInteger(result.totalCount)||result.totalCount<result.orders.length||result.orders.length>500)throw Error('Native order query invalid.');
 const seen=new Set();
 for(const row of result.orders){
  if(!row||row.accountId!==context.accountId||row.contractId!==context.contractId||!Number.isSafeInteger(row.id)||row.id<=0||seen.has(row.id)||parents&&row.status!==2)throw Error('Native order query scope invalid.');
  seen.add(row.id);
 }
 if(result.totalCount!==result.orders.length||ids.some(id=>!seen.has(id)))return exact();
 const selected=ids.map(id=>result.orders.find(row=>row.id===id));
 // A history page may still show a working child after an acknowledged
 // close. Check exact identities rather than treating a stale working row
 // as cancellation. A contradictory terminal fill is never hidden.
 if(terminal&&selected.some(row=>[1,6,7,8].includes(row.status)))return exact();
 return selected;
}
// Only allowlisted endpoint counts and rate-limit status. Never record
// request/response bodies, headers, credentials, IDs, or prices.
function createPracticeRequestTrace(fetcher,now=Date.now,observe,getOperation){
 const records=[];let last429=null;
 const routes=new Set(['Auth/loginKey','Account/search','Contract/searchById','Order/v2/query','Order/searchOpen','Position/searchOpen','Order/searchById','Order/search','Trade/search','Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract']);
 const prune=at=>{while(records.length&&(records[0].at<=at-60000||records.length>1000))records.shift();};
 const fetch=async(url,options)=>{
  const at=now(),prefix='https://api.topstepx.com/api/',name=typeof url==='string'&&url.startsWith(prefix)?url.slice(prefix.length):'';
  if(!routes.has(name))return fetcher(url,options);
  const notify=(event,delay)=>{try{observe?.(name,event,delay);}catch{}};
  prune(at);records.push({at,route:name});prune(at);notify('attempt');
  const request=tradingTrace.nextRequest();let operation;try{operation=getOperation?.();}catch{}tradingTrace.record('request-start',{request,operation,route:name});
  let response;try{response=await fetcher(url,options);}catch(error){tradingTrace.record('request-error',{request,operation,route:name,durationMs:now()-at});throw error;}
  tradingTrace.record('request-end',{request,operation,route:name,durationMs:now()-at,statusCode:response?.status,success:response?.ok});
  if(response?.status===429){last429={route:name,at:now()};const raw=response.headers?.get?.('Retry-After')??'',ms=/^\d+$/.test(raw.trim())?Number(raw)*1000:raw?Date.parse(raw)-now():0;notify('rate-limit',Math.max(60000,Math.min(86400000,Number.isFinite(ms)?Math.ceil(ms):0)));}
  return response;
 };
 const report=()=>{const at=now();prune(at);const byRoute={};for(const r of records)byRoute[r.route]=(byRoute[r.route]??0)+1;return {windowSeconds:60,attempts:records.length,byRoute,lastRateLimit:last429&&at>=last429.at&&at-last429.at<60000?last429.route:null};};
 return {fetch,report};
}
module.exports={readNativeOrderSet,createPracticeRequestTrace};
