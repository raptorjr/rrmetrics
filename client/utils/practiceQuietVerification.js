// One acknowledged attempt; never send a mutation here.
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function verifyAcknowledgedInBackground({reconcile,canRetry,continuePending,active=()=>true,delay=wait}){
 let attempts=0,last=null,error=false;
 const read=async()=>{attempts++;try{last=await reconcile();error=false;}catch{last=null;error=true;}};
 if(!active())return {aborted:true,attempts};
 await read();
 if(!active())return {aborted:true,attempts};
 if((error||!last?.outcome||last.locked)&&canRetry?.()===true){
  await delay(150);
  if(!active())return {aborted:true,attempts};
  await read();
 }
 // Only callers with exact acknowledged, still-working protection
 // evidence may extend observation. Bound the extra traffic; never
 // continue after a read error or a changed/unknown account book.
 for(const ms of [2000,6000,12000,15000]){
  if(!active()||error||last?.outcome&&!last.locked||canRetry?.()!==true||continuePending?.()!==true)break;
  await delay(ms);
  if(!active()||canRetry?.()!==true||continuePending?.()!==true)break;
  await read();
 }
 if(!active())return {aborted:true,attempts};
 if(error)return {attempts,problem:'Verification unavailable. Check TopstepX; do not repeat the action.'};
 if(!last?.outcome||last.locked)return {attempts,problem:'Order outcome not yet verified. Check TopstepX; do not repeat the action.'};
 const outcome=last.outcome;
 const problem=outcome==='rejected'?'Provider rejected the order.':outcome==='expired'?'Order expired.':outcome==='partially-filled-terminal'?'Order partially filled; remainder is no longer working. Check the remaining position.':null;
 return {attempts,outcome,problem};
}
// Existing read-only mirror data may wake verification after the bounded
// observation window. It never proves a fill or clears the durable lock.
function nativeTargetMirrorWake({record,accountId,contractId,position,orders,fresh}){
 const cmd=record?.command,c=record?.context;
 if(!fresh||record?.acknowledged!==true||cmd?.nativeTargetExit!==true||cmd.protectedClose!==true||cmd.route!=='Order/modify'||!c||c.accountId!==accountId||c.contractId!==contractId||!Number.isFinite(record.sentAt)||!Array.isArray(c.positions)||c.positions.length!==1||!Array.isArray(c.orders)||!Array.isArray(orders))return null;
 const old=c.positions[0],target=c.orders.find(o=>o.id===cmd.body?.orderId&&o.type===1);
 if(!target||record.orderId!==target.id||!Number.isSafeInteger(old.size)||old.size<1||target.size!==1||c.orders.length!==2*old.size)return null;
 const siblings=c.orders.filter(o=>o.type===4&&o.parentOrderId===target.parentOrderId&&(o.linkedOrderId===target.id||target.linkedOrderId===o.id));
 if(siblings.length!==1)return null;
 const remaining=old.size-1;
 if(remaining?(!position||position.providerId!==old.id||position.quantity!==remaining||position.marketKey!==contractId||position.direction!==(old.type===1?'long':'short')):!!position)return null;
 const survivorIds=c.orders.filter(o=>o.id!==target.id&&o.id!==siblings[0].id).map(o=>o.id);
 if(orders.length!==survivorIds.length||new Set(orders.map(o=>o.providerId)).size!==orders.length||!orders.every(o=>o.marketKey===contractId&&survivorIds.includes(o.providerId)))return null;
 return JSON.stringify([accountId,contractId,record.sentAt,target.id]);
}
module.exports={verifyAcknowledgedInBackground,nativeTargetMirrorWake};
