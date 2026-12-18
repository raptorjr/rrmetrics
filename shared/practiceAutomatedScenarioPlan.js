// Finite automated Practice scenario vocabulary shared by the browser runner,
// the client preference restore and the server preference validator. Keep
// every validator on this one definition so a newly supported operation is
// never accepted by the runner but rejected (and silently lost) on save.
// Pure data validation only: no transport, credentials or execution.
const SCHEMA='rr-practice-automated-v1',RESULT_SCHEMA='rr-practice-automated-result-v1';
const SAFE_PENDING_REASONS=new Set(['working','target-not-known-working','position-changed','book-not-fully-working','scope-or-original-pair','incomplete-evidence','other-child-changed','unacknowledged']);
const coordinatedOp=op=>op==='coordinatedReduction'||op==='coordinatedClose';
const pendingKind=op=>op.startsWith('limit')?'limit':op.startsWith('stop')?'stop':op.startsWith('trail')?'trail':null;
const pendingEntry=op=>['limitEntry','stopEntry','trailEntry'].includes(op);
const pendingMove=op=>['limitMove','stopMove','trailMove'].includes(op);
const pendingResize=op=>['limitIncrease','limitDecrease','stopIncrease','stopDecrease'].includes(op);
const pendingCancel=op=>['limitCancel','stopCancel','trailCancel'].includes(op);
const bracketPendingEntry=op=>['bracketLimitEntry','bracketStopEntry'].includes(op);
const bracketPendingOp=op=>bracketPendingEntry(op)||op==='bracketCancel';
const ROUTES={bracketLimitEntry:'Order/place',bracketStopEntry:'Order/place',bracketCancel:'Order/cancel',limitIncrease:'Order/modify',limitDecrease:'Order/modify',stopIncrease:'Order/modify',stopDecrease:'Order/modify',trailEntry:'Order/place',trailMove:'Order/modify',trailCancel:'Order/cancel',coordinatedReduction:'Position/partialCloseContract',coordinatedClose:'Position/closeContract',marketEntry:'Order/place',marketClose:'Position/closeContract',limitEntry:'Order/place',limitMove:'Order/modify',limitCancel:'Order/cancel',stopEntry:'Order/place',stopMove:'Order/modify',stopCancel:'Order/cancel',nativeEntry:'Order/place',nativeMove:'Order/modify',nativeExit:'Order/modify'};
const OUTCOMES={bracketLimitEntry:'working',bracketStopEntry:'working',bracketCancel:'cancelled-with-linked-orders',limitIncrease:'modified',limitDecrease:'modified',stopIncrease:'modified',stopDecrease:'modified',trailEntry:'working',trailMove:'modified',trailCancel:'cancelled',coordinatedReduction:'protected-reduced',coordinatedClose:'protected-flat-confirmed',marketEntry:'filled',marketClose:'flat-confirmed',limitEntry:'working',limitMove:'modified',limitCancel:'cancelled',stopEntry:'working',stopMove:'modified',stopCancel:'cancelled',nativeEntry:'native-unit-filled',nativeMove:'native-unit-moved',nativeExit:'native-target-filled'};
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const keys=(o,k)=>plain(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const offset=n=>Number.isSafeInteger(n)&&n>=50&&n<=200;
const stop=(message)=>{throw Error(message);};
// Fixed local compile categories only, never copy arbitrary thrown text.
const COMPILE_REASONS=Object.freeze({
 'Unexpected account book.':'account-book',
 'Native scenario requires attested MGC Practice Auto OCO mode.':'native-readiness',
 'Expected flat or same-side complete native book.':'native-book',
 'Complete linked native pairs required.':'native-pairs',
 'Coordinated exit quantity mismatch.':'quantity',
 'Expected distinguishable native pairs.':'pair-prices',
 'Coordinated book unavailable.':'coordinated-book',
 'Bounded native target exit unavailable.':'target-exit',
 'No rank-preserving native move available.':'native-move',
 'Expected a completely flat account.':'account-not-flat',
 'Expected one unprotected position.':'position',
 'Expected one unfilled test limit.':'limit-order',
 'Fresh distinct non-marketable limit unavailable.':'limit-price',
 'Expected one unfilled test stop.':'stop-order',
 'Fresh distinct non-triggered stop unavailable.':'stop-price',
 'Expected one unchanged test pending order at the planned size.':'pending-size',
 'Expected one unfilled test trailing entry.':'trail-order',
 'Fresh distinct trailing level unavailable.':'trail-price',
 'Expected one pending bracket parent and two suspended children.':'pending-bracket-book',
 'Pending bracket entry requires a fresh non-triggered price.':'pending-bracket-price'
});
// Exact, fixed local categories only. Do not export arbitrary exception
// messages, provider bodies, IDs, or user data in the result or trace.
const REVIEW_FAILURE_REASONS=Object.freeze({
 'Automated scenario book changed. No order sent.':'scenario-book-changed',
 'Account or order state changed. Review again.':'reviewed-book-changed',
 'Trailing stop market or initial level changed. No order sent.':'trailing-market-changed',
 'Trailing modification requires an unchanged unfilled entry or a complete native linked exit pair, and a valid initial level.':'trailing-order-changed',
 'Trailing order changed. Review again.':'trailing-order-changed',
 'Practice confirmation expired.':'confirmation-expired',
 'Practice browser authorization unavailable.':'authorization-unavailable'
});
function parseAutomatedScenario(source){
 if(typeof source!=='string'||source.length>8000)stop('Scenario must be JSON under 8,000 characters.');
 let p;try{p=JSON.parse(source);}catch{stop('Invalid scenario JSON.');}
 if(!keys(p,['schema','name','steps'])||p.schema!==SCHEMA||typeof p.name!=='string'||!p.name.trim()||p.name.length>100||/[\x00-\x1f\x7f]/.test(p.name)||!Array.isArray(p.steps)||p.steps.length<2||p.steps.length>6)stop('Expected a version 1 automated scenario with 2–6 steps.');
 // The composite experiment is deliberately limited to a reviewed two-entry,
 // one-reduction, one-close sequence, not arbitrary scripted mutations.
 const coordinated=p.steps.some(s=>plain(s)&&coordinatedOp(s.op));
 if(coordinated&&(!['nativeEntry,nativeEntry,coordinatedReduction,coordinatedClose','nativeEntry,nativeEntry,coordinatedClose'].includes(p.steps.map(s=>s?.op).join(','))||p.steps[0].stopTicks===p.steps[1].stopTicks||p.steps[0].targetTicks===p.steps[1].targetTicks))stop('Coordinated scenario requires two distinguishable native entries and a full close, optionally after one reduction.');
 const sequence=p.steps.map(s=>s?.op).join(',');
 const bracketPending=p.steps.some(s=>plain(s)&&bracketPendingOp(s.op));
 if(bracketPending){
  if(!['bracketLimitEntry,bracketCancel','bracketStopEntry,bracketCancel'].includes(sequence)||!keys(p.steps[0],['op','side','offsetTicks','stopKind','stopTicks','targetTicks'])||!['buy','sell'].includes(p.steps[0].side)||!offset(p.steps[0].offsetTicks)||!['fixed','trailing'].includes(p.steps[0].stopKind)||![p.steps[0].stopTicks,p.steps[0].targetTicks].every(n=>Number.isSafeInteger(n)&&n>=100&&n<=500)||!keys(p.steps[1],['op']))stop('Pending bracket scenario requires a one-unit limit or stop entry, fixed/trailing SL and TP at 100–500 ticks, then parent cancellation.');
  return Object.freeze({...p,steps:Object.freeze(p.steps.map(s=>Object.freeze({...s})))});
 }
 const quantityScenario=p.steps.some(s=>plain(s)&&pendingResize(s.op));
 const stopScenario=p.steps.some(s=>plain(s)&&typeof s.op==='string'&&pendingKind(s.op)==='stop');
 const trailScenario=p.steps.some(s=>plain(s)&&typeof s.op==='string'&&pendingKind(s.op)==='trail');
 if(quantityScenario&&!['limitEntry,limitMove,limitIncrease,limitDecrease,limitCancel','stopEntry,stopMove,stopIncrease,stopDecrease,stopCancel'].includes(sequence))stop('Quantity scenario requires one pending entry, price move, increase to two, decrease to one and cancellation.');
 if(!quantityScenario&&stopScenario&&sequence!=='stopEntry,stopMove,stopCancel')stop('Stop scenario requires one entry, price move and cancellation.');
 if(trailScenario&&sequence!=='trailEntry,trailMove,trailCancel')stop('Trailing scenario requires one entry, distance move and cancellation.');
 let state='flat',seen=new Set(),nativeQty=0,nativeSide=null;
 const native=p.steps.some(s=>plain(s)&&['nativeEntry','nativeMove','nativeExit'].includes(s.op));
 for(const s of p.steps){
  if(native){
   if(!plain(s)||!['nativeEntry','nativeMove','nativeExit','coordinatedReduction','coordinatedClose'].includes(s.op))stop('Native scenarios cannot mix with ordinary orders.');
   if(s.op==='nativeEntry'){
    if(!keys(s,['op','side','stopTicks','targetTicks'])||!['buy','sell'].includes(s.side)||![s.stopTicks,s.targetTicks].every(n=>Number.isSafeInteger(n)&&n>=100&&n<=500)||nativeQty>=2||seen.has('nativeExit')||nativeSide&&nativeSide!==s.side)stop('Native entry requires same side, 100–500 tick distances and at most two units before exits.');
    nativeSide=s.side;nativeQty++;
   }else if(s.op==='nativeMove'){
    if(!keys(s,['op','exitKind','offsetTicks'])||!['target','stop'].includes(s.exitKind)||!offset(s.offsetTicks)||!nativeQty||seen.has('move-'+s.exitKind)||seen.has('nativeExit'))stop('Native move requires a working pair, one move per exit kind, and 50–200 tick distance.');
    seen.add('move-'+s.exitKind);
   }else if(coordinatedOp(s.op)){if(!keys(s,['op'])||(s.op==='coordinatedReduction'?nativeQty!==2:![1,2].includes(nativeQty)))stop('Coordinated exit quantity mismatch.');nativeQty=s.op==='coordinatedReduction'?nativeQty-1:0;seen.add('nativeExit');}
   else{if(!keys(s,['op'])||!nativeQty)stop('Native exit requires an open native unit.');nativeQty--;seen.add('nativeExit');}
   continue;
  }
  if(!plain(s)||!Object.hasOwn(ROUTES,s.op)||seen.has(s.op))stop('Unknown or repeated operation.');
  seen.add(s.op);
  const entry=s.op==='marketEntry'||pendingEntry(s.op),limit=pendingEntry(s.op)||pendingMove(s.op);
  if(!keys(s,['op',...(entry?['side']:[]),...(limit?['offsetTicks']:[])])||entry&&!['buy','sell'].includes(s.side)||limit&&!offset(s.offsetTicks))stop('Invalid operation fields or pending distance (50–200 ticks).');
  const kind=pendingKind(s.op),before=s.op==='marketEntry'||pendingEntry(s.op)?'flat':s.op==='marketClose'?'position':kind;
  if(state!==before)stop('Invalid scenario sequence.');
  state=s.op==='marketEntry'?'position':s.op==='marketClose'||pendingCancel(s.op)?'flat':kind;
 }
 if(nativeQty!==0||state!=='flat')stop('Scenario must finish flat with no orders.');
 return Object.freeze({...p,steps:Object.freeze(p.steps.map(s=>Object.freeze({...s})))});
}
// Historical diagnostic result only; never authority for execution. Admit
// only the finite numeric/boolean/vocabulary fields the runner writes.
const PROVIDER_ROUTES=['Account/search','Contract/search','Contract/searchById','History/retrieveBars','Order/v2/query','Position/searchOpen','Order/searchById','Order/searchOpen','Order/search','Trade/search','Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract','Auth/loginKey'];
const RESULT_NUMBERS=['previewMs','preflightMs','authorizationMs','providerMs','verificationAttempts','verificationMs','previousQuantity','currentQuantity','workingOrders','previousOrderQuantity','currentOrderQuantity','suspendedChildOrders','expectedTrailTicks','actualTrailTicks','targetStatus','siblingStatus','targetFillVolume','siblingFillVolume','targetLimitOffsetTicks','requests','totalMs'];
const FAILURE_STAGES=['compile','preview','confirmation','submission','verification'];
const FAILURE_REASONS=new Set([...Object.values(COMPILE_REASONS),...Object.values(REVIEW_FAILURE_REASONS),'compile-unclassified']);
const RESULT_OUTCOMES=new Set(Object.values(OUTCOMES));
const boundedNumber=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1000000;
function validScenarioResult(result,plan){
 if(!plain(result)||!plan||Object.keys(result).some(k=>!['schema','name','status','message','steps','durationMs','lateVerification'].includes(k))||result.schema!==RESULT_SCHEMA||result.name!==plan.name||!['passed','stopped'].includes(result.status)||typeof result.message!=='string'||result.message.length>300||!boundedNumber(result.durationMs)||result.durationMs<0||!Array.isArray(result.steps)||result.steps.length>plan.steps.length)return false;
 if(result.status==='passed'&&result.steps.length!==plan.steps.length)return false;
 for(let i=0;i<result.steps.length;i++){
  const row=result.steps[i];
  if(!plain(row)||row.step!==i+1||row.operation!==plan.steps[i].op||!['passed','stopped'].includes(row.status)||row.status==='stopped'&&(result.status==='passed'||i!==result.steps.length-1))return false;
  for(const [key,value] of Object.entries(row)){
   if(['step','operation','status'].includes(key))continue;
   if(RESULT_NUMBERS.includes(key)){if(value!==null&&(!boundedNumber(value)||key!=='targetLimitOffsetTicks'&&value<0))return false;continue;}
   if(['acknowledged','locked','targetRepricedWorking'].includes(key)&&typeof value==='boolean')continue;
   if(key==='targetPendingReason'&&SAFE_PENDING_REASONS.has(value))continue;
   if(key==='outcome'&&RESULT_OUTCOMES.has(value))continue;
   if(key==='failureStage'&&FAILURE_STAGES.includes(value))continue;
   if(key==='failureReason'&&FAILURE_REASONS.has(value))continue;
   if(key==='requestsByRoute'&&plain(value)&&Object.entries(value).every(([route,n])=>PROVIDER_ROUTES.includes(route)&&Number.isSafeInteger(n)&&n>=0&&n<=1000000))continue;
   return false;
  }
 }
 if(result.lateVerification!==undefined){
  const late=result.lateVerification,last=result.steps.at(-1);
  if(result.status!=='stopped'||last?.operation!=='nativeExit'||last?.locked!==true||!keys(late,['outcome','elapsedAfterStopMs','currentQuantity','workingOrders'])||late.outcome!=='native-target-filled'||!Number.isSafeInteger(late.elapsedAfterStopMs)||late.elapsedAfterStopMs<0||!['currentQuantity','workingOrders'].every(k=>boundedNumber(late[k])&&late[k]>=0))return false;
 }
 return true;
}
// The owner's last valid scenario source is the durable value; its result
// is optional evidence. An unrestorable result (older/newer vocabulary,
// truncated report) is dropped to null and never discards a valid source.
function practiceScenarioPreference(value){
 if(!keys(value,['source','result'])||typeof value.source!=='string')return null;
 let plan;try{plan=parseAutomatedScenario(value.source);}catch{return null;}
 return {source:value.source,result:value.result!==null&&validScenarioResult(value.result,plan)?value.result:null};
}
module.exports={SCHEMA,RESULT_SCHEMA,SAFE_PENDING_REASONS,COMPILE_REASONS,REVIEW_FAILURE_REASONS,ROUTES,OUTCOMES,coordinatedOp,pendingKind,pendingEntry,pendingMove,pendingResize,pendingCancel,bracketPendingEntry,bracketPendingOp,plain,keys,offset,parseAutomatedScenario,validScenarioResult,practiceScenarioPreference};
