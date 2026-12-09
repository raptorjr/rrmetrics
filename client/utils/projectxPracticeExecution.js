// Browser-side execution foundation. The UI is still read-only. The guarded
// personal-device factory below is not connected to a production order control.
// All mutation coverage uses fixture transports; no Babylon order endpoint.
const {post,secureOrigin}=require('./liveDiagnostics');
const MAX_SIZE=15,PREVIEW_MS=15000;
const id=v=>Number.isSafeInteger(v)&&v>0;
const contract=v=>typeof v==='string'&&/^CON\.[A-Z0-9]+\.[A-Z0-9]+\.[A-Z0-9]+\.[A-Z]\d{1,4}$/.test(v);
const size=v=>id(v)&&v<=MAX_SIZE;
const fail=message=>{throw Error(message);};
// Topstep documents the PRACTICE label, not an authoritative account-type
// field in Account/search. The user verified PRAC-V2 is the original
// provider name prefix for their Practice account. Match that bounded
// prefix (or exact PRACTICE), never an editable local display name.
// Unknown names fail closed; this is a naming convention, not a type claim.
function practiceProviderName(name){
 return typeof name==='string'&&(name==='PRACTICE'||/^PRAC-V2(?:-[A-Z0-9]+)*$/i.test(name));
}
function practiceEligibility(accounts,accountId){
 if(!id(accountId)||!Array.isArray(accounts)||accounts.length>50)return false;
 const matches=accounts.filter(a=>a?.id===accountId);
 return matches.length===1&&practiceProviderName(matches[0].name)&&matches[0].canTrade===true&&matches[0].isVisible===true;
}
async function checkPracticeDevice({username,apiKey,accountId,contractId,secure,signal,fetcher}){
 if(!secure||!id(accountId)||!username||!apiKey||signal?.aborted)fail('Secure personal-device check unavailable.');
 // Reuse the existing diagnostic-only allowlist. No token leaves this call,
 // no auth storage, no websocket and no order endpoint.
 const auth=await post('Auth/loginKey',{userName:username,apiKey},null,signal,fetcher);
 if(typeof auth.token!=='string'||!auth.token||signal?.aborted)fail('Provider authentication unavailable.');
 const result=await post('Account/search',{onlyActiveAccounts:true},auth.token,signal,fetcher);
 if(signal?.aborted||!Array.isArray(result.accounts)||result.accounts.length>50)fail('Provider account list unavailable.');
 const selected=result.accounts.filter(a=>a?.id===accountId);
 const label=selected.length!==1?'unmatched':selected[0].name==='PRACTICE'?'exact-practice':practiceProviderName(selected[0].name)?'practice-v2':typeof selected[0].name==='string'&&/^PRACTICE(?:[-_ ]|$)/i.test(selected[0].name)?'practice-like':'other';
 const report={directAuthentication:true,selectedMatched:selected.length===1,label,eligible:practiceEligibility(result.accounts,accountId),canTrade:selected.length===1&&selected[0].canTrade===true,visible:selected.length===1&&selected[0].isVisible===true};
 // Check the selected exact delivery and current account state without
 // exposing identifiers, prices, credentials or raw provider payloads.
 if(report.eligible&&contractId){
  const snapshot=await readPracticeSnapshot({token:auth.token,accountId,contractId,signal,fetcher});
  report.executionRead={contractMatched:true,activeContract:snapshot.activeContract,orders:snapshot.orders.length,positions:snapshot.positions.length};
 }
 return report;
}
function checkedPrice(value,tick){
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0||!Number.isFinite(tick)||tick<=0)fail('Invalid order price.');
 const ticks=value/tick;
 if(!Number.isSafeInteger(Math.round(ticks))||Math.abs(ticks-Math.round(ticks))>1e-6)fail('Price is not aligned to the contract tick.');
 return value;
}
function preparePracticeCommand(action,context){
 const {accountId,accounts,contractId,tickSize,orders,positions,activeContract}=context;
 if(!practiceEligibility(accounts,accountId)||!contract(contractId)||!Array.isArray(orders)||!Array.isArray(positions))fail('Practice account or exact contract unavailable.');
 // Use only validated fresh provider state. A selected row from another
 // account or delivery cannot be used for a mutation.
 const scope=rows=>rows.filter(r=>r?.accountId===accountId&&r.contractId===contractId);
 const scopedOrders=scope(orders),scopedPositions=scope(positions);
 const target=(rows,orderId)=>{if(!id(orderId))fail('Invalid order identity.');const found=rows.filter(r=>r.id===orderId);if(found.length!==1)fail('Order no longer available.');return found[0];};
 if(action.kind==='place'){
  if(activeContract!==true||!size(action.quantity)||!['buy','sell'].includes(action.side)||!['market','limit','stop'].includes(action.type))fail('Invalid Practice order.');
  // First milestone is flat entry only. Avoid implicit reversals, duplicate
  // working entries, or mixing with broker-managed protection.
  if(scopedOrders.length||scopedPositions.length)fail('Existing position or working order; use management actions.');
  const type={market:2,limit:1,stop:4}[action.type];
  const price=type===2?null:checkedPrice(action.price,tickSize);
  return {route:'Order/place',body:{accountId,contractId,type,side:action.side==='buy'?0:1,size:action.quantity,limitPrice:type===1?price:null,stopPrice:type===4?price:null,trailPrice:null,customTag:null}};
 }
 if(action.kind==='modify'||action.kind==='cancel'){
  const row=target(scopedOrders,action.orderId);
  if(![1,4].includes(row.type)||![1,6].includes(row.status)||!size(row.size))fail('Order type or state unsupported.');
  if(action.kind==='cancel')return {route:'Order/cancel',body:{accountId,orderId:row.id}};
  // Modify price only in first milestone. Never change protective quantity
  // implicitly, never send an alternate price field.
  const price=checkedPrice(action.price,tickSize);
  return {route:'Order/modify',body:{accountId,orderId:row.id,size:row.size,limitPrice:row.type===1?price:null,stopPrice:row.type===4?price:null,trailPrice:null}};
 }
 if(action.kind==='close'){
  if(scopedPositions.length!==1||!size(scopedPositions[0].size))fail('Position no longer available.');
  // Do not infer that closing cancels protective orders. Require an explicit
  // separate cancellation/reconciliation first in this prototype.
  if(scopedOrders.length)fail('Working orders must be reconciled before closing.');
  return {route:'Position/closeContract',body:{accountId,contractId}};
 }
 fail('Unsupported Practice action.');
}
const canonical=(value)=>JSON.stringify(value);
function snapshotFingerprint(context){
 const {accountId,contractId,orders,positions,activeContract,tickSize}=context;
 const rows=items=>items.filter(r=>r?.accountId===accountId&&r.contractId===contractId).map(r=>[r.id,r.status,r.type,r.side,r.size,r.limitPrice??null,r.stopPrice??null,r.trailPrice??null,r.averagePrice??null,r.updateTimestamp??null,r.fillVolume??null]).sort((a,b)=>a[0]-b[0]);
 return canonical([accountId,contractId,activeContract,tickSize,rows(orders),rows(positions)]);
}
// Two-phase operation: preview a fresh snapshot, then explicit confirmation
// must re-read matching account/contract state. No automatic mutation retries.
// A failed/ambiguous response blocks further mutation in this session.
// Reconciliation is intentionally explicit and requires a fresh read.
function createPracticeExecution({read,send,signal,now=Date.now}){
 if(typeof read!=='function'||typeof send!=='function')fail('Direct device adapter required.');
 let pending=null,busy=false,uncertain=false;
 const active=()=>!signal?.aborted;
 const ready=()=>{if(!active()||busy||uncertain)fail('Practice execution locked.');};
 async function preview(action){
  ready();busy=true;pending=null;
  try{
   const context=await read();
   if(!active())fail('Practice execution cancelled.');
   const command=preparePracticeCommand(action,context);
   const ticket=Object.freeze({route:command.route,body:Object.freeze({...command.body})});
   pending={ticket,action:{...action},fingerprint:snapshotFingerprint(context),until:now()+PREVIEW_MS};
   return ticket;
  }finally{busy=false;}
 }
 async function confirmPracticeCommand(ticket){
  ready();const entry=pending;pending=null;
  if(!entry||entry.ticket!==ticket||now()>=entry.until)fail('Practice confirmation expired.');
  busy=true;
  try{
   const context=await read();
   if(!active()||now()>=entry.until)fail('Practice confirmation expired.');
   const command=preparePracticeCommand(entry.action,context);
   if(snapshotFingerprint(context)!==entry.fingerprint||canonical(command)!==canonical(ticket))fail('Account or order state changed. Review again.');
   // Once sent, a network error or cancellation is not proof of rejection.
   // Never replay the request; even an acknowledged request needs fresh state.
   uncertain=true;
   let response;
   try{response=await send(command.route,{...command.body},signal);}
   catch{fail('Order outcome unknown. Reconcile in TopstepX before continuing.');}
   if(response?.success!==true||response.errorCode!==0||command.route==='Order/place'&&!id(response.orderId))fail('Order result not confirmed. Reconcile in TopstepX before continuing.');
   return {acknowledged:true,orderId:command.route==='Order/place'?response.orderId:null,needsReconciliation:true};
  }finally{busy=false;}
 }
 async function reconcile(){
  if(!active()||busy)fail('Practice execution locked.');
  busy=true;pending=null;
  try{
   const state=await read();
   if(!active()||!practiceEligibility(state?.accounts,state?.accountId)||!contract(state.contractId)||!Array.isArray(state.orders)||!Array.isArray(state.positions))fail('Practice reconciliation unavailable.');
   // Return a snapshot for review, but retain the lock. Explicit reset is
   // not implemented until actual provider reconciliation is verified.
   return {state,locked:uncertain};
  }finally{busy=false;}
 }
 return {preview,confirmPracticeCommand,reconcile,locked:()=>busy||uncertain||!active()};
}

const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const integerSize=v=>Number.isSafeInteger(v)&&v>0;
const finiteNullable=v=>v==null||typeof v==='number'&&Number.isFinite(v);
// Never turn an incomplete or malformed account-wide response into a
// seemingly flat account by filtering invalid rows out.
function validateOpenRows(rows,accountId,kind){
 if(!Array.isArray(rows)||rows.length>500)fail('Practice account state unavailable.');
 const seen=new Set(),positionContracts=new Set();
 for(const row of rows){
  if(!row||!id(row.id)||seen.has(row.id)||row.accountId!==accountId||!contract(row.contractId)||!integerSize(row.size))fail('Practice account state unavailable.');
  seen.add(row.id);
  if(kind==='order'){
   if(![1,2,4,5,6,7].includes(row.type)||![0,1].includes(row.side)||![1,6].includes(row.status)||![row.limitPrice,row.stopPrice,row.trailPrice].every(finiteNullable)
     ||row.type===1&&!positive(row.limitPrice)||row.type===4&&!positive(row.stopPrice))fail('Practice order state unavailable.');
  }else{
   if(![1,2].includes(row.type)||!positive(row.averagePrice)||positionContracts.has(row.contractId))fail('Practice position state unavailable.');
   positionContracts.add(row.contractId);
  }
 }
 return rows.map(row=>({...row}));
}
async function readPracticeSnapshot({token,accountId,contractId,signal,fetcher,now=Date.now}){
 if(typeof token!=='string'||!token||!id(accountId)||!contract(contractId)||signal?.aborted)fail('Practice snapshot unavailable.');
 const start=now();
 const {accounts}=await post('Account/search',{onlyActiveAccounts:true},token,signal,fetcher);
 if(!practiceEligibility(accounts,accountId)||signal?.aborted)fail('Practice account unavailable.');
 // Read only on explicit preflight/preview/confirmation, no background poll.
 const [meta,open,net]=await Promise.all([
  post('Contract/searchById',{contractId},token,signal,fetcher),
  post('Order/searchOpen',{accountId},token,signal,fetcher),
  post('Position/searchOpen',{accountId},token,signal,fetcher)
 ]);
 const c=meta.contract;
 if(signal?.aborted||now()-start>15000||now()<start||c?.id!==contractId||!positive(c.tickSize)||typeof c.activeContract!=='boolean')fail('Exact contract or fresh account state unavailable.');
 return {accountId,accounts:accounts.map(a=>({...a})),contractId,tickSize:c.tickSize,activeContract:c.activeContract,orders:validateOpenRows(open.orders,accountId,'order'),positions:validateOpenRows(net.positions,accountId,'position')};
}
const MUTATION_ROUTES=new Set(['Order/place','Order/modify','Order/cancel','Position/closeContract']);
// Private direct transport. The route/body originate only from the
// validated two-phase command engine. No URL, server fallback or retry.
async function sendPracticeMutation(route,body,token,signal,fetcher){
 if(!MUTATION_ROUTES.has(route)||signal?.aborted)fail('Practice execution unavailable.');
 const controller=new AbortController(),cancel=()=>controller.abort();
 signal?.addEventListener('abort',cancel,{once:true});
 if(signal?.aborted)cancel();
 const timer=setTimeout(cancel,12000);
 try{
  if(controller.signal.aborted)fail('Practice execution unavailable.');
  const response=await fetcher('https://api.topstepx.com/api/'+route,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
  if(!response.ok)fail('Practice outcome unavailable.');
  return await response.json();
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
// Not wired to the UI until direct snapshot acceptance and reconciliation
// are verified. The caller must bind the device session to the selected
// account/contract and invalidate it on workspace/connection changes.
// isReady must synchronously check the current UI identity and feed gate.
async function createPracticeDeviceExecution({username,apiKey,accountId,contractId,secure,signal,isReady,fetcher=fetch,now=Date.now}){
 if(!secure||!id(accountId)||!contract(contractId)||!username||!apiKey||!signal||typeof isReady!=='function'||signal.aborted)fail('Secure personal-device execution unavailable.');
 const auth=await post('Auth/loginKey',{userName:username,apiKey},null,signal,fetcher);
 username='';apiKey='';
 let token=auth.token;
 if(typeof token!=='string'||!token||signal.aborted)fail('Provider authentication unavailable.');
 const clear=()=>{token=null;};
 signal.addEventListener('abort',clear,{once:true});
 const ready=()=>{if(signal.aborted||!token||isReady({accountId,contractId})!==true)fail('Practice execution not ready.');};
 const read=async()=>{ready();const snapshot=await readPracticeSnapshot({token,accountId,contractId,signal,fetcher,now});ready();return snapshot;};
 try{await read();}catch(e){clear();signal.removeEventListener('abort',clear);throw e;}
 const engine=createPracticeExecution({read,signal,now,send:async(route,body)=>{ready();if(body.accountId!==accountId||body.contractId!==undefined&&body.contractId!==contractId)fail('Practice identity changed.');return sendPracticeMutation(route,body,token,signal,fetcher);}});
 return {preview:engine.preview,confirmPracticeCommand:engine.confirmPracticeCommand,reconcile:engine.reconcile,locked:()=>!token||signal.aborted||engine.locked()};
}

module.exports={practiceEligibility,checkPracticeDevice,preparePracticeCommand,createPracticeExecution,readPracticeSnapshot,createPracticeDeviceExecution,secureOrigin};
