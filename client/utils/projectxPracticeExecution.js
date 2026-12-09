// Browser-side execution foundation. No production order transport is wired
// here. The caller must supply a direct personal-device adapter, never a
// Babylon relay. All current mutation coverage uses fixture transports.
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
async function checkPracticeDevice({username,apiKey,accountId,secure,signal,fetcher}){
 if(!secure||!id(accountId)||!username||!apiKey||signal?.aborted)fail('Secure personal-device check unavailable.');
 // Reuse the existing diagnostic-only allowlist. No token leaves this call,
 // no auth storage, no websocket and no order endpoint.
 const auth=await post('Auth/loginKey',{userName:username,apiKey},null,signal,fetcher);
 if(typeof auth.token!=='string'||!auth.token||signal?.aborted)fail('Provider authentication unavailable.');
 const result=await post('Account/search',{onlyActiveAccounts:true},auth.token,signal,fetcher);
 if(signal?.aborted||!Array.isArray(result.accounts)||result.accounts.length>50)fail('Provider account list unavailable.');
 const selected=result.accounts.filter(a=>a?.id===accountId);
 const label=selected.length!==1?'unmatched':selected[0].name==='PRACTICE'?'exact-practice':practiceProviderName(selected[0].name)?'practice-v2':typeof selected[0].name==='string'&&/^PRACTICE(?:[-_ ]|$)/i.test(selected[0].name)?'practice-like':'other';
 return {directAuthentication:true,selectedMatched:selected.length===1,label,eligible:practiceEligibility(result.accounts,accountId),canTrade:selected.length===1&&selected[0].canTrade===true,visible:selected.length===1&&selected[0].isVisible===true};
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
module.exports={practiceEligibility,checkPracticeDevice,preparePracticeCommand,createPracticeExecution,secureOrigin};
