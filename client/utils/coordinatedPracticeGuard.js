// Wrap the existing same-browser Web Lock. All provider mutations remain
// in the existing browser engine; this only coordinates local RR clients.
const {browserPracticeGuard}=require('./practiceSubmissionGuard');
const tradingTrace=require('./tradingDiagnostics');
const KEY='rr:practice-reservation:v1';
const same=(a,b)=>a?.connectionId===b.connectionId&&a?.accountId===b.accountId&&a?.contractId===b.contractId;
function createCoordinatedPracticeGuard({local,storage,scope,nonce,request}){
 let grantedNonce=null,running=0,revision=0,releasing=null;
 function read(){
  const raw=storage.getItem(KEY);if(raw===null)return null;
  const value=JSON.parse(raw);
  if(!value||typeof value.nonce!=='string'||!value.nonce||typeof value.connectionId!=='string'||!Number.isSafeInteger(value.accountId)||typeof value.contractId!=='string')throw Error('Shared execution reservation needs recovery.');
  return value;
 }
 // While this page works on its own order, a status answer can be older than
 // the reservation it is about. Count the work, so status() can tell.
 async function run(...args){
  running++;revision++;
  try{return await reserved(...args);}finally{running--;revision++;}
 }
 // A leftover release of this page's own finishes first: a new order must
 // not be refused because of it.
 const settled=async start=>{while(releasing)await releasing.catch(()=>{});return start();};
 async function reserved(task,continuing,verificationOnly=false){
  let token=read();
  if(token&&!same(token,scope))throw Error('An earlier RR execution reservation belongs to another account or market. Reopen that account and market to reconcile.');
  if(!token){
   token={...scope,nonce:nonce()};
   storage.setItem(KEY,JSON.stringify(token));
   if(read()?.nonce!==token.nonce)throw Error('Shared execution reservation unavailable.');
  }
  // Retry of a lost acknowledgement uses the same durable nonce. Never
  // proceed to provider calls unless RR explicitly grants this reservation.
  // Only same-instance read-only verification can reuse a positively
  // acknowledged durable grant. The exact ledger is owned under Web Lock;
  // no release/expiry can occur normally while that ledger is unresolved.
  // Reload, uncertain release, missing grant and every mutation use reserve.
  if(!(verificationOnly&&continuing&&local.owns()&&grantedNonce===token.nonce)){
   grantedNonce=null;
   const result=await request('reserve',token);
   if(!result?.ok||!result.owned){
    if(result?.owned===false&&read()?.nonce===token.nonce&&!local.blocked())storage.removeItem(KEY);
    throw Error('Another device has an active or unresolved RR order operation. No order sent.');
   }
   grantedNonce=token.nonce;
  }
  try{return await task(continuing);}
  finally{
   // Local verified completion or a known preflight failure is the only
   // normal release path. Retain the token on any uncertain release.
   if(!local.blocked()){
    grantedNonce=null;
    try{
     const released=await request('release',token);
     if(released?.ok&&!released.owned&&read()?.nonce===token.nonce)storage.removeItem(KEY);
    }catch{/* Retain token for explicit release retry. */}
   }
  }
 }
 async function status(){
  const token=read(),before=revision,stored=storage.getItem(KEY);
  const result=await request('status',{...scope,nonce:token&&same(token,scope)?token.nonce:'status-only'});
  // The answer overlapped an order of this page or of another tab in this
  // browser. It then names our own reservation as someone else's, or as left
  // behind. The next check tells.
  if(running||revision!==before||storage.getItem(KEY)!==stored)return {ok:true,busy:true,owned:true,localReservation:false,sameScope:true,canRetryRelease:false};
  return {...result,localReservation:!!token,sameScope:!token||same(token,scope),canRetryRelease:!!token&&same(token,scope)&&!local.blocked()};
 }
 // Only the local Web Lock can authorize a release retry. A different
 // device cannot clear an unresolved operation; no blind timeout.
 function retryRelease(){
  return releasing??=releaseLeftover().finally(()=>{releasing=null;});
 }
 async function releaseLeftover(){
  return local.runNew(async()=>{
   const token=read();if(!token||!same(token,scope))throw Error('Reopen the original market to recover the reservation.');
   grantedNonce=null;
   const result=await request('release',token);
   if(!result?.ok)throw Error('Shared reservation release unavailable.');
   if(read()?.nonce===token.nonce)storage.removeItem(KEY);
   return true;
  });
 }
 // Finish our own leftover without asking. Only a lasting failure is shown.
 async function checkStatus(){
  const result=await status();
  if(!result.canRetryRelease||!result.owned||running||releasing)return result;
  try{await retryRelease();}catch{return result;}
  return status();
 }
 return {...local,status,checkStatus,retryRelease,runNew:task=>settled(()=>local.runNew(continuing=>run(task,continuing))),runNext:task=>settled(()=>local.runNext(continuing=>run(task,continuing))),runOwned:task=>local.runOwned(continuing=>run(task,continuing)),runVerification:task=>local.runOwned(continuing=>run(task,continuing,true)),runRecovery:(expected,task)=>local.runRecovery(expected,continuing=>run(task,continuing))};
}
function browserCoordinatedPracticeGuard(scope){
 const local=browserPracticeGuard();
 const request=async(action,body)=>{
  const started=performance.now();let status='error',statusCode,timing={};
  try{
   const response=await fetch('/api/live/practice-reservation',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,action}),signal:AbortSignal.timeout(5000)});
   statusCode=response.status;timing=tradingTrace.localTimingFields(response);const data=await response.json();
   if(response.ok||response.status===409&&data?.owned===false){status=response.ok?'ok':'denied';return data;}
   throw Error(data?.error||'Shared execution reservation unavailable. No new order authorized.');
  }finally{if(action!=='status')tradingTrace.record('local-request',{localAction:action,status,statusCode,...timing,durationMs:Math.max(0,performance.now()-started)});}
 };
 return createCoordinatedPracticeGuard({local,storage:window.localStorage,scope,nonce:()=>crypto.randomUUID(),request});
}
module.exports={KEY,createCoordinatedPracticeGuard,browserCoordinatedPracticeGuard};
