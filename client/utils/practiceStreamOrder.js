// The live stream's report of one order that has finished (filled,
// cancelled, expired or rejected), for the Dynamic OCO engine. Owner
// decision 2026-12-28: a fill the stream reported is enough to act on, as
// order checks have used the stream since 2026-12-21. Only while the stream
// is connected and whole; anything uncertain returns null, and the engine
// asks TopstepX as before.
const FINISHED=[2,3,4,5];
const whole=v=>!!v&&v.mode==='websocket'&&v.userStream==='User WebSocket connected'&&v.unsafe!==true&&typeof v.getOrderReceipt==='function';
function streamFinishedOrder(view,accountId,orderId){
 if(!whole(view)||!Number.isSafeInteger(accountId)||!Number.isSafeInteger(orderId))return null;
 let r;try{r=view.getOrderReceipt(accountId,orderId);}catch{return null;}
 if(!r||r.accountId!==accountId||r.id!==orderId||!FINISHED.includes(r.status)||!Number.isFinite(r.updatedAt))return null;
 const fill=r.details?.fillVolume;
 // A fill must say how much; a cancel without a number filled nothing.
 if(r.status===2&&!(Number.isSafeInteger(fill)&&fill>0))return null;
 if(fill!=null&&!(Number.isSafeInteger(fill)&&fill>=0))return null;
 return {id:orderId,status:r.status,fillVolume:fill??0,updateTimestamp:new Date(r.updatedAt).toISOString()};
}
module.exports={streamFinishedOrder};
