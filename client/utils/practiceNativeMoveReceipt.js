// Native price-only amendments may use a fresh complete REST book plus
// an exact post-send User Hub event. No stream-only release, no guessed
// links/positions, no continuation past a mismatch or missing event.
const {captureOrderWatermark}=require('./practiceStreamReceipt');
const {matchingView,nativeMatchingReport}=require('./practiceFastPreflight');
const {nativeMove,assessMove,validMove}=require('./practiceNativeUnitMove');
const id=v=>Number.isSafeInteger(v)&&v>0;
function captureNativeMoveWatermark(view,attempt,now=Date.now()){
 // Native books: TopstepX links TP→SL one way, so use the narrow native
 // matcher (carries only an independently observed explicit null link).
 if(!nativeMove(attempt)||nativeMatchingReport(view,attempt.context,now).status!=='matched')return null;
 const watermark=captureOrderWatermark(view,attempt);
 return watermark&&Number.isSafeInteger(watermark.accountEvents)&&watermark.accountEvents>=0&&Number.isSafeInteger(watermark.positionEvents)&&watermark.positionEvents>=0?{...watermark,nativeBeforeMatched:true}:null;
}
function nativeMoveReceipt(view,watermark,ack,state,now=Date.now(),match=matchingView){
 const report=(status,r)=>({status,...(r?{receiptMs:Math.max(0,r.receivedAt-ack.sentAt)}:{})});
 if(!watermark?.nativeBeforeMatched||!nativeMove(ack)||ack.acknowledged!==true||!id(ack.orderId))return report('unavailable');
 if(!assessMove(ack,state,state?.orders))return report('direct book differs');
 if(!view||view.generation!==watermark.generation||watermark.sentAt!==ack.sentAt||now<ack.sentAt||now-ack.sentAt>15000||!Number.isSafeInteger(view.orderBarrier)||view.orderBarrier<=watermark.sequence||view.diagnostics?.counts?.account!==watermark.accountEvents||view.diagnostics?.counts?.position!==watermark.positionEvents||!match(view,state,now))return report('stream changed, stale or differs');
 const r=view.getOrderReceipt?.(state.accountId,ack.orderId);
 if(!r||r.seq!==view.orderBarrier||r.seq<=watermark.sequence||!Number.isFinite(r.receivedAt)||r.receivedAt<ack.sentAt||r.receivedAt>now)return report('awaiting exact post-send event');
 const current=state.orders.find(o=>o.id===ack.orderId);
 if(!current||r.id!==current.id||r.accountId!==state.accountId||r.contractId!==state.contractId||r.status!==current.status||!Number.isFinite(r.updatedAt)||r.updatedAt<ack.sentAt-5000||r.updatedAt>now+5000||Date.parse(current.updateTimestamp)!==r.updatedAt)return report('event identity or time differs');
 const d=r.details;
 if(!d||!['type','side','size','fillVolume','parentOrderId','linkedOrderId'].every(k=>Object.hasOwn(d,k))||!Number.isSafeInteger(d.fillVolume)||!id(d.parentOrderId))return report('incomplete event fields');
 if(d.type!==current.type||d.side!==(current.side===0?'Buy':'Sell')||d.size!==current.size||d.fillVolume!==0||d.parentOrderId!==current.parentOrderId||(d.linkedOrderId??null)!==(current.linkedOrderId??null)||!['limitPrice','stopPrice','trailPrice'].every(k=>(d[k]??null)===(current[k]??null)&&(current[k]==null||Object.hasOwn(d,k))))return report('event facts differ',r);
 return report('matched',r);
}
// Stream-only verification (owner decision 2026-12-21, only while the
// stream authority is active). Build the exact expected post-move book from
// the reviewed pre-send book: same rows, only the chosen child's requested
// price and its event update time changed. Accept only when the complete
// stream book equals that book AND the exact post-send event matches it
// (nativeMoveReceipt). Bounded short wait for the event; otherwise null,
// and the caller reads the REST book exactly as before.
function expectedMoveState(ack,receipt){
 const c=ack.context,b=ack.command.body,plan=validMove(c,b);
 if(!plan||!receipt||!Number.isFinite(receipt.updatedAt))return null;
 return {...c,accounts:c.accounts.map(a=>({...a})),positions:c.positions.map(p=>({...p})),orders:c.orders.map(o=>o.id===b.orderId?{...o,[plan.field]:b[plan.field],updateTimestamp:new Date(receipt.updatedAt).toISOString()}:{...o})};
}
async function nativeMoveStreamOnly({getView,watermark,ack,now=Date.now,active=()=>true,waitMs=600,stepMs=25,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 if(!watermark?.nativeBeforeMatched||!nativeMove(ack)||ack.acknowledged!==true||!id(ack.orderId)||!Array.isArray(ack.context?.orders))return null;
 const until=now()+waitMs;
 for(;;){
  if(!active())return null;
  const view=getView?.(),receipt=view?.getOrderReceipt?.(ack.context.accountId,ack.orderId);
  if(receipt&&receipt.seq>watermark.sequence){
   const state=expectedMoveState(ack,receipt);
   if(!state||!assessMove(ack,state,state.orders))return {status:'expected book invalid'};
   // TopstepX links TP→SL one way: the stream omits the stop's link field
   // that REST reports as an explicit null. Use the existing narrow native
   // matcher, which only carries that independently observed null.
   const proof=nativeMoveReceipt(view,watermark,ack,state,now(),(v,st,n)=>nativeMatchingReport(v,st,n).status==='matched');
   if(proof.status==='matched')return active()?{status:'matched',state,receiptMs:proof.receiptMs}:null;
   if(proof.status!=='awaiting exact post-send event')return {status:proof.status};
  }
  if(now()>=until)return {status:'no event in time'};
  await sleep(stepMs);
 }
}
module.exports={captureNativeMoveWatermark,nativeMoveReceipt,nativeMoveStreamOnly,expectedMoveState};
