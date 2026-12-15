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
module.exports={verifyAcknowledgedInBackground};
