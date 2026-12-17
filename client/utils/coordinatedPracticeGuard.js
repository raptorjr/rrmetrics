// Wrap the existing same-browser Web Lock. All provider mutations remain
// in the existing browser engine; this only coordinates local RR clients.
const {browserPracticeGuard}=require('./practiceSubmissionGuard');
const tradingTrace=require('./tradingDiagnostics');
const KEY='rr:practice-reservation:v1';
const same=(a,b)=>a?.connectionId===b.connectionId&&a?.accountId===b.accountId&&a?.contractId===b.contractId;
function createCoordinatedPracticeGuard({local,storage,scope,nonce,request}){
 function read(){
  const raw=storage.getItem(KEY);if(raw===null)return null;
  const value=JSON.parse(raw);
  if(!value||typeof value.nonce!=='string'||!value.nonce||typeof value.connectionId!=='string'||!Number.isSafeInteger(value.accountId)||typeof value.contractId!=='string')throw Error('Shared execution reservation needs recovery.');
  return value;
 }
 async function run(task,continuing){
  let token=read();
  if(token&&!same(token,scope))throw Error('An earlier RR execution reservation belongs to another account or market. Reopen that account and market to reconcile.');
  if(!token){
   token={...scope,nonce:nonce()};
   storage.setItem(KEY,JSON.stringify(token));
   if(read()?.nonce!==token.nonce)throw Error('Shared execution reservation unavailable.');
  }
  // Retry of a lost acknowledgement uses the same durable nonce. Never
  // proceed to provider calls unless RR explicitly grants this reservation.
  const result=await request('reserve',token);
  if(!result?.ok||!result.owned){
   // A definite rejection proves this nonce did not acquire the reservation.
   if(result?.owned===false&&read()?.nonce===token.nonce&&!local.blocked())storage.removeItem(KEY);
   throw Error('Another device has an active or unresolved RR order operation. No order sent.');
  }
  try{return await task(continuing);}
  finally{
   // Local verified completion or a known preflight failure is the only
   // normal release path. Retain the token on any uncertain release.
   if(!local.blocked()){
    try{
     const released=await request('release',token);
     if(released?.ok&&!released.owned&&read()?.nonce===token.nonce)storage.removeItem(KEY);
    }catch{/* Retain token for explicit release retry. */}
   }
  }
 }
 async function status(){
  const token=read();
  const result=await request('status',{...scope,nonce:token&&same(token,scope)?token.nonce:'status-only'});
  return {...result,localReservation:!!token,sameScope:!token||same(token,scope),canRetryRelease:!!token&&same(token,scope)&&!local.blocked()};
 }
 // Only the local Web Lock can authorize a release retry. A different
 // device cannot clear an unresolved operation; no blind timeout.
 async function retryRelease(){
  return local.runNew(async()=>{
   const token=read();if(!token||!same(token,scope))throw Error('Reopen the original market to recover the reservation.');
   const result=await request('release',token);
   if(!result?.ok)throw Error('Shared reservation release unavailable.');
   if(read()?.nonce===token.nonce)storage.removeItem(KEY);
   return true;
  });
 }
 return {...local,status,retryRelease,runNew:task=>local.runNew(continuing=>run(task,continuing)),runNext:task=>local.runNext(continuing=>run(task,continuing)),runOwned:task=>local.runOwned(continuing=>run(task,continuing)),runRecovery:(expected,task)=>local.runRecovery(expected,continuing=>run(task,continuing))};
}
function browserCoordinatedPracticeGuard(scope){
 const local=browserPracticeGuard();
 const request=async(action,body)=>{
  const started=performance.now();let status='error',statusCode;
  try{
   const response=await fetch('/api/live/practice-reservation',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,action}),signal:AbortSignal.timeout(5000)});
   statusCode=response.status;const data=await response.json();
   if(response.ok||response.status===409&&data?.owned===false){status=response.ok?'ok':'denied';return data;}
   throw Error(data?.error||'Shared execution reservation unavailable. No new order authorized.');
  }finally{if(action!=='status')tradingTrace.record('local-request',{localAction:action,status,statusCode,durationMs:Math.max(0,performance.now()-started)});}
 };
 return createCoordinatedPracticeGuard({local,storage:window.localStorage,scope,nonce:()=>crypto.randomUUID(),request});
}
module.exports={KEY,createCoordinatedPracticeGuard,browserCoordinatedPracticeGuard};
