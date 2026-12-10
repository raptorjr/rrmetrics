// Bounded same-order execution chain. Only acknowledged ordinary flat
// pending actions with an exact post-send receipt can have a successor.
// A later REST book corroborates the final state, not historical prices.
const MAX_CHAIN=8,MAX_CHAIN_AGE_MS=15000;
const id=v=>Number.isSafeInteger(v)&&v>0;
const price=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
function orderFacts(o){
 if(!o||!id(o.id)||!id(o.accountId)||typeof o.contractId!=='string'||![1,4].includes(o.type)||![0,1].includes(o.side)||!id(o.size)||o.fillVolume!==0||o.parentOrderId!=null||o.linkedOrderId!=null||!price(o.type===1?o.limitPrice:o.stopPrice))return null;
 return {id:o.id,accountId:o.accountId,contractId:o.contractId,type:o.type,side:o.side,size:o.size,price:o.type===1?o.limitPrice:o.stopPrice};
}
const sameFacts=(a,b)=>!!a&&!!b&&['id','accountId','contractId','type','side','size','price'].every(k=>a[k]===b[k]);
function expectedPending(record){
 const c=record?.context,b=record?.command?.body,route=record?.command?.route;
 if(!c||!object(b)||!id(c.accountId)||typeof c.contractId!=='string'||!price(c.tickSize)||b.accountId!==c.accountId||!id(record.orderId)||!Number.isFinite(record.sentAt)||typeof record.acknowledged!=='boolean'||!Array.isArray(c.orders)||!Array.isArray(c.positions)||c.positions.length||record.command.protectedClose||b.stopLossBracket||b.takeProfitBracket)return null;
 let facts,prior=null;
 if(route==='Order/place'){
  if(c.orders.length||b.contractId!==c.contractId||![1,4].includes(b.type)||![0,1].includes(b.side)||!id(b.size)||!price(b.type===1?b.limitPrice:b.stopPrice))return null;
  facts={id:record.orderId,accountId:c.accountId,contractId:c.contractId,type:b.type,side:b.side,size:b.size,price:b.type===1?b.limitPrice:b.stopPrice};
 }else if(['Order/modify','Order/cancel'].includes(route)){
  if(c.orders.length!==1||b.orderId!==record.orderId||![1,6].includes(c.orders[0]?.status))return null;
  prior=orderFacts(c.orders[0]);
  if(!prior||prior.id!==record.orderId||prior.accountId!==c.accountId||prior.contractId!==c.contractId)return null;
  const nextPrice=prior.type===1?b.limitPrice:b.stopPrice;
  facts={...prior,size:b.size??prior.size,price:nextPrice??prior.price};
  if(!id(facts.size)||!price(facts.price)||route==='Order/modify'&&sameFacts(facts,prior)||route==='Order/cancel'&&!sameFacts(facts,prior))return null;
 }else return null;
 return {route,facts,prior,status:route==='Order/cancel'?3:null};
}
function proofMatches(record,proof){
 const e=expectedPending(record);
 if(!e||!record.acknowledged||!proof||e.status===3||![1,6].includes(proof.status)||!sameFacts(e.facts,proof.facts)||!Number.isSafeInteger(proof.watermark)||proof.watermark<0||!Number.isSafeInteger(proof.sequence)||proof.sequence<=proof.watermark||!Number.isFinite(proof.receivedAt)||proof.receivedAt<record.sentAt||proof.receivedAt-record.sentAt>MAX_CHAIN_AGE_MS||!Number.isFinite(proof.updatedAt)||proof.updatedAt<record.sentAt-5000||proof.updatedAt>proof.receivedAt+5000)return false;
 return true;
}
function validPendingChain(entries){
 if(!Array.isArray(entries)||entries.length<2||entries.length>MAX_CHAIN)return false;
 const first=entries[0]?.record,initial=expectedPending(first);
 if(!initial)return false;
 let previous=null;
 for(let i=0;i<entries.length;i++){
  const current=entries[i]?.record,e=expectedPending(current);
  if(!e||current.context.tickSize!==first.context.tickSize||current.sentAt<first.sentAt||current.sentAt-first.sentAt>MAX_CHAIN_AGE_MS)return false;
  if(i>0){
   if(!previous||!proofMatches(previous,previous.streamProof)||e.route==='Order/place'||!sameFacts(e.prior,previous.streamProof.facts)||current.context.orders[0].status!==previous.streamProof.status||current.sentAt<previous.streamProof.receivedAt)return false;
   const priorTime=Date.parse(current.context.orders[0].updateTimestamp);
   if(priorTime!==previous.streamProof.updatedAt)return false;
  }
  if(i<entries.length-1){
   if(!proofMatches(current,current.streamProof)||previous&&current.streamProof.watermark<previous.streamProof.sequence)return false;
  }else if(current.streamProof!==undefined)return false;
  previous=current;
 }
 return true;
}
function finalChainOutcome(record,state,evidence,outcome){
 const e=expectedPending(record);
 if(!e||record.acknowledged!==true||!state||state.accountId!==record.context.accountId||state.contractId!==record.context.contractId||state.tickSize!==record.context.tickSize||!Array.isArray(state.positions)||state.positions.length!==0||!Array.isArray(state.orders)||!sameFacts(e.facts,orderFacts(evidence)))return false;
 if(e.route==='Order/cancel')return outcome==='cancelled'&&evidence.status===3&&state.orders.length===0;
 return outcome===(e.route==='Order/place'?'working':'modified')&&[1,6].includes(evidence.status)&&state.orders.length===1&&[1,6].includes(state.orders[0].status)&&sameFacts(e.facts,orderFacts(state.orders[0]));
}
// Explicit user-reviewed cleanup is not attribution. Require whole account
// flat and the exact final target terminal, even if its last response was lost.
function flatChainRecovery(record,state,evidence){
 const e=expectedPending(record),o=evidence;
 return !!e&&e.route!=='Order/place'&&state?.accountId===record.context.accountId&&state.contractId===record.context.contractId&&state.tickSize===record.context.tickSize&&Array.isArray(state.orders)&&state.orders.length===0&&Array.isArray(state.positions)&&state.positions.length===0&&o?.id===e.facts.id&&o.accountId===e.facts.accountId&&o.contractId===e.facts.contractId&&o.type===e.facts.type&&o.side===e.facts.side&&[e.prior.size,e.facts.size].includes(o.size)&&[2,3,4,5].includes(o.status)&&Number.isSafeInteger(o.fillVolume)&&o.fillVolume>=0&&o.fillVolume<=o.size&&Number.isFinite(Date.parse(o.updateTimestamp))&&Date.parse(o.updateTimestamp)>=record.sentAt-5000;
}
module.exports={MAX_CHAIN,MAX_CHAIN_AGE_MS,orderFacts,sameFacts,expectedPending,proofMatches,validPendingChain,finalChainOutcome,flatChainRecovery};
