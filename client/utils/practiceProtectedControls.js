// Projected rows are only a UI hint. The direct execution engine still
// requires fresh, complete account-wide state and explicit native confirmation.
const {practiceQuantityCeiling}=require('./projectxPracticeExecution');
const boundedQuantity=(q,contractId)=>Number.isSafeInteger(q)&&q>=1&&q<=practiceQuantityCeiling(contractId);
function protectedControlCandidate(position,orders){
 if(!position||!boundedQuantity(position.quantity,position.marketKey)||!['long','short'].includes(position.direction)||!Number.isSafeInteger(position.providerId)||!Array.isArray(orders)||orders.length!==2)return false;
 return orders[0].providerId!==orders[1].providerId&&orders.every(o=>Number.isSafeInteger(o.providerId)&&o.marketKey===position.marketKey&&o.quantity===position.quantity&&o.direction===(position.direction==='long'?'short':'long')&&[1,6].includes(o.providerStatus)&&o.fillVolume===0&&o.parentOrderId==null)&&orders.some(o=>o.exitRole==='TP'&&o.providerType===1)&&orders.some(o=>o.exitRole==='SL'&&o.providerType===4);
}
function protectedMarketAction(position,orders,direction,quantity,type){
 if(!protectedControlCandidate(position,orders)||!boundedQuantity(quantity,position.marketKey)||type!=='market'||!['long','short'].includes(direction))return null;
 if(position.direction===direction)return position.quantity+quantity<=practiceQuantityCeiling(position.marketKey)?'protectedAdd':null;
 return quantity<position.quantity?'protectedReduce':quantity===position.quantity?'protectedClose':null;
}
function protectedCloseAvailable(position,orders){return protectedControlCandidate(position,orders);}
function protectedReviewKey(position,orders){
 if(!protectedControlCandidate(position,orders))return null;
 return JSON.stringify([position.providerId,position.marketKey,position.direction,position.quantity,position.entryPrice,orders.map(o=>[o.providerId,o.providerType,o.providerStatus,o.quantity,o.rawPrice,o.fillVolume]).sort((a,b)=>a[0]-b[0])]);
}
module.exports={protectedControlCandidate,protectedMarketAction,protectedCloseAvailable,protectedReviewKey};
