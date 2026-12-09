const {normalizeExecutionHistory,replayExecutionHistory}=require('./replayExecutionHistory');
const {liveHistoryRows}=require('./liveTradeHistory');
const validId=v=>Number.isSafeInteger(v)&&v>0;
const validLeg=(t,accountId)=>!!t&&validId(t.id)&&t.accountId===accountId&&typeof t.contractId==='string'&&t.voided===false&&Number.isFinite(Date.parse(t.creationTimestamp))&&Number.isFinite(t.price)&&validId(t.size)&&(t.side===0||t.side===1)&&(t.profitAndLoss===null||Number.isFinite(t.profitAndLoss));
const fill=t=>({time:Date.parse(t.creationTimestamp)/1000,price:t.price,direction:t.side===0?'long':'short',quantity:t.size,kind:t.profitAndLoss===null?'entry':'exit'});
// The existing provider rolling window is independent of journal pagination.
// Preserve exact account/contract identity and canonical closed round trips.
// Unmatched executions (including open entries) are separate markers, never
// joined using an inferred entry/exit pair. Never plot voided or malformed legs.
function projectLiveExecutionHistory(history,accountId,markets=[]){
 if(!validId(accountId)||history?.accountId!==accountId||history.error||!Array.isArray(history.trades))return {};
 const counts=new Map();
 for(const t of history.trades){if(t?.accountId===accountId)counts.set(t.id,(counts.get(t.id)??0)+1);}
 const legs=history.trades.filter(t=>validLeg(t,accountId)&&counts.get(t.id)===1);
 const valid=new Map(legs.map(t=>[t.id,t]));
 const grouped=(history.grouped?.positions??[]).filter(p=>p?.accountId===accountId&&Array.isArray(p.tradeIds)&&p.tradeIds.length>0&&new Set(p.tradeIds).size===p.tradeIds.length&&p.tradeIds.every(id=>valid.get(id)?.contractId===p.contractId));
 const {trades}=liveHistoryRows({trades:legs,grouped:{positions:grouped}},markets);
 const occurrences=new Map();
 for(const t of trades)for(const f of t.fills)occurrences.set(f.raw.id,(occurrences.get(f.raw.id)??0)+1);
 const complete=trades.filter(t=>Number.isFinite(t.exitTime)&&t.fills.every(f=>occurrences.get(f.raw.id)===1));
 const used=new Set(complete.flatMap(t=>t.fills.map(f=>f.raw.id)));
 const result=Object.create(null);
 for(const m of markets){
  if(typeof m.key!=='string'||typeof m.displaySymbol!=='string')continue;
  const completed=complete.filter(t=>t.marketKey===m.key).sort((a,b)=>a.exitTime-b.exitTime||String(a.id).localeCompare(String(b.id)));
  const ungrouped=legs.filter(t=>t.contractId===m.key&&!used.has(t.id)).sort((a,b)=>Date.parse(a.creationTimestamp)-Date.parse(b.creationTimestamp)||a.id-b.id).map(t=>({id:'provider-leg:'+accountId+':'+t.id,fills:[fill(t)]}));
  result[m.displaySymbol]={completed,ungrouped};
 }
 return result;
}
function liveChartExecutions(bySymbol,preferences){
 const p=normalizeExecutionHistory(preferences),result=Object.create(null);
 if(!p.enabled)return result;
 for(const [symbol,book] of Object.entries(bySymbol??{})){
  // Count settings select complete round trips; standalone verified fills
  // remain visible like an open position and never acquire connecting lines.
  result[symbol]=[...replayExecutionHistory(book.completed,null,p),...replayExecutionHistory(book.ungrouped,null,{...p,mode:'all'})];
 }
 return result;
}
module.exports={projectLiveExecutionHistory,liveChartExecutions};
