// Finite, locally initiated Practice scenario orchestration. No transport,
// credentials, timers that send orders, eval, arbitrary provider routes or retries.
const {nativeMoveBook,planMove,movePriceValid}=require('./practiceNativeUnitMove');
const {nativeCloseState,nativeCloseUnitAction,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
const {targetPriceValid}=require('./practiceNativeGroupClose');
const {bracketChildrenMatch,signedBracketFields,pendingChildPricesReported}=require('./practiceNativeBrackets');
const {distanceTicks,trailLevelTicks,standaloneTrailReviewKey,MAX_TRAIL_TICKS}=require('./practiceTrailingStop');
const {verificationFailure}=require('./practiceQuietVerification');
const {LEG_OUTCOMES,MAX_THROUGH_TICKS,legBook,legBookKey,fullPair,resizedPair}=require('./practiceLegDiscovery');
const SCHEMA='rr-practice-automated-v1',MAX_MS=60000;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const SAFE_PENDING_REASONS=new Set(['working','target-not-known-working','position-changed','book-not-fully-working','scope-or-original-pair','incomplete-evidence','other-child-changed','unacknowledged']);
// Bounded read-only observation, never a retry of the mutation. The first
// unresolved read can straddle provider order events; extend only while the
// exact protected book remains known (including a bounded provider reprice).
// About 15 s of read-only waiting in total: a provider-repriced take-profit can rest
// at the last price and fill several seconds later in a quiet market (ORDER-06).
const VERIFY_DELAYS=Object.freeze([150,...Array(7).fill(2000)]);
async function observeScenarioResult({adapter,nativeExit,legExit=false,alive,delay,trace,operation,clock,onRead}){
 let result,details={},attempts=0;
 const read=async()=>{attempts++;trace.record('verify-start',{operation,attempt:attempts});const at=clock();result=await adapter.reconcile();details=adapter.diagnostic?.()??{};trace.record('verify-end',{operation,...details,reason:details.targetPendingReason,outcome:result?.outcome,locked:result?.locked,verificationMs:clock()-at,attempt:attempts});onRead(result,details,attempts);};
 await read();
 const canRead=()=>nativeExit&&result?.locked===true&&!result.outcome&&alive()&&adapter.canRetry?.()===true&&!adapter.rateLimited?.();
 for(const ms of VERIFY_DELAYS){
  // A resized leg resting at the last price may fill a few seconds later.
  if(!canRead()||!legExit&&ms===2000&&details.targetStillWorking!==true&&details.targetRepricedWorking!==true)break;
  trace.record('verify-wait',{operation,delayMs:ms});await delay(ms);if(!canRead())break;await read();
 }
 return result;
}
// Local-only correlation for a later authoritative reconciliation. Never
// persist the account/order identifiers or interpret a wake as proof.
function pendingScenarioExitKey(result,record){
 const row=result?.steps?.at(-1),c=record?.context,b=record?.command?.body;
 if(result?.status!=='stopped'||row?.operation!=='nativeExit'||row.status!=='stopped'||row.acknowledged!==true||row.locked!==true||record?.acknowledged!==true||record.command?.nativeTargetExit!==true||record.command?.protectedClose!==true||record.command?.route!=='Order/modify'||!Number.isFinite(record.sentAt)||!Number.isSafeInteger(record.orderId)||record.orderId!==b?.orderId||!c||!Number.isSafeInteger(c.accountId)||typeof c.contractId!=='string'||c.positions?.length!==1||c.positions[0].size!==row.previousQuantity)return null;
 return JSON.stringify([c.accountId,c.contractId,record.orderId,record.sentAt]);
}
function lateScenarioResult(result,key,record,verified,diagnostic,elapsedAfterStopMs){
 if(!key||key!==pendingScenarioExitKey(result,record)||result.lateVerification||verified?.outcome!=='native-target-filled'||verified.locked!==false||!Number.isFinite(elapsedAfterStopMs)||elapsedAfterStopMs<0)return null;
 // The guarded public reconcile adapter returns only outcome/lock; its
 // diagnostic is derived from the same authoritative whole-account read.
 const previous=record.context.positions[0].size,quantity=previous-1;
 if(diagnostic?.nativeTargetExit!==true||diagnostic.outcome!==verified.outcome||diagnostic.singlePairExitObserved!==true||diagnostic.previousQuantity!==previous||diagnostic.currentQuantity!==quantity||diagnostic.accountWorkingOrders!==2*quantity||diagnostic.accountOpenPositions!==(quantity?1:0))return null;
 return {...result,lateVerification:{outcome:'native-target-filled',elapsedAfterStopMs:Math.round(elapsedAfterStopMs),currentQuantity:quantity,workingOrders:diagnostic.accountWorkingOrders}};
}
const coordinatedOp=op=>op==='coordinatedReduction'||op==='coordinatedClose';
const pendingKind=op=>op.startsWith('limit')?'limit':op.startsWith('stop')?'stop':op.startsWith('trail')?'trail':null;
const pendingEntry=op=>['limitEntry','stopEntry','trailEntry'].includes(op);
const pendingMove=op=>['limitMove','stopMove','trailMove'].includes(op);
const pendingResize=op=>['limitIncrease','limitDecrease','stopIncrease','stopDecrease'].includes(op);
const pendingCancel=op=>['limitCancel','stopCancel','trailCancel'].includes(op);
const bracketPendingEntry=op=>['bracketLimitEntry','bracketStopEntry','bracketStopTrigger'].includes(op);
// Discovery: a native stop entry close to the market, watched read-only until it triggers.
const TRIGGER_REASONS=Object.freeze(['stop-not-triggered','trigger-book-unexpected','trigger-distance-mismatch','trigger-watch-unclassified']);
// Owner-approved strict rule (2026-12-21, from ORDER-09 evidence): after the
// trigger both children are anchored to the actual fill. TP exactly fill ±
// targetTicks; fixed SL exactly fill ∓ stopTicks; a trailing SL has the signed
// requested distance and a live level between the fill and at most
// TRAIL_ANCHOR_SLACK_TICKS beyond the requested distance (the provider anchors
// a new trailing stop to the last price; ORDER-07 showed up to 3 ticks).
const TRAIL_ANCHOR_SLACK_TICKS=3;
function triggeredDistancesMatch(view,step,tick){
 const fill=view.position.averagePrice,dir=step.side==='buy'?1:-1,ticks=(a,b)=>(a-b)/tick,on=v=>Math.abs(v-Math.round(v))<0.01;
 const target=ticks(view.target.limitPrice,fill);
 if(!on(target)||Math.round(target)!==dir*step.targetTicks)return false;
 const stop=ticks(view.stop.stopPrice,fill);
 if(!positive(view.stop.stopPrice)||!on(stop))return false;
 if(step.stopKind==='fixed')return Math.round(stop)===-dir*step.stopTicks;
 const t=view.stop.trailPrice,childSign=view.stop.side===1?-1:1;
 if(typeof t!=='number'||!Number.isFinite(t)||!on(t/tick)||Math.round(t/tick)!==childSign*step.stopTicks)return false;
 const away=-dir*Math.round(stop);
 return away>=1&&away<=step.stopTicks+TRAIL_ANCHOR_SLACK_TICKS;
}
const bracketPendingOp=op=>bracketPendingEntry(op)||op==='bracketCancel';
const legOp=op=>op==='bracketPairEntry'||op==='legResize'||op==='legExit';
const LEG_SEQUENCE='bracketPairEntry,legResize,legExit';
const legPlan=plan=>plan.steps.map(s=>s.op).join(',')===LEG_SEQUENCE;
const usesNativeScenario=plan=>plan.steps.some(s=>s.op==='bracketStopTrigger'||s.op==='bracketPairEntry'||s.op==='nativeEntry'||s.op==='nativeFillEntry'||s.op==='bracketFillEntry'||bracketPendingOp(s.op));
const ROUTES={bracketStopTrigger:'Order/place',bracketPairEntry:'Order/place',legResize:'Order/modify',legExit:'Order/modify',bracketLimitEntry:'Order/place',bracketStopEntry:'Order/place',bracketCancel:'Order/cancel',limitIncrease:'Order/modify',limitDecrease:'Order/modify',stopIncrease:'Order/modify',stopDecrease:'Order/modify',trailEntry:'Order/place',trailMove:'Order/modify',trailCancel:'Order/cancel',coordinatedReduction:'Position/partialCloseContract',coordinatedClose:'Position/closeContract',marketEntry:'Order/place',marketClose:'Position/closeContract',limitEntry:'Order/place',limitMove:'Order/modify',limitCancel:'Order/cancel',stopEntry:'Order/place',stopMove:'Order/modify',stopCancel:'Order/cancel',nativeEntry:'Order/place',nativeMove:'Order/modify',nativeExit:'Order/modify',nativeFillEntry:'Order/place',bracketFillEntry:'Order/place'};
const OUTCOMES={bracketStopTrigger:'working',bracketPairEntry:'filled',bracketLimitEntry:'working',bracketStopEntry:'working',bracketCancel:'cancelled-with-linked-orders',limitIncrease:'modified',limitDecrease:'modified',stopIncrease:'modified',stopDecrease:'modified',trailEntry:'working',trailMove:'modified',trailCancel:'cancelled',coordinatedReduction:'protected-reduced',coordinatedClose:'protected-flat-confirmed',marketEntry:'filled',marketClose:'flat-confirmed',limitEntry:'working',limitMove:'modified',limitCancel:'cancelled',stopEntry:'working',stopMove:'modified',stopCancel:'cancelled',nativeEntry:'native-unit-filled',nativeMove:'native-unit-moved',nativeExit:'native-target-filled',nativeFillEntry:'native-unit-filled',bracketFillEntry:'filled'};
// Discovery steps accept any of their fixed observation classes.
const outcomeOk=(op,o)=>op==='legResize'?LEG_OUTCOMES.resize.includes(o):op==='legExit'?LEG_OUTCOMES.exit.includes(o):o===OUTCOMES[op];
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const keys=(o,k)=>plain(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const id=n=>Number.isSafeInteger(n)&&n>0;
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
 'Pending bracket entry requires a fresh non-triggered price.':'pending-bracket-price',
 'Expected one filled two-contract native pair.':'leg-pair',
 'Expected the resized one-contract target with its stop.':'leg-resized-pair'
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
 'Practice browser authorization unavailable.':'authorization-unavailable',
 'Leg discovery requires the exact reviewed two-contract native pair. No order sent.':'leg-book-mismatch',
 'Reviewed operation differs from plan.':'reviewed-route-differs'
});
// RR's own fixed failure sentences (no digits, no provider payload) may be
// shown as a detail for an unclassified stop so the next run is diagnosable.
const localFailureDetail=m=>typeof m==='string'&&m.length<=160&&/^[A-Z][A-Za-z ,.'()/–-]*\.$/.test(m)&&!/\d/.test(m)?m:null;
function parseAutomatedScenario(source){
 if(typeof source!=='string'||source.length>8000)stop('Scenario must be JSON under 8,000 characters.');
 let p;try{p=JSON.parse(source);}catch{stop('Invalid scenario JSON.');}
 if(!keys(p,['schema','name','steps'])||p.schema!==SCHEMA||typeof p.name!=='string'||!p.name.trim()||p.name.length>100||/[\x00-\x1f\x7f]/.test(p.name)||!Array.isArray(p.steps)||p.steps.length<1||p.steps.length>6||p.steps.length<2&&!(plain(p.steps[0])&&['bracketFillEntry','bracketStopTrigger'].includes(p.steps[0].op)))stop('Expected a version 1 automated scenario with 2–6 steps.');
 // The composite experiment is deliberately limited to a reviewed two-entry,
 // one-reduction, one-close sequence, not arbitrary scripted mutations.
 const coordinated=p.steps.some(s=>plain(s)&&coordinatedOp(s.op));
 if(coordinated&&(!['nativeEntry,nativeEntry,coordinatedReduction,coordinatedClose','nativeEntry,nativeEntry,coordinatedClose'].includes(p.steps.map(s=>s?.op).join(','))||p.steps[0].stopTicks===p.steps[1].stopTicks||p.steps[0].targetTicks===p.steps[1].targetTicks))stop('Coordinated scenario requires two distinguishable native entries and a full close, optionally after one reduction.');
 const sequence=p.steps.map(s=>s?.op).join(',');
 // Leg discovery: one two-contract native pair, resize its TP to one,
 // then fill that one. RR records the provider's reaction and never cleans up.
 if(p.steps.some(s=>plain(s)&&legOp(s.op))){
  if(sequence!==LEG_SEQUENCE||!keys(p.steps[0],['op','side','stopTicks','targetTicks'])||!['buy','sell'].includes(p.steps[0].side)||![p.steps[0].stopTicks,p.steps[0].targetTicks].every(n=>Number.isSafeInteger(n)&&n>=100&&n<=500)||!keys(p.steps[1],['op'])||!keys(p.steps[2],['op']))stop('Leg discovery requires a two-contract market entry with fixed SL and TP at 100–500 ticks, a TP resize and a TP exit.');
  return Object.freeze({...p,steps:Object.freeze(p.steps.map(s=>Object.freeze({...s})))});
 }
 if(p.steps.some(s=>plain(s)&&s.op==='bracketStopTrigger')){
  const s0=p.steps[0];
  if(sequence!=='bracketStopTrigger'||!keys(s0,['op','side','offsetTicks','stopKind','stopTicks','targetTicks','waitSeconds'])||!['buy','sell'].includes(s0.side)||!Number.isSafeInteger(s0.offsetTicks)||s0.offsetTicks<3||s0.offsetTicks>20||!['fixed','trailing'].includes(s0.stopKind)||![s0.stopTicks,s0.targetTicks].every(n=>Number.isSafeInteger(n)&&n>=100&&n<=500)||!Number.isSafeInteger(s0.waitSeconds)||s0.waitSeconds<5||s0.waitSeconds>40)stop('Triggered stop scenario requires one native stop entry 3–20 ticks from the market, fixed/trailing SL and TP at 100–500 ticks, and a 5–40 second trigger wait.');
  return Object.freeze({...p,steps:Object.freeze(p.steps.map(s=>Object.freeze({...s})))});
 }
 const bracketPending=p.steps.some(s=>plain(s)&&bracketPendingOp(s.op));
 if(bracketPending){
  if(!['bracketLimitEntry,bracketCancel','bracketStopEntry,bracketCancel'].includes(sequence)||!keys(p.steps[0],['op','side','offsetTicks','stopKind','stopTicks','targetTicks'])||!['buy','sell'].includes(p.steps[0].side)||!offset(p.steps[0].offsetTicks)||!['fixed','trailing'].includes(p.steps[0].stopKind)||![p.steps[0].stopTicks,p.steps[0].targetTicks].every(n=>Number.isSafeInteger(n)&&n>=100&&n<=500)||!keys(p.steps[1],['op']))stop('Pending bracket scenario requires a one-unit limit or stop entry, fixed/trailing SL and TP at 100–500 ticks, then parent cancellation.');
  return Object.freeze({...p,steps:Object.freeze(p.steps.map(s=>Object.freeze({...s})))});
 }
 // Discovery plan: one market entry with a native trailing SL and TP. The
 // existing exact filled-bracket verifier checks it; the position and its two
 // protective orders are deliberately left for the owner to close in TopstepX.
 if(p.steps.some(s=>plain(s)&&s.op==='bracketFillEntry')){
  if(sequence!=='bracketFillEntry'||!keys(p.steps[0],['op','side','stopTicks','targetTicks'])||!['buy','sell'].includes(p.steps[0].side)||![p.steps[0].stopTicks,p.steps[0].targetTicks].every(n=>Number.isSafeInteger(n)&&n>=100&&n<=500))stop('Filled trailing bracket scenario requires exactly one market entry with a trailing SL and TP at 100–500 ticks.');
  return Object.freeze({...p,steps:Object.freeze(p.steps.map(s=>Object.freeze({...s})))});
 }
 if(p.steps.some(s=>plain(s)&&s.op==='nativeFillEntry')){
  if(sequence!=='nativeFillEntry,nativeExit'||!keys(p.steps[0],['op','side','offsetTicks','stopTicks','targetTicks'])||!['buy','sell'].includes(p.steps[0].side)||!offset(p.steps[0].offsetTicks)||![p.steps[0].stopTicks,p.steps[0].targetTicks].every(n=>Number.isSafeInteger(n)&&n>=100&&n<=500)||!keys(p.steps[1],['op']))stop('Filled bracket scenario requires one marketable fixed-SL entry (50–200 ticks through the market, SL and TP at 100–500 ticks) followed by a native target exit.');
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
// A pending native parent is not an active position or an active bracket.
// Admit only its isolated, exactly linked, priced suspended book. The
// entry reconciler separately verifies the requested distances.
function pendingBracketCheck(b){
 if(!b||b.activeContract!==true||!Array.isArray(b.positions)||b.positions.length!==0||!Array.isArray(b.orders)||b.orders.length!==3||new Set(b.orders.map(o=>o?.id)).size!==3)return {gate:'bracket-book-shape'};
 const parents=b.orders.filter(o=>o?.parentOrderId==null),parent=parents[0];
 if(parents.length!==1||!parent||![1,4].includes(parent.type)||![0,1].includes(parent.side)||![1,6].includes(parent.status)||parent.linkedOrderId!=null||!positive(parent.type===1?parent.limitPrice:parent.stopPrice))return {gate:'bracket-parent-shape'};
 const children=b.orders.filter(o=>o!==parent),target=children.find(o=>o?.type===1),sl=children.find(o=>[4,5].includes(o?.type));
 if(!target||!sl)return {gate:'bracket-child-missing'};
 // Suspended children of a resting parent may have no price yet; a price that is reported must be valid.
 const missing=v=>v==null||v===0;
 if(!(missing(target.limitPrice)||positive(target.limitPrice))||!(sl.type===4?missing(sl.stopPrice)||positive(sl.stopPrice):missing(sl.trailPrice)||distanceTicks(sl.side===1?-sl.trailPrice:sl.trailPrice,b.tickSize)!==null&&distanceTicks(sl.side===1?-sl.trailPrice:sl.trailPrice,b.tickSize)<=MAX_TRAIL_TICKS))return {gate:'bracket-child-price-invalid'};
 if(b.orders.some(o=>!o||!id(o.id)||o.accountId!==b.accountId||o.contractId!==b.contractId||o.size!==1||o.fillVolume!==0))return {gate:'bracket-order-scope'};
 if(children.some(o=>o.parentOrderId!==parent.id||o.status!==8||o.side!==1-parent.side)||target.linkedOrderId!=null&&target.linkedOrderId!==sl.id||sl.linkedOrderId!=null&&sl.linkedOrderId!==target.id)return {gate:'bracket-child-link'};
 return {view:{parent,children}};
}
// Single source of truth: the diagnostic gate name comes from the same
// checks that admit the book, so it can never disagree with the verifier.
function pendingBracketBook(b){return pendingBracketCheck(b).view??null;}
// One filled unit protected by a native linked pair whose stop is trailing
// (type 5) and whose target is a limit. Used only by the discovery plan.
function trailingFilledBook(b){
 if(!b||b.activeContract!==true||!id(b.accountId)||typeof b.contractId!=='string'||!positive(b.tickSize)||!Array.isArray(b.positions)||!Array.isArray(b.orders)||b.positions.length!==1||b.orders.length!==2)return null;
 const p=b.positions[0],stop=b.orders.find(o=>o?.type===5),target=b.orders.find(o=>o?.type===1);
 if(!stop||!target||p.accountId!==b.accountId||p.contractId!==b.contractId||!id(p.id)||p.size!==1||![1,2].includes(p.type)||!positive(p.averagePrice))return null;
 const side=p.type===1?1:0,parent=stop.parentOrderId;
 const ok=o=>o.accountId===b.accountId&&o.contractId===b.contractId&&id(o.id)&&o.side===side&&o.size===1&&o.status===1&&o.fillVolume===0&&id(o.parentOrderId)&&o.parentOrderId===parent;
 // The provider links the target to the stop; either direction is a valid link,
 // as in the fixed native group inspector. A contradicting link is not.
 if(!ok(stop)||!ok(target)||stop.linkedOrderId!=null&&stop.linkedOrderId!==target.id||target.linkedOrderId!=null&&target.linkedOrderId!==stop.id||stop.linkedOrderId==null&&target.linkedOrderId==null)return null;
 return {position:p,stop,target,parentId:parent};
}
// One filled unit protected by both children of one native parent: a fixed
// (type 4) or trailing (type 5) stop and a limit target, linked one way or both.
function triggeredBracketBook(b,stopKind){
 if(stopKind==='trailing')return trailingFilledBook(b);
 if(!b||b.activeContract!==true||!id(b.accountId)||typeof b.contractId!=='string'||!positive(b.tickSize)||!Array.isArray(b.positions)||!Array.isArray(b.orders)||b.positions.length!==1||b.orders.length!==2)return null;
 const p=b.positions[0],stop=b.orders.find(o=>o?.type===4),target=b.orders.find(o=>o?.type===1);
 if(!stop||!target||p.accountId!==b.accountId||p.contractId!==b.contractId||!id(p.id)||p.size!==1||![1,2].includes(p.type)||!positive(p.averagePrice))return null;
 const side=p.type===1?1:0,parent=stop.parentOrderId;
 const ok=o=>o.accountId===b.accountId&&o.contractId===b.contractId&&id(o.id)&&o.side===side&&o.size===1&&o.status===1&&o.fillVolume===0&&id(o.parentOrderId)&&o.parentOrderId===parent;
 if(!ok(stop)||!ok(target)||!positive(stop.stopPrice)||!positive(target.limitPrice)||stop.linkedOrderId!=null&&stop.linkedOrderId!==target.id||target.linkedOrderId!=null&&target.linkedOrderId!==stop.id||stop.linkedOrderId==null&&target.linkedOrderId==null)return null;
 return {position:p,stop,target,parentId:parent};
}
// Fixed observation fields of a filled bracket: signs, tick counts, booleans
// and statuses relative to the fill and (for a triggered stop) the trigger
// price. No prices or IDs.
function filledChildEvidence(st,trigger){
 const out={},tick=st?.tickSize,pos=st?.positions?.length===1?st.positions[0]:null;
 const stop=st?.orders?.find(o=>[4,5].includes(o?.type)&&o.parentOrderId!=null),target=st?.orders?.find(o=>o?.type===1&&o.parentOrderId!=null);
 const ticks=(a,b)=>typeof a==='number'&&typeof b==='number'&&Number.isFinite(a)&&Number.isFinite(b)&&positive(tick)?Math.round((a-b)/tick):null;
 if(pos&&positive(trigger))out.triggerFillOffsetTicks=ticks(pos.averagePrice,trigger);
 if(stop){
  out.trailChildStatus=stop.status;out.stopChildType=stop.type;
  if(stop.type===5){const t=stop.trailPrice;out.trailChildSign=typeof t!=='number'||!Number.isFinite(t)?'missing':t<0?'negative':t>0?'positive':'zero';out.trailChildTicks=typeof t==='number'&&Number.isFinite(t)&&positive(tick)?Math.round(Math.abs(t)/tick):null;}
  out.trailChildHasStopPrice=typeof stop.stopPrice==='number'&&Number.isFinite(stop.stopPrice)&&stop.stopPrice>0;
  out.trailChildStopOffsetTicks=pos?ticks(stop.stopPrice,pos.averagePrice):null;
  if(positive(trigger))out.stopFromTriggerTicks=ticks(stop.stopPrice,trigger);
  out.stopLinksTarget=target?stop.linkedOrderId===target.id:false;
 }
 if(target){out.targetChildStatus=target.status;out.targetChildOffsetTicks=pos?ticks(target.limitPrice,pos.averagePrice):null;if(positive(trigger))out.targetFromTriggerTicks=ticks(target.limitPrice,trigger);out.targetLinksStop=stop?target.linkedOrderId===stop.id:false;}
 return out;
}
// Read-only watch after a verified pending stop bracket: no request but the
// whole-account read, until the same parent triggers into a protected
// position, the book changes otherwise, or the wait ends.
async function watchStopTrigger({adapter,step,ack,action,delay,clock,check,trace,operation,row}){
 const until=clock()+step.waitSeconds*1000,started=clock();let reads=0;
 for(;;){
  check();await delay(1000);check();
  const b=await adapter.readBook();reads++;check();
  const pending=pendingBracketBook(b);
  if(pending&&pending.parent.id===ack.orderId){if(clock()>=until)throw Object.assign(Error('Stop entry did not trigger within the wait. It is still working: cancel it in TopstepX.'),{triggerReason:'stop-not-triggered'});continue;}
  row.triggerReads=reads;row.triggerMs=Math.round(clock()-started);
  Object.assign(row,filledChildEvidence(b,action.price));
  const view=triggeredBracketBook(b,step.stopKind);
  trace.record('verify-end',{operation,attempt:reads,verificationMs:row.triggerMs,locked:false,outcome:view?'filled':'unknown'});
  if(!view||view.parentId!==ack.orderId||view.position.type!==(step.side==='buy'?1:2))throw Object.assign(Error('Triggered book is not the expected protected position. Check TopstepX.'),{triggerReason:'trigger-book-unexpected'});
  if(!triggeredDistancesMatch(view,step,b.tickSize))throw Object.assign(Error('Triggered protection is not at the requested distances from the fill. Check TopstepX.'),{triggerReason:'trigger-distance-mismatch'});
  return b;
 }
}
function scenarioBookKey(b){return baseScenarioBookKey(b)??legBookKey(b);}
function baseScenarioBookKey(b){
 if(!b||b.activeContract!==true||!id(b.accountId)||typeof b.contractId!=='string'||!positive(b.tickSize)||!Array.isArray(b.positions)||!Array.isArray(b.orders)||b.positions.length>1||b.orders.length>4)return null;
 if(b.positions.length&&b.orders.length){
  const trailing=trailingFilledBook(b);
  if(trailing)return JSON.stringify([b.accountId,b.contractId,b.tickSize,trailing.position.id,trailing.position.type,trailing.parentId,trailing.stop.id,trailing.target.id,trailing.target.limitPrice]);
  const native=nativeMoveBook(b);if(!native||!b.activeContract||native.shape.position.size>2)return null;
  return JSON.stringify([native.key,b.orders.map(o=>[o.id,o.updateTimestamp??null]).sort((a,b)=>a[0]-b[0]),b.positions.map(p=>[p.id,p.creationTimestamp??null,p.updateTimestamp??null])]);
 }
 if(b.orders.length>1){
  if(!pendingBracketBook(b))return null;
  return JSON.stringify([b.accountId,b.contractId,b.tickSize,b.orders.map(o=>[o.id,o.type,o.side,o.status,o.size,o.fillVolume,o.limitPrice??null,o.stopPrice??null,o.trailPrice??null,o.parentOrderId??null,o.linkedOrderId??null,o.updateTimestamp??null,o.customTag??null]).sort((a,b)=>a[0]-b[0])]);
 }
 if([...b.orders,...b.positions].some(o=>!o||o.accountId!==b.accountId||o.contractId!==b.contractId||!id(o.id)))return null;
 if(b.positions.some(p=>p.size!==1||![1,2].includes(p.type)||!positive(p.averagePrice))||b.orders.some(o=>![1,4,5].includes(o.type)||!(o.type===5?o.size===1:[1,2].includes(o.size))||![0,1].includes(o.side)||![1,6].includes(o.status)||o.fillVolume!==0||o.parentOrderId!=null||o.linkedOrderId!=null||!(o.type===5?distanceTicks(o.trailPrice,b.tickSize)!==null&&distanceTicks(o.trailPrice,b.tickSize)<=MAX_TRAIL_TICKS:positive(o.type===1?o.limitPrice:o.stopPrice))))return null;
 // A working standalone trailing entry has a moving provider-controlled stop
 // price and timestamp. Fence on the stable full-account entry instead.
 if(b.orders[0]?.type===5)return standaloneTrailReviewKey(b);
 return JSON.stringify([b.accountId,b.contractId,b.tickSize,b.positions.map(p=>[p.id,p.type,p.size,p.averagePrice,p.creationTimestamp??null,p.updateTimestamp??null]),b.orders.map(o=>[o.id,o.type,o.side,o.status,o.size,o.fillVolume,o.type===1?o.limitPrice:o.type===4?o.stopPrice:o.trailPrice,o.parentOrderId??null,o.linkedOrderId??null,o.updateTimestamp??null,o.customTag??null])]);
}
const empty=b=>!!scenarioBookKey(b)&&b.positions.length===0&&b.orders.length===0;
const sameScope=(a,b)=>a.accountId===b.accountId&&a.contractId===b.contractId&&a.tickSize===b.tickSize;
function compileStep(step,book,mark,{nativeAttested=false}={}){
 const key=scenarioBookKey(book);if(!key)stop('Unexpected account book.');
 let action,limit=null;
 if(step.op==='bracketFillEntry'){
  if(!nativeAttested||!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(book.contractId)||!positive(mark))stop('Native scenario requires attested MGC Practice Auto OCO mode.');
  if(!empty(book))stop('Expected a completely flat account.');
  return {action:{kind:'place',type:'market',quantity:1,side:step.side,brackets:{mode:'auto-oco',stopKind:'trailing',stopTicks:step.stopTicks,targetTicks:step.targetTicks},scenarioBookKey:key},limit:null};
 }
 if(legOp(step.op)){
  if(!nativeAttested||!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(book.contractId)||!positive(mark))stop('Native scenario requires attested MGC Practice Auto OCO mode.');
  if(step.op==='bracketPairEntry'){
   if(!empty(book))stop('Expected a completely flat account.');
   return {action:{kind:'place',type:'market',quantity:2,side:step.side,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:step.stopTicks,targetTicks:step.targetTicks},scenarioBookKey:key},limit:null};
  }
  const v=legBook(book);
  if(step.op==='legResize'){
   if(!fullPair(v))stop('Expected one filled two-contract native pair.');
   return {action:{kind:'nativeLegResize',orderId:v.target.id,positionId:v.position.id,expectedSize:2,quantity:1,scenarioBookKey:key},limit:null};
  }
  if(!resizedPair(v))stop('Expected the resized one-contract target with its stop.');
  // A marketable limit a bounded distance through the last price.
  const through=Math.min(20,MAX_THROUGH_TICKS),dir=v.target.side===1?-1:1;
  const price=Number(((Math.round(mark/book.tickSize)+dir*through)*book.tickSize).toPrecision(14));
  return {action:{kind:'nativeLegExit',orderId:v.target.id,positionId:v.position.id,expectedSize:1,expectedPrice:v.target.limitPrice,price,marketPrice:mark,scenarioBookKey:key},limit:null};
 }
 if(bracketPendingOp(step.op)){
  if(!nativeAttested||!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(book.contractId)||!positive(mark))stop('Native scenario requires attested MGC Practice Auto OCO mode.');
  if(step.op==='bracketCancel'){
   const view=pendingBracketBook(book);if(!view)stop('Expected one pending bracket parent and two suspended children.');
   return {action:{kind:'cancel',orderId:view.parent.id,scenarioBookKey:key},limit:null};
  }
  if(!empty(book))stop('Expected a completely flat account.');
  const stopOrder=step.op==='bracketStopEntry'||step.op==='bracketStopTrigger',direction=(step.side==='buy'?-1:1)*(stopOrder?-1:1);
  const price=Number(((Math.round(mark/book.tickSize)+direction*step.offsetTicks)*book.tickSize).toPrecision(14));
  if(!positive(price)||!(direction<0?price<mark:price>mark))stop('Pending bracket entry requires a fresh non-triggered price.');
  action={kind:'place',type:stopOrder?'stop':'limit',quantity:1,side:step.side,price,brackets:{mode:'auto-oco',stopKind:step.stopKind,stopTicks:step.stopTicks,targetTicks:step.targetTicks},scenarioBookKey:key};
  return {action,limit:{side:step.side,price,...(stopOrder?{stop:true}:{})}};
 }
 if(['nativeEntry','nativeFillEntry','nativeMove','nativeExit'].includes(step.op)||coordinatedOp(step.op)){
  if(!nativeAttested||!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(book.contractId)||!positive(mark))stop('Native scenario requires attested MGC Practice Auto OCO mode.');
  const native=nativeMoveBook(book),p=native?.shape.position;
  if(step.op==='nativeFillEntry'){
   if(!empty(book))stop('Expected flat or same-side complete native book.');
   const price=Number(((Math.round(mark/book.tickSize)+(step.side==='buy'?1:-1)*step.offsetTicks)*book.tickSize).toPrecision(14));
   if(!positive(price))stop('Native scenario requires attested MGC Practice Auto OCO mode.');
   action={kind:'nativeUnitEntry',type:'limit',price,side:step.side,quantity:1,nativeBracketConfirmed:true,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:step.stopTicks,targetTicks:step.targetTicks}};
  }else if(step.op==='nativeEntry'){
   if(!empty(book)&&(!p||p.size>=2||p.type!==(step.side==='buy'?1:2)))stop('Expected flat or same-side complete native book.');
   action={kind:'nativeUnitEntry',type:'market',side:step.side,quantity:1,nativeBracketConfirmed:true,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:step.stopTicks,targetTicks:step.targetTicks},...(p?{positionId:p.id}:{})};
  }else{
   if(!p)stop('Complete linked native pairs required.');
   if(coordinatedOp(step.op)){
    const reduction=step.op==='coordinatedReduction';
    if(reduction?p.size!==2:![1,2].includes(p.size))stop('Coordinated exit quantity mismatch.');
    // Use the lower filled-parent identity as a deterministic selected pair,
    // not a price rank or a guess about the broker's lot accounting.
    const groups=native.units.slice().sort((a,b)=>a.parentId-b.parentId);
    if(reduction&&(groups[0].target.limitPrice===groups[1].target.limitPrice||groups[0].stop.stopPrice===groups[1].stop.stopPrice))stop('Expected distinguishable native pairs.');
    const view=nativeCloseState(book,null),bookKey=nativeCloseBookKey(view?.position,view?.orders);
    if(!bookKey)stop('Coordinated book unavailable.');
    action={kind:step.op,quantity:reduction?1:p.size,positionId:p.id,bookKey,...(reduction?{retireTargetId:groups[0].target.id}:{})};
   }else if(step.op==='nativeExit'){
    action=nativeCloseUnitAction(nativeCloseState(book,mark));if(!action)stop('Bounded native target exit unavailable.');
   }else{
    const dir=p.type===1?1:-1,role=step.exitKind,field=role==='target'?'limitPrice':'stopPrice';
    const price=Number(((Math.round(mark/book.tickSize)+dir*(role==='target'?1:-1)*step.offsetTicks)*book.tickSize).toPrecision(14));
    for(const g of native.units.slice().sort((a,b)=>a[role].id-b[role].id)){
     const previousPrice=g[role][field],level=native.allocation[role==='target'?'targets':'stops'].find(l=>l.priceTicks===g[role+'Ticks']);
     const candidate={kind:'nativeUnitMove',bookKey:native.key,positionId:p.id,exitKind:role,previousPrice,price,quantity:level.quantity,moveQuantity:1,marketPrice:mark,expectedOrderId:g[role].id};
     if(planMove(book,candidate).body){action=candidate;break;}
    }
    if(!action)stop('No rank-preserving native move available.');
   }
  }
  return {action:{...action,scenarioBookKey:key},limit:null};
 }
 const kind=pendingKind(step.op),stopOrder=kind==='stop',trail=kind==='trail',priceField=stopOrder?'stopPrice':trail?'trailPrice':'limitPrice',entry=pendingEntry(step.op),move=pendingMove(step.op),resize=pendingResize(step.op);
 const prior=book.orders[0],increase=step.op.endsWith('Increase'),decrease=step.op.endsWith('Decrease');
 if(step.op==='marketEntry'||entry){
  if(!empty(book))stop('Expected a completely flat account.');
  action={kind:'place',type:step.op==='marketEntry'?'market':trail?'trailing':kind,quantity:1,side:step.side};
 }else if(step.op==='marketClose'){
  if(book.positions.length!==1||book.orders.length)stop('Expected one unprotected position.');
  action={kind:'close',positionId:book.positions[0].id};
 }else{
  if(book.orders.length!==1||book.positions.length||prior.type!==(stopOrder?4:trail?5:1))stop(stopOrder?'Expected one unfilled test stop.':trail?'Expected one unfilled test trailing entry.':'Expected one unfilled test limit.');
  if(prior.size!==(decrease?2:1))stop('Expected one unchanged test pending order at the planned size.');
  action={kind:move?(trail?'modifyTrail':'modify'):resize?'modify':'cancel',orderId:prior.id,expectedSize:prior.size,...(trail?{expectedTrailDistance:prior.trailPrice}:{expectedPrice:prior[priceField]})};
  if(resize)action.quantity=increase?2:1;
 }
 if(entry||move||resize){
  const side=entry?step.side:prior.side===0?'buy':'sell';
  const direction=(side==='buy'?-1:1)*(stopOrder||trail?-1:1);
  const price=resize?prior[priceField]:Number(((Math.round(mark/book.tickSize)+direction*step.offsetTicks)*book.tickSize).toPrecision(14));
  if(!positive(mark)||!positive(price)||!(direction<0?price<mark:price>mark))stop(trail?'Fresh distinct trailing level unavailable.':stopOrder?'Fresh distinct non-triggered stop unavailable.':'Fresh distinct non-marketable limit unavailable.');
  if(trail){
   const distance=trailLevelTicks(price,mark,side==='buy'?0:1,book.tickSize);
   if(distance===null||move&&distance===distanceTicks(prior.trailPrice,book.tickSize))stop('Fresh distinct trailing level unavailable.');
   action.marketPrice=mark;action.price=price;
   limit={side,price,stop:true,trail:true,tickSize:book.tickSize,...(move?{previousDistance:distanceTicks(prior.trailPrice,book.tickSize)}:{})};
  }else{
   if(move&&(price===prior[priceField]||!(direction<0?prior[priceField]<mark:prior[priceField]>mark)))stop(stopOrder?'Fresh distinct non-triggered stop unavailable.':'Fresh distinct non-marketable limit unavailable.');
   if(!resize)action.price=price;
   limit={side,price,...(stopOrder?{stop:true}:{}),...(move?{previousPrice:prior[priceField]}:{})};
  }
 }
 return {action:{...action,scenarioBookKey:key},limit};
}
// Fixed local categories only. Never export provider text, IDs or prices.
const BRACKET_GATES=Object.freeze(['bracket-book-shape','bracket-parent-shape','bracket-child-missing','bracket-child-price-invalid','bracket-order-scope','bracket-child-link','bracket-parent-mismatch','bracket-distance-mismatch','bracket-book-valid']);
const VERIFY_REASONS=Object.freeze(['verify-not-acknowledged','verify-no-result','verify-locked','verify-outcome-mismatch','verify-scope','verify-step-mismatch','bracket-cancel-unverified',...BRACKET_GATES]);
// Adapter read failures reuse the already sanitized categories of
// verificationFailure(); anything else is exported only as 'read-unclassified'.
const READ_REASONS=Object.freeze(['invalid-page','scope-or-duplicate','invalid-position','invalid-order','invalid-row','account-or-book','contract-or-age','http','scope-not-ready','timeout','network','cancelled','invalid-json','provider-rejected','native-query-validation','child-evidence-unavailable','incomplete-open-book','account-unavailable','reservation','execution-locked','unknown']);
const READ_ROUTES=Object.freeze(['Account/search','Contract/searchById','Order/v2/query','Order/searchOpen','Order/searchById','Position/searchOpen','Trade/search','Order/search']);
// How a reported trailing-child price relates to the request. Fixed classes only,
// never the value: it is a comparison against what RR itself sent.
const TRAIL_ENCODINGS=Object.freeze(['missing','distance-price','distance-ticks','level','other']);
function trailEncoding(step,state,action){
 if(step.stopKind!=='trailing'||!state||!Array.isArray(state.orders))return null;
 const child=state.orders.find(o=>o?.type===5&&o.parentOrderId!=null);if(!child)return null;
 const v=child.trailPrice,tick=state.tickSize;if(v==null||v===0)return 'missing';
 if(typeof v!=='number'||!Number.isFinite(v)||!positive(tick)||!positive(action?.price)||!Number.isSafeInteger(step.stopTicks))return 'other';
 const distance=step.stopTicks*tick,level=action.price+(step.side==='buy'?-1:1)*distance;
 return Math.abs(v-distance)<tick/100?'distance-price':v===step.stopTicks?'distance-ticks':Math.abs(v-level)<tick/100?'level':'other';
}
function trailOffset(step,state,action){
 if(step.stopKind!=='trailing'||!state||!Array.isArray(state.orders))return null;
 const child=state.orders.find(o=>o?.type===5&&o.parentOrderId!=null),v=child?.trailPrice,tick=state.tickSize;
 if(typeof v!=='number'||!Number.isFinite(v)||v===0||!positive(tick)||!positive(action?.price))return null;
 const raw=(v-action.price)/tick,ticks=Math.round(raw);
 return Number.isSafeInteger(ticks)&&Math.abs(ticks)<=10000000?{ticks,onTick:Math.abs(raw-ticks)<0.01}:null;
}
function verificationGate(step,before,v,ack,action){
 const bracketEntry=bracketPendingOp(step.op)&&step.op!=='bracketCancel';
 const detail=bracketEntry&&v?.state?(pendingBracketCheck(v.state).gate??'bracket-book-valid'):null;
 const out=reason=>({reason,detail,trail:v?.state?trailEncoding(step,v.state,action):null,offset:v?.state?trailOffset(step,v.state,action):null});
 if(ack?.acknowledged!==true)return out('verify-not-acknowledged');
 if(!v)return out('verify-no-result');
 if(v.locked!==false)return out('verify-locked');
 if(!outcomeOk(step.op,v.outcome))return out('verify-outcome-mismatch');
 if(bracketEntry){
  const c=pendingBracketCheck(v.state);if(c.gate)return out(c.gate);
  const type=step.op==='bracketLimitEntry'?1:4,side=step.side==='buy'?0:1,field=type===1?'limitPrice':'stopPrice',{parent}=c.view;
  return out(parent.id!==ack.orderId||parent.type!==type||parent.side!==side||parent[field]!==action.price?'bracket-parent-mismatch':!scenarioBookKey(v.state)||!sameScope(before,v.state)?'verify-scope':'bracket-distance-mismatch');
 }
 if(step.op==='bracketCancel')return out('bracket-cancel-unverified');
 return out(!scenarioBookKey(v.state)||!sameScope(before,v.state)?'verify-scope':'verify-step-mismatch');
}
function verificationFailureFields(e){
 if(e?.verifyReason&&VERIFY_REASONS.includes(e.verifyReason))return {reason:e.verifyReason,detail:BRACKET_GATES.includes(e.verifyDetail)?e.verifyDetail:null,trail:TRAIL_ENCODINGS.includes(e.verifyTrail)?e.verifyTrail:null,offset:Number.isSafeInteger(e.verifyOffset?.ticks)&&typeof e.verifyOffset.onTick==='boolean'?e.verifyOffset:null,route:null};
 const f=verificationFailure(e,0);
 return {reason:READ_REASONS.includes(f.reason)?f.reason:'read-unclassified',detail:null,trail:null,offset:null,route:READ_ROUTES.includes(f.route)?f.route:null};
}
function verifiedStep(step,before,after,ack,action){
 if(legOp(step.op)){
  // The outcome class came from the exact reconciler; check identity only.
  // A replaced stop may carry no parent, so the leg book key is not required.
  if(!after||!sameScope(before,after)||after.positions.length!==1)return false;
  const p=after.positions[0];
  if(step.op==='bracketPairEntry'){const v=legBook(after);return empty(before)&&fullPair(v)&&v.parentId===ack.orderId&&p.type===(step.side==='buy'?1:2);}
  const old=legBook(before);
  return !!old&&p.id===old.position.id&&p.type===old.position.type&&p.size===(step.op==='legExit'?1:2);
 }
 if(!scenarioBookKey(after)||!sameScope(before,after))return false;
 if(step.op==='bracketFillEntry'){
  const view=trailingFilledBook(after);
  return !!view&&empty(before)&&view.parentId===ack.orderId&&view.position.type===(step.side==='buy'?1:2)&&view.stop.side===(step.side==='buy'?1:0);
 }
 if(bracketPendingOp(step.op)){
  if(step.op==='bracketCancel')return !!pendingBracketBook(before)&&empty(after);
  const view=pendingBracketBook(after),type=step.op==='bracketLimitEntry'?1:4,side=step.side==='buy'?0:1,field=type===1?'limitPrice':'stopPrice';
  return !!view&&view.parent.id===ack.orderId&&view.parent.type===type&&view.parent.side===side&&view.parent[field]===action.price&&bracketChildrenMatch({body:{type,side,size:1,[field]:action.price,...signedBracketFields(action.brackets,side)},parent:view.parent,children:view.children,tickSize:after.tickSize});
 }
 if(coordinatedOp(step.op)){
  if(step.op==='coordinatedClose')return empty(after);
  const old=nativeMoveBook(before),next=nativeMoveBook(after),retired=old?.units.find(g=>g.target.id===action.retireTargetId);
  if(!old||!next||!retired||old.shape.position.size!==2||next.shape.position.size!==1||next.shape.position.id!==old.shape.position.id||next.shape.position.type!==old.shape.position.type)return false;
  const survivor=old.units.find(g=>g.parentId!==retired.parentId),actual=next.units[0];
  const childKey=o=>JSON.stringify([o.id,o.parentOrderId,o.linkedOrderId??null,o.type,o.side,o.size,o.fillVolume,o.limitPrice??null,o.stopPrice??null,o.trailPrice??null]);
  return actual.parentId===survivor.parentId&&childKey(actual.target)===childKey(survivor.target)&&childKey(actual.stop)===childKey(survivor.stop);
 }
 if(step.op==='nativeEntry'||step.op==='nativeFillEntry'||step.op==='nativeMove'||step.op==='nativeExit'){
  const old=nativeMoveBook(before),next=nativeMoveBook(after),qty=old?.shape.position.size??0;
  if(step.op==='nativeExit'&&qty===1)return empty(after);
  if(!next||next.shape.position.size!==qty+(step.op==='nativeEntry'||step.op==='nativeFillEntry'?1:step.op==='nativeExit'?-1:0))return false;
  if(step.op==='nativeEntry'||step.op==='nativeFillEntry')return next.shape.position.type===(step.side==='buy'?1:2)&&next.units.some(g=>g.parentId===ack.orderId)&&(!old||old.units.every(g=>next.units.some(n=>n.parentId===g.parentId)));
  return !!old&&next.shape.position.id===old.shape.position.id&&next.shape.position.type===old.shape.position.type;
 }
 if(step.op==='marketClose'||pendingCancel(step.op))return empty(after);
 if(step.op==='marketEntry')return after.orders.length===0&&after.positions.length===1&&after.positions[0].type===(step.side==='buy'?1:2);
 const o=after.orders[0],prior=before.orders[0],kind=pendingKind(step.op),trail=kind==='trail',field=kind==='stop'?'stopPrice':trail?'trailPrice':'limitPrice',entry=pendingEntry(step.op),resize=pendingResize(step.op);
 if(after.positions.length!==0||after.orders.length!==1||o.type!==(kind==='stop'?4:trail?5:1)||o.id!==(entry?ack.orderId:prior?.id)||o.side!==(entry?(step.side==='buy'?0:1):prior?.side)||o.size!==(resize?action.quantity:1))return false;
 if(trail)return entry||o.trailPrice!==prior.trailPrice;
 return o[field]===(resize?prior[field]:action.price);
}
function createAutomatedScenario({source,adapter,active,mark,nativeAttested=false,clock=()=>performance.now(),delay=wait,onProgress=()=>{},trace,setOperation=()=>{}}){
 const plan=parseAutomatedScenario(source);
 let started=null,used=false,stopped=false,limit=null,nativeCheck=null,phase='idle',rows=[],stage='initial',currentOperation=null,stepStarted=null,finishTrace=null,pendingTraceOperation=null;
 const tally=row=>{const requests=trace.report().events.filter(e=>e.event==='request-start'&&e.operation===currentOperation);row.requests=requests.length;row.requestsByRoute={};for(const e of requests)if(e.route)row.requestsByRoute[e.route]=(row.requestsByRoute[e.route]??0)+1;row.totalMs=Math.round(clock()-stepStarted);};
 const alive=()=>{try{return started!==null&&!stopped&&clock()-started<MAX_MS&&active()===true&&trace.isRecording();}catch{return false;}};
 const canSend=()=>{if(!alive()||phase!=='confirm')return false;try{const value=mark();if(!positive(value))return false;if(limit){const below=(limit.side==='buy')!==!!limit.stop,away=p=>below?p<value:p>value;if(!away(limit.price)||limit.previousPrice!==undefined&&!away(limit.previousPrice))return false;if(limit.trail){const ticks=trailLevelTicks(limit.price,value,limit.side==='buy'?0:1,limit.tickSize);if(ticks===null||ticks===limit.previousDistance)return false;}}return !nativeCheck||nativeCheck(value);}catch{return false;}};
 const publish=(status,message)=>{const out={schema:'rr-practice-automated-result-v1',name:plan.name,status,message,steps:rows.map(r=>({...r})),durationMs:started===null?0:Math.round(clock()-started)};try{onProgress(out);}catch{}return out;};
 const check=()=>{if(!alive()||adapter.locked()||adapter.rateLimited?.())stop('Run stopped, scope unavailable, interlock or provider cooldown.');};
 async function run(){
  if(used)stop('A reviewed run can only start once.');used=true;
  if(trace.isRecording()||active()!==true)stop('Stop other recording and check the selected Practice scope.');
  started=clock();trace.start();let final;
  try{
   publish('running','Checking complete account book.');check();
   let book=await adapter.readBook();check();if(!empty(book))stop('Start requires a completely flat, order-free Practice account.');
   const scope=book;
   for(let i=0;i<plan.steps.length;i++){
    check();const step=plan.steps[i],at=clock(),operation=trace.nextOperation();
    currentOperation=operation;stepStarted=at;setOperation(operation);stage='compile';
    const row={step:i+1,operation:step.op,status:'running'};rows.push(row);publish('running','Executing step '+(i+1)+'.');
    const {action,limit:nextLimit}=compileStep(step,book,mark(),{nativeAttested});limit=nextLimit;nativeCheck=null;
    if(step.op==='nativeMove'){
     const b=planMove(book,action).body;nativeCheck=m=>movePriceValid(book,b,m);
    }else if(step.op==='nativeExit'){
     const b={accountId:book.accountId,orderId:action.orderId,limitPrice:action.price};nativeCheck=m=>targetPriceValid(book,b,m);
    }else if(step.op==='legExit'){
     const lp=action.price,sell=legBook(book)?.target?.side===1;nativeCheck=m=>sell?lp<m:lp>m;
    }else if(step.op==='nativeFillEntry'){
     const lp=action.price,buy=step.side==='buy';nativeCheck=m=>buy?lp>m:lp<m;
    }
    stage='preview';
    trace.record('action',{operation,action:action.kind,quantity:action.quantity,order:action.orderId,position:action.positionId,marketPrice:mark()});
    trace.record('preview-start',{operation,action:action.kind});
    const composite=coordinatedOp(step.op);
    if(composite&&typeof adapter.coordinatedClose!=='function')stop('Coordinated Practice scenario unavailable.');
    // The guarded composite command performs its own fresh exact-book and
    // filled-parent preflight, then authorizes once before durable dispatch.
    const reviewed=composite?{route:ROUTES[step.op]}:await adapter.preview(action);check();
    if(reviewed?.route!==ROUTES[step.op])stop('Reviewed operation differs from plan.');
    row.previewMs=Math.round(clock()-at);trace.record('preview-end',{operation,route:reviewed.route,durationMs:row.previewMs});
    stage='confirmation';phase='confirm';if(!canSend())stop('Run or market changed before confirmation.');
    stage='submission';trace.record('submit-start',{operation,route:reviewed.route});
    const ack=composite?await adapter.coordinatedClose(action):await adapter.submitReviewed(reviewed);phase='reconcile';limit=null;
    if(ack?.acknowledged!==true&&!composite)stop('Acknowledgement missing. Do not resend.');
    row.acknowledged=ack?.acknowledged===true;row.preflightMs=ack?.timings?.stateMs??null;row.authorizationMs=ack?.timings?.authorizationMs??null;row.providerMs=ack?.timings?.providerMs??null;
    trace.record('ack',{operation,acknowledged:row.acknowledged,...ack?.timings,actionToAckMs:clock()-at});
    // If stopped while a request was in flight, still attempt the ordinary
    // read-only reconciliation; never send another mutation or auto-clean up.
    stage='verification';const verifyAt=clock();
    const v=await observeScenarioResult({adapter,nativeExit:step.op==='nativeExit'||step.op==='legExit',legExit:step.op==='legExit',alive,delay,trace,operation,clock,onRead:(result,details,attempts)=>{
     row.verificationAttempts=attempts;row.verificationMs=Math.round(clock()-verifyAt);row.locked=result?.locked===true;
     if(typeof result?.verificationSource==='string')row.verificationSource=result.verificationSource;if(typeof result?.streamCheck==='string')row.streamCheck=result.streamCheck;
     row.previousQuantity=book.positions[0]?.size??0;
     if(result?.state){row.currentQuantity=result.state.positions.length===1?result.state.positions[0].size:result.state.positions.length===0?0:null;row.workingOrders=result.state.orders.length;}
     if(pendingKind(step.op)){row.previousOrderQuantity=book.orders[0]?.size??0;if(result?.state)row.currentOrderQuantity=result.state.orders.length===1?result.state.orders[0].size:result.state.orders.length===0?0:null;}
     if(bracketPendingOp(step.op)&&result?.state){row.currentOrderQuantity=pendingBracketBook(result.state)?.parent.size??(empty(result.state)?0:null);row.suspendedChildOrders=result.state.orders.filter(o=>o.status===8).length;const view=pendingBracketBook(result.state);if(view&&step.op!=='bracketCancel')row.childPriceEvidence=pendingChildPricesReported(view.children)?'matched':'unreported';}
     if(legOp(step.op)&&result?.state){
      // Fixed sizes and presence only; no prices or IDs.
      const st=result.state,pos=st.positions.length===1?st.positions[0]:null,t=st.orders.filter(o=>o?.type===1),sl=st.orders.filter(o=>o?.type===4);
      row.legPositionSize=pos?pos.size:st.positions.length===0?0:null;row.legTargetSize=t.length===1?t[0].size:t.length===0?0:null;row.legStopSize=sl.length===1?sl[0].size:sl.length===0?0:null;
      const old=legBook(book);if(old?.stop&&sl.length===1)row.legStopSameOrder=sl[0].id===old.stop.id;
      if(typeof result.outcome==='string'&&(LEG_OUTCOMES.resize.includes(result.outcome)||LEG_OUTCOMES.exit.includes(result.outcome)))row.legObservation=result.outcome;
     }
     if(step.op==='bracketFillEntry'&&result?.state){
      // Observation only, recorded even when verification refuses the book.
      // Fixed fields: signs, tick counts, booleans and statuses; no prices or IDs.
      const st=result.state,tick=st.tickSize,pos=st.positions.length===1?st.positions[0]:null;
      const stop=st.orders.find(o=>o?.type===5&&o.parentOrderId!=null),target=st.orders.find(o=>o?.type===1&&o.parentOrderId!=null);
      const ticks=(a,b)=>typeof a==='number'&&typeof b==='number'&&Number.isFinite(a)&&Number.isFinite(b)&&positive(tick)?Math.round((a-b)/tick):null;
      if(stop){const t=stop.trailPrice;row.trailChildSign=typeof t!=='number'||!Number.isFinite(t)?'missing':t<0?'negative':t>0?'positive':'zero';row.trailChildTicks=typeof t==='number'&&Number.isFinite(t)&&positive(tick)?Math.round(Math.abs(t)/tick):null;row.trailChildHasStopPrice=typeof stop.stopPrice==='number'&&Number.isFinite(stop.stopPrice)&&stop.stopPrice>0;row.trailChildStatus=stop.status;row.trailChildStopOffsetTicks=pos?ticks(stop.stopPrice,pos.averagePrice):null;row.stopLinksTarget=target?stop.linkedOrderId===target.id:false;}
      if(target){row.targetChildStatus=target.status;row.targetChildOffsetTicks=pos?ticks(target.limitPrice,pos.averagePrice):null;row.targetLinksStop=stop?target.linkedOrderId===stop.id:false;}
     }
     if(details.trailingDistance){for(const k of ['expectedTicks','actualTicks'])if(Number.isSafeInteger(details.trailingDistance[k]))row[k==='expectedTicks'?'expectedTrailTicks':'actualTrailTicks']=details.trailingDistance[k];}
     if(SAFE_PENDING_REASONS.has(details.targetPendingReason))row.targetPendingReason=details.targetPendingReason;
     for(const k of ['targetStatus','siblingStatus','targetFillVolume','siblingFillVolume','targetLimitOffsetTicks'])if(Number.isFinite(details[k]))row[k]=details[k];
     if(typeof details.targetRepricedWorking==='boolean')row.targetRepricedWorking=details.targetRepricedWorking;
     tally(row);publish('running',result?.locked?'Waiting for authoritative verification of step '+(i+1)+'.':'Checking step '+(i+1)+' evidence.');
    }});
    if(ack?.acknowledged!==true||v?.locked!==false||!outcomeOk(step.op,v.outcome)||!verifiedStep(step,book,v.state,ack,action)){const g=verificationGate(step,book,v,ack,action);throw Object.assign(Error('Unexpected or unverified outcome. Inspect TopstepX.'),{verifyReason:g.reason,verifyDetail:g.detail,verifyTrail:g.trail,verifyOffset:g.offset});}
    if(step.op==='bracketStopTrigger'){
     // The pending bracket is verified; now only read until it triggers.
     row.outcome=v.outcome;row.verificationMs=Math.round(clock()-verifyAt);stage='trigger-watch';phase='watch';publish('running','Pending stop bracket verified. Waiting up to '+step.waitSeconds+' s for the stop to trigger.');
     book=await watchStopTrigger({adapter,step,ack,action,delay,clock,check,trace,operation,row});
     row.status='passed';row.outcome='filled';tally(row);phase='between';publish('running','Stop triggered; position and protection verified.');check();continue;
    }
    row.status='passed';row.outcome=v.outcome;row.verificationMs=Math.round(clock()-verifyAt);tally(row);
    book=v.state;phase='between';publish('running','Step '+(i+1)+' verified.');check();
   }
   stage='final-check';setOperation(null);check();const end=await adapter.readBook();check();
   if(legPlan(plan)){
    // Discovery plan: RR never closes or cleans up. Report what remains.
    if(!sameScope(scope,end))stop('Final independent open-book check failed.');
    final=publish('passed','Leg discovery recorded: '+(rows.at(-1)?.outcome??'unknown')+'. '+(end.orders.length?'The position and its remaining protection are':'The position is still open WITHOUT protection and is')+' still open: close it in TopstepX. RR does not clean up.');
   }else if(plan.steps.length===1&&plan.steps[0].op==='bracketStopTrigger'){
    const kind=plan.steps[0].stopKind,was=triggeredBracketBook(book,kind),now=triggeredBracketBook(end,kind);
    if(!was||!now||!sameScope(scope,end)||was.position.id!==now.position.id||was.parentId!==now.parentId)stop('Final independent open-book check failed.');
    final=publish('passed','Stop entry triggered; position and both protective orders verified. They are still open: close them in TopstepX. RR does not clean up.');
   }else if(plan.steps.length===1&&plan.steps[0].op==='bracketFillEntry'){
    // Discovery plan: the verified position and its two protective orders
    // must still be exactly the same open book. RR never closes or cleans up.
    const was=trailingFilledBook(book),now=trailingFilledBook(end);
    if(!was||!now||!sameScope(scope,end)||was.position.id!==now.position.id||was.parentId!==now.parentId)stop('Final independent open-book check failed.');
    final=publish('passed','Entry and trailing protection verified. The position and its two protective orders are still open: close them in TopstepX. RR does not clean up.');
   }else{
   if(!empty(end)||!sameScope(scope,end))stop('Final independent empty-book check failed.');
   final=publish('passed','All steps verified; complete account flat and order-free.');
   }
  }catch(e){
   const row=rows.at(-1);if(row?.status==='running'){row.status='stopped';row.failureStage=stage;if(stage==='compile')row.failureReason=Object.hasOwn(COMPILE_REASONS,e?.message)?COMPILE_REASONS[e.message]:'compile-unclassified';else if(['preview','submission'].includes(stage)){row.failureReason=Object.hasOwn(REVIEW_FAILURE_REASONS,e?.message)?REVIEW_FAILURE_REASONS[e.message]:stage+'-unclassified';if(row.failureReason.endsWith('-unclassified')){const d=localFailureDetail(e?.message);if(d)row.failureDetail=d;}}tally(row);if(stage==='preview')trace.record('preview-error',{operation:currentOperation,reason:row.failureReason??'preflight-stopped'});if(stage==='submission')trace.record('submit-error',{operation:currentOperation,reason:row.failureReason??'unverified-step'});if(stage==='trigger-watch'){row.failureReason=TRIGGER_REASONS.includes(e?.triggerReason)?e.triggerReason:'trigger-watch-unclassified';trace.record('verify-failure',{operation:currentOperation,reason:'unverified-step',cause:row.failureReason});}if(stage==='verification'){const f=verificationFailureFields(e);row.failureReason=f.reason;if(f.detail)row.failureDetail=f.detail;if(f.trail)row.failureTrailEncoding=f.trail;if(f.offset){row.trailOffsetTicks=f.offset.ticks;row.trailOnTick=f.offset.onTick;}if(f.route)row.failureRoute=f.route;trace.record('verify-failure',{operation:currentOperation,reason:'unverified-step',cause:f.reason,gate:f.detail??undefined,route:f.route??undefined});}}
   // Only known fixed messages; never export provider error strings or IDs.
   final=publish('stopped',stopped?'Stopped by owner. Check TopstepX.':row?.status==='stopped'&&row.acknowledged&&stage==='verification'?(row.operation==='nativeExit'&&(row.targetRepricedWorking===true||row.targetPendingReason==='working')?'Target remains working with protection at the last check. Run stopped; check TopstepX. RR will not retry or resume.':'Provider acknowledged the operation, but terminal evidence was not verified. Check TopstepX; no mutation retry or cleanup.'):'Run stopped during '+stage+'. Check TopstepX and the diagnostic report; no automatic retry or cleanup.');
  }finally{
   phase='done';limit=null;nativeCheck=null;setOperation(null);
   const row=rows.at(-1);
   // A bounded diagnostic tail captures later provider events and the
   // existing authoritative reconciliation. No read or write is triggered
   // by the recorder, and the completed scenario can never resume.
   if(!stopped&&final?.status==='stopped'&&row?.status==='stopped'&&row.operation==='nativeExit'&&row.acknowledged===true&&row.locked===true&&(row.targetRepricedWorking===true||row.targetPendingReason==='working')&&typeof trace.deferStop==='function'){
    pendingTraceOperation=currentOperation;finishTrace=trace.deferStop(60000);
   }else trace.stop();
  }
  return final;
 }
 return Object.freeze({plan,run,canSend,stop:()=>{stopped=true;},pendingTraceOperation:()=>pendingTraceOperation,finishTrace:()=>finishTrace?.()});
}
const SAMPLE=JSON.stringify({schema:SCHEMA,name:'Market entry and close baseline',steps:[{op:'marketEntry',side:'buy'},{op:'marketClose'}]},null,2);
const LEG_SAMPLE=JSON.stringify({schema:SCHEMA,name:'Leg discovery: resize and fill one of two',steps:[{op:'bracketPairEntry',side:'buy',stopTicks:300,targetTicks:300},{op:'legResize'},{op:'legExit'}]},null,2);
const COORDINATED_SAMPLE=JSON.stringify({schema:SCHEMA,name:'Coordinated market reduction and close (P2)',steps:[{op:'nativeEntry',side:'buy',stopTicks:200,targetTicks:200},{op:'nativeEntry',side:'buy',stopTicks:400,targetTicks:400},{op:'coordinatedReduction'},{op:'coordinatedClose'}]},null,2);
module.exports={TRIGGER_REASONS,triggeredBracketBook,filledChildEvidence,pendingBracketCheck,VERIFY_REASONS,BRACKET_GATES,READ_REASONS,SCENARIO_OPS:Object.freeze(Object.keys(ROUTES)),usesNativeScenario,pendingScenarioExitKey,lateScenarioResult,parseAutomatedScenario,scenarioBookKey,compileStep,createAutomatedScenario,SAMPLE,COORDINATED_SAMPLE,LEG_SAMPLE,MAX_MS};
