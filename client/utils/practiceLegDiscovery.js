// Leg discovery (owner decision 2026-12-19): Practice-only, runner-only.
// Question: with ONE native OCO pair covering two contracts, can the take-
// profit leg be resized, and when that smaller leg fills, does TopstepX
// reduce, keep or cancel the linked stop? The normal chart and ticket keep
// the "no size change on linked protection" guard; only an automated
// scenario action (scenarioBookKey) on MGC reaches these commands.
// Outcomes are fixed observation classes, never retries or cleanup.
const MGC=/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/;
const MAX_THROUGH_TICKS=50;
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const id=n=>Number.isSafeInteger(n)&&n>0;
const LEG_OUTCOMES=Object.freeze({
 resize:Object.freeze(['leg-resized-sibling-unchanged','leg-resized-sibling-resized']),
 exit:Object.freeze(['leg-exit-sibling-reduced','leg-exit-sibling-unchanged','leg-exit-sibling-gone','leg-exit-sibling-replaced'])
});
// One position (1–2 contracts) whose working orders are the children of one
// filled parent: at most one limit TP and one fixed stop, opposite side,
// sizes 1–2, unfilled and consistently linked. Absent legs are allowed.
function legBook(b){
 if(!b||b.activeContract!==true||!id(b.accountId)||typeof b.contractId!=='string'||!MGC.test(b.contractId)||!positive(b.tickSize)||!Array.isArray(b.positions)||!Array.isArray(b.orders)||b.positions.length!==1||b.orders.length>2)return null;
 const p=b.positions[0];
 if(!p||p.accountId!==b.accountId||p.contractId!==b.contractId||!id(p.id)||![1,2].includes(p.type)||![1,2].includes(p.size)||!positive(p.averagePrice))return null;
 const side=p.type===1?1:0,target=b.orders.filter(o=>o?.type===1),stop=b.orders.filter(o=>o?.type===4);
 if(target.length>1||stop.length>1||target.length+stop.length!==b.orders.length)return null;
 const parents=new Set(b.orders.map(o=>o.parentOrderId));
 if(parents.size>1||b.orders.some(o=>o.accountId!==b.accountId||o.contractId!==b.contractId||!id(o.id)||o.side!==side||![1,2].includes(o.size)||![1,6].includes(o.status)||o.fillVolume!==0||!id(o.parentOrderId)||!positive(o.type===1?o.limitPrice:o.stopPrice)))return null;
 const t=target[0]??null,s=stop[0]??null;
 if(t&&s&&(t.linkedOrderId!=null&&t.linkedOrderId!==s.id||s.linkedOrderId!=null&&s.linkedOrderId!==t.id))return null;
 return {position:p,target:t,stop:s,parentId:b.orders[0]?.parentOrderId??null};
}
function legBookKey(b){
 const v=legBook(b);if(!v)return null;
 const row=o=>o&&[o.id,o.type,o.side,o.size,o.status,o.type===1?o.limitPrice:o.stopPrice,o.parentOrderId,o.linkedOrderId??null,o.updateTimestamp??null];
 return JSON.stringify(['leg',b.accountId,b.contractId,b.tickSize,[v.position.id,v.position.type,v.position.size,v.position.averagePrice],row(v.target),row(v.stop)]);
}
// The full two-contract pair right after entry: both legs present at size two.
const fullPair=v=>!!v&&v.position.size===2&&v.target?.size===2&&v.stop?.size===2&&v.target.parentOrderId===v.stop.parentOrderId;
const resizedPair=v=>!!v&&v.position.size===2&&v.target?.size===1&&!!v.stop;
const marketable=(side,price,mark,tick)=>positive(price)&&positive(mark)&&positive(tick)&&(side===1?price<mark&&mark-price<=MAX_THROUGH_TICKS*tick+1e-9:price>mark&&price-mark<=MAX_THROUGH_TICKS*tick+1e-9);
function checkedPrice(price,tick){const ticks=Math.round(price/tick);return positive(price)&&Math.abs(price/tick-ticks)<1e-6?Number((ticks*tick).toPrecision(14)):null;}
// Returns a command or null. Callers must supply the fresh provider context.
function prepareLegCommand(action,context){
 if(!['nativeLegResize','nativeLegExit'].includes(action?.kind)||!Object.hasOwn(action,'scenarioBookKey')||context?.activeContract!==true||!MGC.test(context.contractId))return null;
 const v=legBook(context);
 if(!v||v.position.id!==action.positionId||v.target?.id!==action.orderId)return null;
 if(action.kind==='nativeLegResize'){
  if(!fullPair(v)||action.expectedSize!==2||action.quantity!==1)return null;
  return {route:'Order/modify',body:{accountId:context.accountId,orderId:v.target.id,size:1},legDiscovery:'resize'};
 }
 const price=checkedPrice(action.price,context.tickSize);
 if(!resizedPair(v)||action.expectedSize!==1||action.expectedPrice!==v.target.limitPrice||price===null||!marketable(v.target.side,price,action.marketPrice,context.tickSize))return null;
 return {route:'Order/modify',body:{accountId:context.accountId,orderId:v.target.id,limitPrice:price},legDiscovery:'exit'};
}
// Recheck after authorization, immediately before the single send.
function legExitPriceValid(context,body,mark){const v=legBook(context);return !!v&&resizedPair(v)&&v.target.id===body?.orderId&&marketable(v.target.side,body.limitPrice,mark,context.tickSize);}
const legCommand=ack=>['resize','exit'].includes(ack?.command?.legDiscovery)&&ack.command.route==='Order/modify';
// Fixed observation class, or null to keep the durable lock for recovery.
function legOutcome(ack,state,row){
 const c=ack?.context,b=ack?.command?.body;
 if(!legCommand(ack)||ack.acknowledged!==true||!c||!state||state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize)return null;
 const before=legBook(c);
 if(!before||before.target?.id!==b.orderId||!row||row.id!==b.orderId||row.accountId!==c.accountId||row.contractId!==c.contractId||!Number.isFinite(Date.parse(row.updateTimestamp))||Date.parse(row.updateTimestamp)<ack.sentAt-5000)return null;
 const scoped=rows=>rows.filter(r=>r.accountId===c.accountId&&r.contractId===c.contractId);
 if(scoped(state.orders).length!==state.orders.length||scoped(state.positions).length!==state.positions.length)return null;
 const p=state.positions.length===1?state.positions[0]:null;
 if(!p||p.id!==before.position.id||p.type!==before.position.type)return null;
 const stop=state.orders.find(o=>o.id===before.stop.id)??null,target=state.orders.find(o=>o.id===before.target.id)??null;
 const sameStop=o=>o.type===4&&o.side===before.stop.side&&o.stopPrice===before.stop.stopPrice&&o.parentOrderId===before.stop.parentOrderId&&[1,6].includes(o.status)&&o.fillVolume===0;
 if(ack.command.legDiscovery==='resize'){
  if(state.orders.some(o=>o!==stop&&o!==target))return null;
  if(!fullPair(before)||p.size!==2||!target||!stop||row.size!==1||![1,6].includes(row.status)||row.fillVolume!==0||target.size!==1||target.fillVolume!==0||target.limitPrice!==before.target.limitPrice||!sameStop(stop))return null;
  return stop.size===2?'leg-resized-sibling-unchanged':stop.size===1?'leg-resized-sibling-resized':null;
 }
 if(!resizedPair(before)||target||row.status!==2||row.fillVolume!==1||row.size!==1||p.size!==1)return null;
 if(!stop){
  if(state.orders.length===0)return 'leg-exit-sibling-gone';
  // The provider may retire the old stop and issue a new one-contract stop.
  const n=state.orders[0];
  return state.orders.length===1&&id(n.id)&&n.id!==before.stop.id&&n.size===1&&sameStop({...n,parentOrderId:before.stop.parentOrderId})?'leg-exit-sibling-replaced':null;
 }
 if(state.orders.some(o=>o!==stop))return null;
 if(!sameStop(stop))return null;
 return stop.size===1?'leg-exit-sibling-reduced':stop.size===2?'leg-exit-sibling-unchanged':null;
}
// Durable recovery: the stored context must still describe the same scope.
function validLegRecord(record){
 const b=record?.command?.body,c=record?.context;
 if(!legCommand(record)||!id(b?.orderId)||record.orderId!==b.orderId)return false;
 const v=legBook(c);if(!v||v.target?.id!==b.orderId)return false;
 return record.command.legDiscovery==='resize'?fullPair(v)&&b.size===1&&Object.keys(b).length===3:resizedPair(v)&&positive(b.limitPrice)&&Object.keys(b).length===3;
}
module.exports={LEG_OUTCOMES,MAX_THROUGH_TICKS,legBook,legBookKey,fullPair,resizedPair,prepareLegCommand,legExitPriceValid,legCommand,legOutcome,validLegRecord};
