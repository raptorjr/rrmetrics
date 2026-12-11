// Native price-only amendments may use a fresh complete REST book plus
// an exact post-send User Hub event. No stream-only release, no guessed
// links/positions, no continuation past a mismatch or missing event.
const {captureOrderWatermark}=require('./practiceStreamReceipt');
const {matchingView}=require('./practiceFastPreflight');
const {nativeMove,assessMove}=require('./practiceNativeUnitMove');
const id=v=>Number.isSafeInteger(v)&&v>0;
function captureNativeMoveWatermark(view,attempt,now=Date.now()){
 if(!nativeMove(attempt)||!matchingView(view,attempt.context,now))return null;
 const watermark=captureOrderWatermark(view,attempt);
 return watermark&&Number.isSafeInteger(watermark.accountEvents)&&watermark.accountEvents>=0&&Number.isSafeInteger(watermark.positionEvents)&&watermark.positionEvents>=0?{...watermark,nativeBeforeMatched:true}:null;
}
function nativeMoveReceipt(view,watermark,ack,state,now=Date.now()){
 const report=(status,r)=>({status,...(r?{receiptMs:Math.max(0,r.receivedAt-ack.sentAt)}:{})});
 if(!watermark?.nativeBeforeMatched||!nativeMove(ack)||ack.acknowledged!==true||!id(ack.orderId))return report('unavailable');
 if(!assessMove(ack,state,state?.orders))return report('direct book differs');
 if(!view||view.generation!==watermark.generation||watermark.sentAt!==ack.sentAt||now<ack.sentAt||now-ack.sentAt>15000||!Number.isSafeInteger(view.orderBarrier)||view.orderBarrier<=watermark.sequence||view.diagnostics?.counts?.account!==watermark.accountEvents||view.diagnostics?.counts?.position!==watermark.positionEvents||!matchingView(view,state,now))return report('stream changed, stale or differs');
 const r=view.getOrderReceipt?.(state.accountId,ack.orderId);
 if(!r||r.seq!==view.orderBarrier||r.seq<=watermark.sequence||!Number.isFinite(r.receivedAt)||r.receivedAt<ack.sentAt||r.receivedAt>now)return report('awaiting exact post-send event');
 const current=state.orders.find(o=>o.id===ack.orderId);
 if(!current||r.id!==current.id||r.accountId!==state.accountId||r.contractId!==state.contractId||r.status!==current.status||!Number.isFinite(r.updatedAt)||r.updatedAt<ack.sentAt-5000||r.updatedAt>now+5000||Date.parse(current.updateTimestamp)!==r.updatedAt)return report('event identity or time differs');
 const d=r.details;
 if(!d||!['type','side','size','fillVolume','parentOrderId','linkedOrderId'].every(k=>Object.hasOwn(d,k))||!Number.isSafeInteger(d.fillVolume)||!id(d.parentOrderId))return report('incomplete event fields');
 if(d.type!==current.type||d.side!==(current.side===0?'Buy':'Sell')||d.size!==current.size||d.fillVolume!==0||d.parentOrderId!==current.parentOrderId||(d.linkedOrderId??null)!==(current.linkedOrderId??null)||!['limitPrice','stopPrice','trailPrice'].every(k=>(d[k]??null)===(current[k]??null)&&(current[k]==null||Object.hasOwn(d,k))))return report('event facts differ',r);
 return report('matched',r);
}
module.exports={captureNativeMoveWatermark,nativeMoveReceipt};
