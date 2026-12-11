// Best-effort same-origin accounting, never part of order authorization.
// Coalesce concurrent provider starts into one local request. No retry,
// no credentials/order payloads/identities, no extra provider traffic.
const ROUTES=new Set(['Auth/loginKey','Account/search','Contract/searchById','Order/v2/query','Order/searchOpen','Position/searchOpen','Order/searchById','Order/search','Trade/search','Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract']);
function createPracticeTrafficReporter(connectionId,{fetcher=fetch,schedule=queueMicrotask}={}){
 let counts={},rateLimit=null,scheduled=false;const inflight=new Set();
 const send=async(body)=>{
  if(typeof connectionId!=='string'||!connectionId)return null;
  try{
   const response=await fetcher('/api/live/provider-traffic',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId,...body}),keepalive:true,signal:AbortSignal.timeout(4000)});
   return response.ok?(await response.json())?.budget??null:null;
  }catch{return null;}
 };
 const flush=()=>{
  scheduled=false;const body={counts,rateLimit};counts={};rateLimit=null;
  if(Object.keys(body.counts).length||body.rateLimit){const task=send(body);inflight.add(task);void task.finally(()=>inflight.delete(task));}
 };
 function record(route,event,delay){
  if(!ROUTES.has(route))return;
  if(event==='attempt'){
   if(Object.values(counts).reduce((a,b)=>a+b,0)>=32)flush();
   counts[route]=(counts[route]??0)+1;
  }else if(event==='rate-limit'){
   const retryAfterMs=Math.max(60000,Math.min(86400000,Number.isFinite(delay)?Math.ceil(delay):60000));
   rateLimit={route,retryAfterMs:Math.max(retryAfterMs,rateLimit?.retryAfterMs??0)};
  }else return;
  if(!scheduled){scheduled=true;schedule(flush);}
 }
 // Include already queued deltas before taking the shared snapshot for
 // admission. Failed reports are not retried; local counts are independent.
 async function readBudget(){
  if(Object.keys(counts).length||rateLimit)flush();
  await Promise.allSettled([...inflight]);
  return send({counts:{},rateLimit:null});
 }
 return {record,readBudget};
}
module.exports={createPracticeTrafficReporter};
