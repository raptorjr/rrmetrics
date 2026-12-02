// RR-local simulation ONLY. No broker client or network dependency.
// Market/stop fills use the next qualifying actual trade, not quote price
// or a completed candle. Limit/target price improvement is allowed in this
// simplified model; queue position, spread, depth, fees and slippage are not modeled.
const {applyReplayFill,validateReplayOrderDraft,updateReplayLevels,evaluateEntryOrder,validateReplayEntry,snapReplayPrice}=require('./backtestingReplay');
const FRESH_MS=15000;
function validSpec(spec){return Number.isFinite(spec?.tickSize)&&spec.tickSize>0&&Number.isFinite(spec.pointValue)&&spec.pointValue>0&&Number.isInteger(spec.decimals)&&spec.decimals>=0&&spec.decimals<=8;}
// Bound both arrival age and source-clock skew. A single time outlier
// is not evidence that the whole stream stopped; never execute that tick.
function tradeTiming(t,now){
 if(!t||![t.ms,t.receivedAt,t.price,now].every(Number.isFinite)||t.price<=0)return 'invalid';
 const age=now-t.receivedAt,sourceAge=now-t.ms;
 if(age<0||sourceAge<=-FRESH_MS)return 'ahead';
 if(age>=FRESH_MS||sourceAge>=FRESH_MS)return 'late';
 return 'fresh';
}
function freshTrade(t,now){return tradeTiming(t,now)==='fresh';}
// Two clocks: action receipt time and provider timestamp watermark.
// A price observed before submission (or source time older than the
// last observed trade) must not fill a newly placed/modified order.
function afterAction(t,source,received){return t.ms>=source&&t.receivedAt>received;}
function checkPaperStream(state,previous,tick,now){
 const timing=tradeTiming(tick,now);
 const outOfOrder=timing==='fresh'&&previous?.contractId===tick.contractId&&tick.ms<previous.ms;
 const interrupted=!!previous&&(now-previous.receivedAt>=FRESH_MS||now<previous.receivedAt);
 const next=interrupted?pausePaper(state,'No eligible market trades for 15 seconds or device clock changed.'):state;
 return {state:next,accepted:timing==='fresh'&&!outOfOrder,reason:outOfOrder?'outOfOrder':timing};
}
function createPaperSession(contractId,spec){
 if(typeof contractId!=='string'||!contractId||!validSpec(spec))throw Error('Valid contract specification required');
 return {contractId,spec,position:null,pendingOrder:null,trades:[],sequence:0,protectiveAfter:0,protectiveReceivedAfter:0,pausedReason:'',message:'',executionError:''};
}
function pausePaper(state,reason){
 if(!state||state.pausedReason||(!state.position&&!state.pendingOrder))return state;
 return {...state,pausedReason:reason,message:'Paper execution suspended; no fills inferred during the gap.'};
}
function resumePaper(state,tick,now){
 if(!state||!freshTrade(tick,now)||tick.contractId!==state.contractId)return {error:'Wait for fresh trades on the original contract.'};
 // Old orders remain visible but may not execute until explicitly resumed.
 return {state:{...state,pausedReason:'',protectiveAfter:tick.ms,protectiveReceivedAfter:now,pendingOrder:state.pendingOrder?{...state.pendingOrder,afterMs:tick.ms,afterReceivedAt:now}:null,message:'Resumed from the next eligible trade; gap prices were not simulated.'}};
}
function submitPaperOrder(state,draft,tick,now){
 if(!state||state.pausedReason||!freshTrade(tick,now)||tick.contractId!==state.contractId)return {error:'Fresh, uninterrupted market trades required.'};
 if(state.pendingOrder)return {error:'Cancel the working order first.'};
 const {direction,type,quantity}=draft;
 if(!['long','short'].includes(direction)||!['market','limit','stop_market'].includes(type))return {error:'Unsupported order.'};
 const {triggerPrice,error}=validateReplayOrderDraft(state.position,direction,quantity,type,draft.price,tick.price,state.spec);
 if(error)return {error};
 const sequence=state.sequence+1;
 return {state:{...state,executionError:'',sequence,pendingOrder:{id:'paper-'+sequence,direction,type,quantity,triggerPrice,positionId:state.position?.id??null,stopPrice:null,targetPrice:null,afterMs:tick.ms,afterReceivedAt:now},message:'Paper '+type.replace('_',' ')+' submitted; waiting for a qualifying trade.'}};
}
function cancelPaperOrder(state,id){
 return state?.pendingOrder?.id===id?{...state,pendingOrder:null,pausedReason:state.position?state.pausedReason:'',message:'Paper order cancelled.'}:state;
}
function modifyPaperOrder(state,id,price,tick,now){
 if(!state||state.pausedReason||!freshTrade(tick,now)||tick.contractId!==state.contractId)return {error:'Fresh market trades required.'};
 const order=state.pendingOrder;if(!order||order.id!==id||order.type==='market')return {error:'Order no longer modifiable.'};
 const triggerPrice=snapReplayPrice(price,state.spec),error=validateReplayEntry(order.direction,order.type,triggerPrice,tick.price);
 if(error)return {error};
 return {state:{...state,pendingOrder:{...order,triggerPrice,afterMs:tick.ms,afterReceivedAt:now},message:'Paper order modified.'}};
}
function modifyPaperLevels(state,id,changes,tick,now){
 if(!state||state.pausedReason||!freshTrade(tick,now)||tick.contractId!==state.contractId)return {error:'Fresh market trades required.'};
 if(state.position?.id!==id)return {error:'Position changed.'};
 const result=updateReplayLevels(state.position,changes,tick.price,state.spec);
 return result.error?result:{state:{...state,position:result.position,protectiveAfter:tick.ms,protectiveReceivedAfter:now,message:'Paper protection updated.'}};
}
function finishFill(state,order,tick,reason){
 const {afterMs,afterReceivedAt,...fillOrder}=order;
 const result=applyReplayFill(state.position,fillOrder,tick.price,tick.ms/1000,state.spec,reason);
 if(result.error)return {...state,pendingOrder:null,message:result.error,executionError:result.error};
 return {...state,executionError:'',position:result.position,pendingOrder:null,trades:result.trade?[...state.trades,result.trade]:state.trades,message:reason+' @ '+tick.price,protectiveAfter:result.position?Math.max(state.protectiveAfter,tick.ms):0,protectiveReceivedAfter:result.position?tick.receivedAt:0};
}
function advancePaperTrade(state,tick,now){
 if(!state||state.pausedReason||tick.contractId!==state.contractId||!freshTrade(tick,now))return state;
 const p=state.position,order=state.pendingOrder;
 if(p&&afterAction(tick,state.protectiveAfter,state.protectiveReceivedAfter)){
  const long=p.direction==='long',stop=p.stopPrice!=null&&(long?tick.price<=p.stopPrice:tick.price>=p.stopPrice),target=p.targetPrice!=null&&(long?tick.price>=p.targetPrice:tick.price<=p.targetPrice);
  // A protective fill has priority and cancels any working adjustment.
  // Stop gaps use the observed traded price, not the unobserved stop price.
  if(stop||target)return finishFill(state,{direction:long?'short':'long',quantity:p.quantity},tick,stop?'Stop loss':'Take profit');
 }
 if(!order||!afterAction(tick,order.afterMs,order.afterReceivedAt))return state;
 if(order.positionId!==(p?.id??null))return cancelPaperOrder(state,order.id);
 const reason=order.type==='market'?(!p?'Market entry':p.direction===order.direction?'Scale in':'Scale out'):evaluateEntryOrder(order,{open:tick.price,high:tick.price,low:tick.price,close:tick.price})?.reason;
 return reason?finishFill(state,order,tick,reason):state;
}
module.exports={FRESH_MS,validSpec,freshTrade,tradeTiming,checkPaperStream,createPaperSession,pausePaper,resumePaper,submitPaperOrder,cancelPaperOrder,modifyPaperOrder,modifyPaperLevels,advancePaperTrade};
