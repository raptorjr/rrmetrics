// Coordinator for explicitly consented bounded Practice close.
// Separate documented public requests, NOT an atomic provider operation.
// Never use for funded accounts. Two-pair full close is a reviewed scenario candidate.
const {candidate,assess}=require('./practiceNativeGroupClose');
const {fingerprint}=require('./practiceNativeGroupInspector');
// Resolve eligibility lazily to avoid a cycle with the guarded engine.
const practiceEligibility=(accounts,accountId)=>require('./projectxPracticeExecution').practiceEligibility(accounts,accountId);
const id=n=>Number.isSafeInteger(n)&&n>0;
const copy=v=>JSON.parse(JSON.stringify(v));
const fail=()=>{throw Error('Coordinated close experiment unavailable. No order sent.');};
const outcomes=['pending','acknowledged','rejected','unknown'];
// One-unit close (P1), one-of-two reduction (P2), and explicit two-unit full close (v3).
// Each recovery schema retains its exact request shape.
function expectedRequests(c,retireTargetId,fullQuantity=1){
 if(!c||!id(c.accountId)||c.activeContract!==true||!Array.isArray(c.positions)||!Array.isArray(c.orders)||c.positions.length!==1)return null;
 const shape=candidate(c),qty=shape?.position.size;
 if(!shape||![1,2].includes(qty)||!shape.groups.every(g=>g.target.linkedOrderId===g.stop.id||g.stop.linkedOrderId===g.target.id))return null;
 const partial=retireTargetId!=null;
 if(partial&&(qty!==2||fullQuantity!==1||!id(retireTargetId))||!partial&&qty!==fullQuantity)return null;
 const groups=partial?shape.groups.filter(g=>g.target.id===retireTargetId):shape.groups;
 if(groups.length!==(partial?1:qty))return null;
 const {accountId,contractId}=c;
 return {schema:partial?'rr-native-coordinated-reduction-v2':qty===2?'rr-native-coordinated-multi-close-v3':'rr-native-coordinated-close-v1',
  requests:[partial?{route:'Position/partialCloseContract',body:{accountId,contractId,size:1}}:{route:'Position/closeContract',body:{accountId,contractId}},
   ...groups.flatMap(g=>[{route:'Order/cancel',body:{accountId,orderId:g.target.id}},{route:'Order/cancel',body:{accountId,orderId:g.stop.id}}])]};
}
function planCoordinatedClose(context,reviewedKey,retireTargetId=null,fullQuantity=1){
 if(!context||!Array.isArray(context.accounts)||!practiceEligibility(context.accounts,context.accountId)||
    !Array.isArray(context.positions)||!Array.isArray(context.orders)||typeof reviewedKey!=='string'||fingerprint(context)!==reviewedKey)return null;
 const expected=expectedRequests(context,retireTargetId,fullQuantity);
 if(!expected)return null;
 const {accountId,contractId,tickSize}=context;
 const pick=r=>Object.fromEntries(['id','accountId','contractId','type','side','size','status','fillVolume','averagePrice','parentOrderId','linkedOrderId','limitPrice','stopPrice','trailPrice','creationTimestamp','updateTimestamp'].filter(k=>r[k]!==undefined).map(k=>[k,r[k]]));
 return {...expected,context:{accountId,contractId,tickSize,activeContract:true,positions:context.positions.map(pick),orders:context.orders.map(pick)}};
}
function validPlan(plan){
 try{
  const partial=plan?.schema==='rr-native-coordinated-reduction-v2';
  const expected=expectedRequests(plan?.context,partial?plan?.requests?.[1]?.body?.orderId:null,plan?.schema==='rr-native-coordinated-multi-close-v3'?2:1);
  return !!expected&&plan.schema===expected.schema&&JSON.stringify(plan.requests)===JSON.stringify(expected.requests);
 }catch{return false;}
}
// Pending means the provider has not settled this request. It is not a
// rejection, an acknowledgement of execution, or permission to retry.
function classifyResponse(route,response){
 if(response?.success===true&&response.errorCode===0)return 'acknowledged';
 if(response?.success!==false||!Number.isInteger(response.errorCode))return 'unknown';
 const pendingCode={'Position/closeContract':6,'Position/partialCloseContract':7,'Order/cancel':4}[route];
 return response.errorCode===pendingCode?'pending':'rejected';
}
// Call only within a single owner-approved browser reservation. Integration
// must supply real durable storage and independently validated fresh state.
// The browser adapter binds these callbacks to the existing durable guard.
async function dispatchCoordinatedClose({context,reviewedKey,retireTargetId=null,fullQuantity=1,active,authorize,persist,send,now=Date.now}){
 if(![active,authorize,persist,send,now].every(f=>typeof f==='function')||!active())fail();
 const plan=planCoordinatedClose(context,reviewedKey,retireTargetId,fullQuantity);
 if(!plan||await authorize()!==true||!active()||!planCoordinatedClose(context,reviewedKey,retireTargetId,fullQuantity))fail();
 const sentAt=now();
 if(!Number.isSafeInteger(sentAt)||sentAt<=0)fail();
 const record={...plan,sentAt,results:plan.requests.map(()=> 'pending')};
 // Persist every intent before the first possible side effect.
 // Synchronous persistence is required, as with the existing Web Lock ledger.
 if(persist(copy(record))!==true)fail();
 // Never replay a partially completed batch. All calls start without
 // awaiting a response from another call; there is no price dependency.
 let storageFailed=false;
 const tasks=record.requests.map(async(request,i)=>{
  let status='unknown';
  try{
   const response=await send(request.route,{...request.body});
   status=classifyResponse(request.route,response);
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
 if(!['rr-native-coordinated-close-v1','rr-native-coordinated-multi-close-v3'].includes(record?.schema)||!validPlan(record)||!Number.isSafeInteger(record.sentAt)||record.sentAt<=0||
    !Array.isArray(record.results)||record.results.length!==record.requests.length||record.results.some(s=>!outcomes.includes(s)))return 'unresolved';
 const sameScope=s=>s&&s.accountId===record.context.accountId&&s.contractId===record.context.contractId&&s.tickSize===record.context.tickSize&&Array.isArray(s.positions)&&Array.isArray(s.orders);
 if(!sameScope(book)||!sameScope(confirmed)||book.positions.length||book.orders.length||confirmed.positions.length||confirmed.orders.length)return 'unresolved';
 // Even with a flat book, lost close acknowledgement or competing child fill
 // remains a recovery/attribution issue. No automatic resubmission.
 const ack={command:{...record.requests[0],protectedClose:true,nativeGroupClose:true},context:record.context,sentAt:record.sentAt,acknowledged:record.results[0]==='acknowledged'};
 if(assess(ack,book,evidence)&&assess(ack,confirmed,evidence))return 'verified-flat';
 if(assess(ack,book,evidence,{cleanup:true})&&assess(ack,confirmed,evidence,{cleanup:true}))return 'flat-needs-recovery';
 return 'unresolved';
}
// Reuse the existing protected-close recovery shape, with all
// requests and results attached as evidence, never as a replay plan.
function coordinatedRecoveryRecord(r){
 return {command:{...r.requests[0],protectedClose:true,nativeGroupClose:true},context:r.context,sentAt:r.sentAt,orderId:null,acknowledged:r.results[0]==='acknowledged',
  coordinatedClose:{schema:r.schema,requests:r.requests,results:r.results}};
}
function validCoordinatedRecovery(record){
 const b=record?.coordinatedClose,c=record?.context;
 return !!b&&Object.keys(b).length===3&&['Position/closeContract','Position/partialCloseContract'].includes(record.command?.route)&&record.command.protectedClose===true&&record.command.nativeGroupClose===true&&record.orderId===null&&
  /^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(c?.contractId??'')&&validPlan({...b,context:{...c,activeContract:true}})&&
  b.requests[0].route===record.command.route&&JSON.stringify(b.requests[0].body)===JSON.stringify(record.command.body)&&Array.isArray(b.results)&&b.results.length===b.requests.length&&b.results.every(s=>outcomes.includes(s))&&record.acknowledged===(b.results[0]==='acknowledged');
}
// The legacy native-group assessor can prove *a* pair retired. P2 must
// prove the selected pair retired and the other exact pair survived.
// Trade evidence is required even if the remaining average is unchanged.
function coordinatedReductionMatches(ack,state,evidence,tradeVerified=false){
 if(!validCoordinatedRecovery(ack)||ack.command.route!=='Position/partialCloseContract'||!tradeVerified||!assess(ack,state,evidence,{tradeVerified:true}))return false;
 const retired=new Set(ack.coordinatedClose.requests.slice(1).map(r=>r.body.orderId));
 return state.orders.length===2&&state.orders.every(o=>!retired.has(o.id))&&ack.context.orders.filter(o=>!retired.has(o.id)).every(o=>state.orders.some(r=>r.id===o.id));
}
module.exports={planCoordinatedClose,dispatchCoordinatedClose,assessCoordinatedClose,coordinatedRecoveryRecord,validCoordinatedRecovery,coordinatedReductionMatches,classifyResponse};
