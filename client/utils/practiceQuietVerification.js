const tradingTrace=require('./tradingDiagnostics');
// One acknowledged attempt; never send a mutation here.
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// One queued wake per acknowledged attempt. A matching mirror update can
// interrupt an idle delay, but cannot start a concurrent verification.
function createVerificationWake({setTimer=setTimeout,clearTimer=clearTimeout}={}){
 let queued=false,used=false,closed=false,pending=null;
 const take=()=>{if(closed||used||!queued)return false;queued=false;used=true;return true;};
 const notify=()=>{
  if(closed||used)return false;
  queued=true;
  if(pending&&take())pending();
  return true;
 };
 const delay=ms=>{
  if(closed||take())return Promise.resolve();
  return new Promise(resolve=>{
   const finish=()=>{clearTimer(timer);pending=null;resolve();};
   const timer=setTimer(finish,ms);pending=finish;
  });
 };
 const dispose=()=>{closed=true;queued=false;pending?.();};
 return {take,notify,delay,dispose};
}
// Only fixed categories, allowlisted read routes and numeric HTTP status
// may enter copied diagnostics. Never retain arbitrary exception text.
function verificationFailure(error,attempt){
 const m=typeof error?.message==='string'?error.message:'';
 const stage=['order-evidence','account-snapshot','terminal-confirmation','validation','release'].includes(error?.verificationStage)?error.verificationStage:'reservation-or-read';
 const validation=new Map([
  ['Native order query invalid.',['Order/v2/query','invalid-page']],
  ['Native order query scope invalid.',['Order/v2/query','scope-or-duplicate']],
  ['Complete working and suspended order state unavailable.',['Order/v2/query','incomplete-open-book']],
  ['Practice account unavailable.',['Account/search','account-unavailable']],
  ['Practice position state unavailable.',['Position/searchOpen','invalid-position']],
  ['Practice order state unavailable.',[null,'invalid-order']],
  ['Practice account state unavailable.',[null,'invalid-row']],
  ['Practice reconciliation unavailable.',[null,'account-or-book']],
  ['Exact contract or fresh account state unavailable.',[null,'contract-or-age']]
 ]).get(m);
 const route=['Account/search','Contract/searchById','Order/v2/query','Order/searchOpen','Order/searchById','Position/searchOpen','Trade/search','Order/search'].includes(error?.providerReadRoute)?error.providerReadRoute:validation?.[0];
 const http=/^HTTP ([1-5]\d\d)$/.exec(m);
 const reason=validation?.[1]??(http?'http':m==='Practice execution not ready.'?'scope-not-ready':m==='REST request timed out'?'timeout':m.startsWith('Browser network request blocked or failed')?'network':m==='Cancelled'?'cancelled':m==='Invalid JSON response'?'invalid-json':m.startsWith('Provider rejected request')?'provider-rejected':m.startsWith('Native order query')?'native-query-validation':m==='Protected close evidence unavailable.'?'child-evidence-unavailable':m==='Complete working and suspended order state unavailable.'?'incomplete-open-book':m==='Practice account unavailable.'?'account-unavailable':m.includes('reservation')||m.startsWith('Another device')?'reservation':m==='Practice execution locked.'?'execution-locked':'unknown');
 return {attempt,stage,reason,...(route?{route}:{}),...(http?{httpStatus:Number(http[1])}:{})};
}
async function verifyAcknowledgedInBackground({reconcile,canRetry,continuePending,active=()=>true,delay=wait,wake,operation}){
 let attempts=0,last=null,error=false;const failures=[];
 const details=()=>failures.length?{failures:[...failures]}:{};
 const read=async()=>{attempts++;tradingTrace.record('verify-start',{operation,attempt:attempts});try{last=await reconcile();error=false;tradingTrace.record('verify-end',{operation,attempt:attempts,outcome:last?.outcome,locked:last?.locked});}catch(e){last=null;error=true;const failure=verificationFailure(e,attempts);failures.push(failure);tradingTrace.record('verify-failure',{operation,...failure,statusCode:failure.httpStatus});}};
 if(!active())return {aborted:true,attempts};
 await read();
 if(!active())return {aborted:true,attempts};
 if((error||!last?.outcome||last.locked)&&canRetry?.()===true){
  tradingTrace.record('verify-wait',{operation,delayMs:150});await (wake?.delay??delay)(150);
  if(!active())return {aborted:true,attempts};
  if(canRetry?.()===true)await read();
 }
 // Only callers with exact acknowledged, still-working protection
 // evidence may extend observation. Bound the extra traffic; never
 // continue after a read error or a changed/unknown account book.
 for(const ms of [2000,6000,12000,15000]){
  if(!active()||error||last?.outcome&&!last.locked||canRetry?.()!==true||continuePending?.()!==true)break;
  tradingTrace.record('verify-wait',{operation,delayMs:ms});await (wake?.delay??delay)(ms);
  if(!active()||canRetry?.()!==true||continuePending?.()!==true)break;
  await read();
 }
 // An exact mirror transition that arrived during a read may request one
 // immediate final read, even after an initial transient read failure.
 // The existing strict verifier alone decides whether to release the lock.
 if(active()&&(error||!last?.outcome||last.locked)&&canRetry?.()===true&&wake?.take())await read();
 if(!active())return {aborted:true,attempts};
 if(error)return {attempts,...details(),problem:'Verification unavailable. Check TopstepX; do not repeat the action.'};
 if(!last?.outcome||last.locked)return {attempts,...details(),problem:'Order outcome not yet verified. Check TopstepX; do not repeat the action.'};
 const outcome=last.outcome;
 const problem=outcome==='rejected'?'Provider rejected the order.':outcome==='expired'?'Order expired.':outcome==='partially-filled-terminal'?'Order partially filled; remainder is no longer working. Check the remaining position.':null;
 return {attempts,outcome,problem,...details()};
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
// The projected/displayed account book can remain stale for several seconds
// after the exact terminal User Hub events arrive. Those receipts may wake
// one authoritative read even when the stream is incomplete. They never
// establish a verified outcome or authorize a provider mutation.
function nativeTargetReceiptWake({record,accountId,contractId,view,now=Date.now()}){
 const c=record?.context,b=record?.command?.body;
 if(record?.acknowledged!==true||record.command?.nativeTargetExit!==true||record.command.protectedClose!==true||record.command.route!=='Order/modify'||!c||c.accountId!==accountId||c.contractId!==contractId||!Number.isFinite(record.sentAt)||now<record.sentAt||now-record.sentAt>60000||!Array.isArray(c.orders)||!Array.isArray(c.positions)||c.positions.length!==1||view?.mode!=='websocket'||view.userStream!=='User WebSocket connected'||typeof view.getOrderReceipt!=='function')return null;
 const tp=c.orders.find(o=>o.id===b?.orderId&&o.id===record.orderId&&o.type===1&&o.size===1);
 if(!tp)return null;
 const siblings=c.orders.filter(o=>o.type===4&&o.size===1&&o.parentOrderId===tp.parentOrderId&&(o.linkedOrderId===tp.id||tp.linkedOrderId===o.id));
 if(siblings.length!==1)return null;
 const sl=siblings[0];
 const matches=(old,status,fill)=>{
  const x=view.getOrderReceipt(accountId,old.id),f=x?.details;
  return !!x&&x.accountId===accountId&&x.contractId===contractId&&x.id===old.id&&x.status===status&&Number.isFinite(x.receivedAt)&&x.receivedAt>=record.sentAt&&x.receivedAt<=now&&Number.isFinite(x.updatedAt)&&x.updatedAt>=record.sentAt-5000&&x.updatedAt<=now+5000&&!!f&&f.type===old.type&&f.side===(old.side===0?'Buy':'Sell')&&f.size===1&&f.fillVolume===fill&&f.parentOrderId===old.parentOrderId&&(f.linkedOrderId===undefined||(f.linkedOrderId??null)===(old.linkedOrderId??null));
 };
 if(!matches(tp,2,1)||!matches(sl,3,0))return null;
 return JSON.stringify([accountId,contractId,record.sentAt,tp.id]);
}
module.exports={verifyAcknowledgedInBackground,nativeTargetMirrorWake,nativeTargetReceiptWake,createVerificationWake,verificationFailure};
