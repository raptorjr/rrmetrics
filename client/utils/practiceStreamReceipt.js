// Observe an exact, post-send User Hub receipt, never inferred from the
// chart book or absence of an order. This is not proof of gap-free delivery.
const healthy=v=>v?.mode==='websocket'&&v.userStream==='User WebSocket connected'&&v.stale===false&&v.baselineReady===true&&v.unsafe===false&&v.generation!=null&&v.orderConflicts===0&&v.positionConflicts===0&&v.orderRejected===0&&v.positionRejected===0&&v.diagnostics?.rejectedOrders===0&&v.diagnostics?.rejectedPositions===0&&v.diagnostics?.unrecognizedCount===0;
function captureOrderWatermark(view,attempt){
 if(!healthy(view)||!Number.isSafeInteger(view.orderBarrier)||view.orderBarrier<0)return null;
 return {generation:view.generation,sequence:view.orderBarrier,sentAt:attempt.sentAt};
}
function observeOrderReceipt(view,watermark,ack,now=Date.now()){
 const report=(status,receipt=null)=>({status,...(receipt&&Number.isFinite(receipt.receivedAt)?{receiptMs:Math.max(0,receipt.receivedAt-ack.sentAt)}:{})});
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
module.exports={captureOrderWatermark,observeOrderReceipt};
