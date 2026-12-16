// Experimental coordinator for explicitly consented one-unit Practice close.
// Three documented public requests, NOT an atomic provider operation.
// Do not use this path for ordinary trading or funded accounts.
const {candidate,assess}=require('./practiceNativeGroupClose');
const {fingerprint}=require('./practiceNativeGroupInspector');
// Resolve eligibility lazily to avoid a cycle with the guarded engine.
const practiceEligibility=(accounts,accountId)=>require('./projectxPracticeExecution').practiceEligibility(accounts,accountId);
const id=n=>Number.isSafeInteger(n)&&n>0;
const copy=v=>JSON.parse(JSON.stringify(v));
const fail=()=>{throw Error('Coordinated close experiment unavailable. No order sent.');};
const outcomes=['pending','acknowledged','rejected','unknown'];
function planCoordinatedClose(context,reviewedKey){
 if(!context||!id(context.accountId)||typeof context.contractId!=='string'||!context.contractId||
    context.activeContract!==true||!Array.isArray(context.accounts)||!practiceEligibility(context.accounts,context.accountId)||
    !Array.isArray(context.positions)||!Array.isArray(context.orders)||context.positions.length!==1||context.positions[0].size!==1||
    context.orders.length!==2||typeof reviewedKey!=='string'||fingerprint(context)!==reviewedKey)return null;
 const shape=candidate(context),g=shape?.groups[0];
 if(!g||!(g.target.linkedOrderId===g.stop.id||g.stop.linkedOrderId===g.target.id))return null;
 const {accountId,contractId,tickSize}=context;
 // Keep only the fields needed for exact recovery, never credentials,
 // account metadata, full provider responses or any other contract.
 const pick=r=>Object.fromEntries(['id','accountId','contractId','type','side','size','status','fillVolume','averagePrice','parentOrderId','linkedOrderId','limitPrice','stopPrice','trailPrice','updateTimestamp'].filter(k=>r[k]!==undefined).map(k=>[k,r[k]]));
 return {schema:'rr-native-coordinated-close-v1',context:{accountId,contractId,tickSize,activeContract:true,positions:context.positions.map(pick),orders:context.orders.map(pick)},
  requests:[{route:'Position/closeContract',body:{accountId,contractId}},{route:'Order/cancel',body:{accountId,orderId:g.target.id}},{route:'Order/cancel',body:{accountId,orderId:g.stop.id}}]};
}
function validPlan(plan){
 try{
  const c=plan?.context;
  // Validate the immutable request list against the exact recovery book.
  const g=candidate(c)?.groups[0];
  if(plan?.schema!=='rr-native-coordinated-close-v1'||!g||!id(c.accountId)||c.activeContract!==true||c.positions.length!==1||c.positions[0].size!==1||c.orders.length!==2||
     !(g.target.linkedOrderId===g.stop.id||g.stop.linkedOrderId===g.target.id))return false;
  return JSON.stringify(plan.requests)===JSON.stringify([
   {route:'Position/closeContract',body:{accountId:c.accountId,contractId:c.contractId}},
   {route:'Order/cancel',body:{accountId:c.accountId,orderId:g.target.id}},
   {route:'Order/cancel',body:{accountId:c.accountId,orderId:g.stop.id}}]);
 }catch{return false;}
}
// Call only within a single owner-approved browser reservation. Integration
// must supply real durable storage and independently validated fresh state.
// The browser adapter binds these callbacks to the existing durable guard.
async function dispatchCoordinatedClose({context,reviewedKey,active,authorize,persist,send,now=Date.now}){
 if(![active,authorize,persist,send,now].every(f=>typeof f==='function')||!active())fail();
 const plan=planCoordinatedClose(context,reviewedKey);
 if(!plan||await authorize()!==true||!active()||!planCoordinatedClose(context,reviewedKey))fail();
 const sentAt=now();
 if(!Number.isSafeInteger(sentAt)||sentAt<=0)fail();
 const record={...plan,sentAt,results:['pending','pending','pending']};
 // Persist all three intents before the first possible side effect.
 // Synchronous persistence is required, as with the existing Web Lock ledger.
 if(persist(copy(record))!==true)fail();
 // Never replay a partially completed batch. All three calls start without
 // awaiting a response from another call; there is no price dependency.
 let storageFailed=false;
 const tasks=record.requests.map(async(request,i)=>{
  let status='unknown';
  try{
   const response=await send(request.route,{...request.body});
   if(response?.success===true&&response.errorCode===0)status='acknowledged';
   else if(response?.success===false&&Number.isInteger(response.errorCode))status='rejected';
  }catch{/* Transport failure is ambiguous. */}
  record.results[i]=status;
  try{if(persist(copy(record))!==true)storageFailed=true;}catch{storageFailed=true;}
 });
 await Promise.all(tasks);
 return {record:copy(record),storageFailed};
}
// The normal success path accepts one complete fresh provider book plus exact
// child evidence, with an independent confirmation book. A cancel rejection
// may be benign if the exact child is already terminal. Never infer a fill
// from an acknowledgement or classify a child fill as this clean close.
function assessCoordinatedClose(record,book,evidence,confirmed){
 if(!validPlan(record)||!Number.isSafeInteger(record.sentAt)||record.sentAt<=0||
    !Array.isArray(record.results)||record.results.length!==3||record.results.some(s=>!outcomes.includes(s)))return 'unresolved';
 const sameScope=s=>s&&s.accountId===record.context.accountId&&s.contractId===record.context.contractId&&s.tickSize===record.context.tickSize&&Array.isArray(s.positions)&&Array.isArray(s.orders);
 if(!sameScope(book)||!sameScope(confirmed)||book.positions.length||book.orders.length||confirmed.positions.length||confirmed.orders.length)return 'unresolved';
 // Even with a flat book, lost close acknowledgement or competing child fill
 // remains a recovery/attribution issue. No automatic resubmission.
 const ack={command:{...record.requests[0],protectedClose:true,nativeGroupClose:true},context:record.context,sentAt:record.sentAt,acknowledged:record.results[0]==='acknowledged'};
 if(assess(ack,book,evidence)&&assess(ack,confirmed,evidence))return 'verified-flat';
 if(assess(ack,book,evidence,{cleanup:true})&&assess(ack,confirmed,evidence,{cleanup:true}))return 'flat-needs-recovery';
 return 'unresolved';
}
// Reuse the existing protected-close recovery shape, with all three
// requests and results attached as evidence, never as a replay plan.
function coordinatedRecoveryRecord(r){
 return {command:{...r.requests[0],protectedClose:true,nativeGroupClose:true},context:r.context,sentAt:r.sentAt,orderId:null,acknowledged:r.results[0]==='acknowledged',
  coordinatedClose:{schema:r.schema,requests:r.requests,results:r.results}};
}
function validCoordinatedRecovery(record){
 const b=record?.coordinatedClose,c=record?.context;
 return !!b&&Object.keys(b).length===3&&record.command?.route==='Position/closeContract'&&record.command.protectedClose===true&&record.command.nativeGroupClose===true&&record.orderId===null&&
  /^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(c?.contractId??'')&&validPlan({...b,context:{...c,activeContract:true}})&&
  JSON.stringify(b.requests[0].body)===JSON.stringify(record.command.body)&&Array.isArray(b.results)&&b.results.length===3&&b.results.every(s=>outcomes.includes(s))&&record.acknowledged===(b.results[0]==='acknowledged');
}
module.exports={planCoordinatedClose,dispatchCoordinatedClose,assessCoordinatedClose,coordinatedRecoveryRecord,validCoordinatedRecovery};
