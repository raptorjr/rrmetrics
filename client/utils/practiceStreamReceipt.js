const {matchingView,ordinaryFastAction}=require('./practiceFastPreflight');
const {expectedPending,proofMatches}=require('./practicePendingChain');
// Observe an exact, post-send User Hub receipt, never inferred from the
// chart book or absence of an order. This is not proof of gap-free delivery.
const healthy=v=>v?.mode==='websocket'&&v.userStream==='User WebSocket connected'&&v.stale===false&&v.baselineReady===true&&v.unsafe===false&&v.generation!=null&&v.orderConflicts===0&&v.positionConflicts===0&&v.orderRejected===0&&v.positionRejected===0&&v.diagnostics?.rejectedOrders===0&&v.diagnostics?.rejectedPositions===0&&v.diagnostics?.unrecognizedCount===0;
function captureOrderWatermark(view,attempt){
 if(!healthy(view)||!Number.isSafeInteger(view.orderBarrier)||view.orderBarrier<0)return null;
 return {generation:view.generation,sequence:view.orderBarrier,sentAt:attempt.sentAt,accountEvents:view.diagnostics?.counts?.account,positionEvents:view.diagnostics?.counts?.position};
}
function observeOrderReceipt(view,watermark,ack,now=Date.now()){
 const report=(status,receipt=null)=>({status,...(receipt&&Number.isFinite(receipt.receivedAt)?{receiptMs:Math.max(0,receipt.receivedAt-ack.sentAt)}:{})});
 if(ack?.acknowledged===true&&ack.command?.nativeTargetExit===true)return report('native target receipt not evaluated');
 if(!ack?.acknowledged||!watermark)return report('unavailable');
 const c=ack.context,b=ack.command?.body,route=ack.command?.route;
 if(!c||!b||c.positions.length||ack.command.protectedClose||b.stopLossBracket||b.takeProfitBracket||!Number.isSafeInteger(ack.orderId)||ack.orderId<=0)return report('unsupported action');
 const place=route==='Order/place',cancel=route==='Order/cancel',modify=route==='Order/modify';
 if(place?c.orders.length!==0||![1,4].includes(b.type):!(cancel||modify)||c.orders.length!==1)return report('unsupported action');
 const prior=place?null:c.orders[0];
 if(prior&&(prior.id!==ack.orderId||prior.accountId!==c.accountId||prior.contractId!==c.contractId||![1,4].includes(prior.type)||![1,6].includes(prior.status)||prior.fillVolume!==0||prior.parentOrderId!=null||prior.linkedOrderId!=null))return report('unsupported action');
 if(!healthy(view)||view.generation!==watermark.generation||watermark.sentAt!==ack.sentAt||now<ack.sentAt||now-ack.sentAt>15000||!Number.isSafeInteger(view.orderBarrier)||view.orderBarrier<watermark.sequence||!Number.isFinite(view.diagnostics?.lastRelayAt)||now-view.diagnostics.lastRelayAt>10000||now<view.diagnostics.lastRelayAt)return report('stream changed or stale');
 const receipt=view.getOrderReceipt?.(c.accountId,ack.orderId);
 if(!receipt||receipt.seq<=watermark.sequence||receipt.seq>view.orderBarrier||!Number.isFinite(receipt.receivedAt)||receipt.receivedAt<ack.sentAt||receipt.receivedAt>now)return report('awaiting post-send event');
 if(receipt.accountId!==c.accountId||receipt.id!==ack.orderId||receipt.contractId!==c.contractId||!Number.isFinite(receipt.updatedAt)||receipt.updatedAt<ack.sentAt-5000||receipt.updatedAt>now+5000)return report('event identity or time differs');
 if(cancel?receipt.status!==3:![1,6].includes(receipt.status))return report('different order status',receipt);
 const o=receipt.details;
 if(!o||!Number.isSafeInteger(o.fillVolume)||!Object.hasOwn(o,'parentOrderId')||!Object.hasOwn(o,'linkedOrderId'))return report('incomplete event fields',receipt);
 const type=place?b.type:prior.type,side=(place?b.side:prior.side)===0?'Buy':'Sell',size=place?b.size:b.size??prior.size;
 const price=type===1?(b.limitPrice??prior?.limitPrice):(b.stopPrice??prior?.stopPrice);
 if(o.type!==type||o.side!==side||o.size!==size||o.fillVolume!==0||o.parentOrderId!==null||o.linkedOrderId!==null||!Number.isFinite(price)||(type===1?o.limitPrice:o.stopPrice)!==price)return report('event facts differ',receipt);
 if(modify&&size===prior.size&&price===(type===1?prior.limitPrice:prior.stopPrice))return report('unsupported no-op',receipt);
 return report('matched',receipt);
}
// A continuation needs more than a matched single order: a healthy,
// complete account-wide projection, unchanged account/position event
// counters and the exact latest receipt. No guessed or inherited fields.
function continuationEvidence(view,watermark,ack,now=Date.now()){
 if(observeOrderReceipt(view,watermark,ack,now).status!=='matched'||ack.command.route==='Order/cancel'||!Number.isSafeInteger(watermark.accountEvents)||!Number.isSafeInteger(watermark.positionEvents)||view.diagnostics.counts?.account!==watermark.accountEvents||view.diagnostics.counts?.position!==watermark.positionEvents)return null;
 const receipt=view.getOrderReceipt(ack.context.accountId,ack.orderId),expected=expectedPending(ack);
 if(!expected||receipt.seq!==view.orderBarrier)return null;
 const proof={facts:expected.facts,status:receipt.status,watermark:watermark.sequence,sequence:receipt.seq,receivedAt:receipt.receivedAt,updatedAt:receipt.updatedAt};
 if(!proofMatches(ack,proof))return null;
 const f=proof.facts,details=receipt.details;
 if(!details||details.trailPrice!=null)return null;
 const context={...ack.context,orders:[{id:f.id,accountId:f.accountId,contractId:f.contractId,type:f.type,side:f.side,size:f.size,status:proof.status,limitPrice:f.type===1?f.price:null,stopPrice:f.type===4?f.price:null,trailPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null,updateTimestamp:new Date(proof.updatedAt).toISOString()}],positions:[]};
 return context.activeContract===true&&matchingView(view,context,now)?{context,proof}:null;
}
function createContinuationCandidate(getView,watermark,ack,action,now=Date.now){
 const initial=continuationEvidence(getView(),watermark,ack,now());
 if(!initial||action&&(!['modify','cancel'].includes(action.kind)||!ordinaryFastAction(action,initial.context)))return null;
 return {...initial,valid:()=>{
  const current=continuationEvidence(getView(),watermark,ack,now());
  return !!current&&current.proof.sequence===initial.proof.sequence&&current.proof.receivedAt===initial.proof.receivedAt&&(!action||ordinaryFastAction(action,current.context));
 }};
}
// The acknowledged composite reduction has no returned closing order ID.
// Correlate the exact post-dispatch market order and the two requested
// zero-fill cancellations in one unchanged stream generation. Receipt
// order is local; source clocks may be ahead of browser wall time.
// The receipt is only a lookup candidate, never sufficient to unlock.
function coordinatedReductionReceipt(view,watermark,ack,now=Date.now()){
 const {validCoordinatedRecovery}=require('./practiceCoordinatedCloseExperiment');
 const unavailable={status:'unavailable'},conflict={status:'conflict'},awaiting={status:'awaiting'};
 if(!validCoordinatedRecovery(ack)||ack.command.route!=='Position/partialCloseContract'||ack.acknowledged!==true||!watermark||!healthy(view)||view.generation!==watermark.generation||watermark.sentAt!==ack.sentAt||now<ack.sentAt||now-ack.sentAt>15000||!Number.isSafeInteger(view.orderBarrier)||view.orderBarrier<watermark.sequence||!Number.isFinite(view.diagnostics?.lastRelayAt)||now<view.diagnostics.lastRelayAt||now-view.diagnostics.lastRelayAt>10000||typeof view.getOrderReceiptsAfter!=='function')return unavailable;
 const c=ack.context,retired=ack.coordinatedClose.requests.slice(1).map(r=>r.body.orderId),side=c.positions[0].type===1?'Sell':'Buy';
 const rows=view.getOrderReceiptsAfter(c.accountId,watermark.sequence);
 if(!Array.isArray(rows))return unavailable;
 const ids=new Set(),sequences=new Set();
 for(const r of rows){
  if(!r||r.accountId!==c.accountId||r.contractId!==c.contractId||!Number.isSafeInteger(r.id)||r.id<=0||ids.has(r.id)||!Number.isSafeInteger(r.seq)||r.seq<=watermark.sequence||r.seq>view.orderBarrier||sequences.has(r.seq)||!Number.isFinite(r.receivedAt)||r.receivedAt<ack.sentAt||r.receivedAt>now||!Number.isFinite(r.updatedAt)||r.updatedAt<ack.sentAt-5000||r.updatedAt>now+5000)return conflict;
  ids.add(r.id);sequences.add(r.seq);
  const f=r.details;
  if(retired.includes(r.id)){
   const o=c.orders.find(o=>o.id===r.id);
   if(r.status!==3){if([1,6,7].includes(r.status)&&f?.fillVolume===0)continue;return conflict;}
   if(!f||f.type!==o.type||f.side!==side||f.size!==1||f.fillVolume!==0||f.parentOrderId!==o.parentOrderId||(f.linkedOrderId!==undefined&&(f.linkedOrderId??null)!==(o.linkedOrderId??null))||(f.limitPrice??null)!==(o.limitPrice??null)||(f.stopPrice??null)!==(o.stopPrice??null))return conflict;
  }else if(c.orders.some(o=>o.id===r.id||o.parentOrderId===r.id))return conflict;
 }
 const market=rows.filter(r=>!retired.includes(r.id));
 if(market.length>1)return conflict;
 if(!market.length||retired.some(id=>!rows.some(r=>r.id===id&&r.status===3)))return awaiting;
 const r=market[0],f=r.details;
 if(!f||f.type!==2||f.side!==side||f.size!==1||f.parentOrderId!=null||f.linkedOrderId!=null)return conflict;
 if(r.status!==2)return [1,6].includes(r.status)&&f.fillVolume===0?awaiting:conflict;
 if(f.fillVolume!==1)return conflict;
 return {status:'matched',orderId:r.id,updatedAt:r.updatedAt,sequence:r.seq};
}
async function verifyCoordinatedReductionReceipt({getView,watermark,ack,lookup,now=Date.now,returnProof=false}){
 const first=coordinatedReductionReceipt(getView(),watermark,ack,now());
 if(first.status!=='matched')return first.status;
 const row=await lookup(first.orderId),c=ack.context,after=coordinatedReductionReceipt(getView(),watermark,ack,now());
 if(after.status!=='matched'||after.orderId!==first.orderId||after.sequence!==first.sequence||after.updatedAt!==first.updatedAt)return 'conflict';
 // Independent direct provider terminal row. No time-window inference,
 // no guessed order ID, no acceptance from the stream alone.
 if(!row||row.id!==first.orderId||row.accountId!==c.accountId||row.contractId!==c.contractId||row.type!==2||row.side!==(c.positions[0].type===1?1:0)||row.size!==1||row.status!==2||row.fillVolume!==1||row.parentOrderId!=null||row.linkedOrderId!=null||!Number.isFinite(row.filledPrice)||row.filledPrice<=0||Date.parse(row.updateTimestamp)!==first.updatedAt)return 'conflict';
 return returnProof?{...after,filledPrice:row.filledPrice}:'matched';
}
// The terminal burst may arrive just after the acknowledgement. Observe
// only the existing in-memory projection for a short bounded window while
// the independent direct book and child-history reads run concurrently.
// An unavailable/conflicting receipt exits immediately; never retry an
// exact provider lookup. No new subscription, polling request or mutation.
async function awaitCoordinatedReductionProof({getView,watermark,ack,lookup,now=Date.now,clock=()=>performance.now(),delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),assertReady=()=>{}}){
 const started=clock(),budget=150,interval=15;
 for(let attempt=0;attempt<=budget/interval;attempt++){
  assertReady();
  if(attempt>0&&clock()-started>budget)return 'awaiting';
  const result=await verifyCoordinatedReductionReceipt({getView,watermark,ack,lookup,now,returnProof:true});
  assertReady();
  if(result!=='awaiting')return result;
  const remaining=budget-(clock()-started);
  if(attempt===budget/interval||remaining<=0)return 'awaiting';
  await delay(Math.min(interval,remaining));
 }
 return 'awaiting';
}
module.exports={captureOrderWatermark,observeOrderReceipt,continuationEvidence,createContinuationCandidate,coordinatedReductionReceipt,verifyCoordinatedReductionReceipt,awaitCoordinatedReductionProof};
