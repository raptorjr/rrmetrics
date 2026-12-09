const {normalizeExecutionHistory,replayExecutionHistory}=require('./replayExecutionHistory');
const {liveHistoryRows}=require('./liveTradeHistory');
const {replayTradingDay}=require('./replayDailyStats');
const validId=v=>Number.isSafeInteger(v)&&v>0;
const validLeg=(t,accountId)=>!!t&&validId(t.id)&&t.accountId===accountId&&typeof t.contractId==='string'&&t.voided===false&&Number.isFinite(Date.parse(t.creationTimestamp))&&Number.isFinite(t.price)&&validId(t.size)&&(t.side===0||t.side===1)&&(t.profitAndLoss===null||Number.isFinite(t.profitAndLoss));
const fill=t=>({time:Date.parse(t.creationTimestamp)/1000,price:t.price,direction:t.side===0?'long':'short',quantity:t.size,kind:t.profitAndLoss===null?'entry':'exit'});
// Merge by provider trade ID, not price or timestamp. The current provider
// window can explicitly correct or void a stored fill. Missing rows in the
// rolling window do not prove deletion. Use only canonical grouping evidence;
// competing overlapping groups degrade to independent markers.
function mergeLiveExecutionHistory(imported,recent,accountId){
 if(!validId(accountId))return null;
 const sources=[imported,recent].filter(h=>h?.accountId===accountId&&!h.error&&Array.isArray(h.trades));
 if(!sources.length)return null;
 const legs=new Map(),groups=new Map();
 const signature=t=>JSON.stringify([t.contractId,t.creationTimestamp,t.price,t.side,t.size,t.profitAndLoss,t.voided]);
 for(const h of sources){
  const counts=new Map();
  for(const t of h.trades)if(t?.accountId===accountId&&validId(t.id))counts.set(t.id,(counts.get(t.id)??0)+1);
  for(const t of h.trades){
   if(t?.accountId!==accountId||!validId(t.id))continue;
   if(counts.get(t.id)!==1){legs.delete(t.id);continue;}
   if(t.voided===true||validLeg(t,accountId))legs.set(t.id,t);else legs.delete(t.id);
  }
  const lookup=new Map(h.trades.filter(t=>t?.accountId===accountId&&counts.get(t.id)===1).map(t=>[t.id,t]));
  for(const p of h.grouped?.positions??[]){
   if(p?.accountId!==accountId||!Array.isArray(p.tradeIds)||!p.tradeIds.length||!p.tradeIds.every(id=>lookup.has(id)))continue;
   groups.set(JSON.stringify(p.tradeIds),{p,evidence:p.tradeIds.map(id=>signature(lookup.get(id)))});
  }
 }
 const positions=[...groups.values()].filter(({p,evidence})=>p.tradeIds.every((id,i)=>legs.has(id)&&signature(legs.get(id))===evidence[i])).map(({p})=>p);
 return {accountId,trades:[...legs.values()],grouped:{positions}};
}
// The merged execution evidence is independent of journal pagination.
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
function liveChartExecutions(bySymbol,preferences,scope=null,day=null){
 const p=normalizeExecutionHistory(preferences),result=Object.create(null);
 if(!p.enabled)return result;
 for(const [symbol,book] of Object.entries(bySymbol??{})){
  // Count settings select complete round trips; standalone verified fills
  // remain visible like an open position and never acquire connecting lines.
  const follows=p.mode==='all'&&['today','month','account'].includes(scope);
  const inPeriod=time=>{
   if(scope==='account')return true;
   if(!day)return false;
   const date=replayTradingDay(time);
   return !!date&&(scope==='today'?date===day:date.slice(0,7)===day.slice(0,7));
  };
  const completed=follows?book.completed.filter(t=>inPeriod(t.exitTime)):book.completed;
  const selected=replayExecutionHistory(completed,null,p);
  // A completed round trip is assigned by final exit date; keep every fill
  // even if the entry was before that date. For fixed-count modes avoid
  // dumping unrelated old unmatched fills onto the chart.
  const earliest=selected.length?Math.min(...selected[0].executions.map(e=>e.time/1000)):null;
  const ungrouped=follows?book.ungrouped.filter(t=>inPeriod(t.fills[0].time)):scope&&day?book.ungrouped.filter(t=>(earliest!==null&&t.fills[0].time>=earliest)||replayTradingDay(t.fills[0].time)===day):book.ungrouped;
  result[symbol]=[...selected,...replayExecutionHistory(ungrouped,null,{...p,mode:'all'})];
 }
 return result;
}
module.exports={projectLiveExecutionHistory,liveChartExecutions,mergeLiveExecutionHistory};
