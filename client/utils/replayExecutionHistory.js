const MAX_COMPLETED_TRADES=20000;
const defaultExecutionHistory=()=>({enabled:true,mode:'custom',count:5,connect:true,quantities:true});
const validExecutionCount=value=>value!==''&&Number.isSafeInteger(Number(value))&&Number(value)>=1&&Number(value)<=MAX_COMPLETED_TRADES;
function normalizeExecutionHistory(value){
 const base=defaultExecutionHistory();
 return {enabled:typeof value?.enabled==='boolean'?value.enabled:base.enabled,
  mode:['last','custom','all'].includes(value?.mode)?value.mode:base.mode,
  count:validExecutionCount(value?.count)?Number(value.count):base.count,
  connect:typeof value?.connect==='boolean'?value.connect:base.connect,
  quantities:typeof value?.quantities==='boolean'?value.quantities:base.quantities};
}
// The stored fill order is authoritative, even at equal timestamps. A count
// selects complete round trips, never a partial suffix of their executions.
// Only the current replay period is supplied: earlier random practice months
// can have overlapping source dates and different price masks.
function replayExecutionHistory(completed,position,preferences){
 const p=normalizeExecutionHistory(preferences);
 if(!p.enabled)return [];
 const selected=p.mode==='all'?completed:p.mode==='last'?completed.slice(-1):completed.slice(-p.count);
 return [...selected,...(position?[position]:[])].map(trade=>({
  id:trade.id,executions:trade.fills.map(f=>({
   time:f.time*1000,price:f.price,side:f.direction==='long'?'buy':'sell',
   quantity:f.quantity,kind:f.kind,...(f.reason?{reason:f.reason}:{})
  }))
 }));
}
module.exports={MAX_COMPLETED_TRADES,defaultExecutionHistory,validExecutionCount,normalizeExecutionHistory,replayExecutionHistory};
