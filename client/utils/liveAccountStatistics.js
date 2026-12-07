const {calculateTradeStats}=require('./backtestingReplay');
const {replayTradingDay}=require('./replayDailyStats');
// Only calculate round-trip statistics when every realized execution for
// the trading day is accounted for by the provider reconstruction.
function liveTodayStatistics(risk,history,rows){
 if(!Number.isFinite(risk?.net)||!risk.day||!history?.grouped||history.grouped.incomplete!==false||!Array.isArray(history.trades)||!Array.isArray(rows))return null;
 const used=new Set(rows.flatMap(t=>(t.fills??[]).map(f=>f.raw?.id)));
 if(history.trades.some(t=>replayTradingDay(Date.parse(t.creationTimestamp)/1000)===risk.day&&t.profitAndLoss!==null&&!used.has(t.id)))return null;
 const today=rows.filter(t=>replayTradingDay(t.exitTime)===risk.day);
 if(today.some(t=>!Number.isFinite(t.pnl)))return null;
 return {...calculateTradeStats(today),realizedPnl:risk.net};
}
function liveAccountSummary(account,view,ready,risk){
 const flat=ready&&view?.complete===true&&Array.isArray(view.positions)&&view.positions.length===0;
 return {balance:account?.balance,realized:Number.isFinite(risk?.net)?risk.net:null,equity:flat&&Number.isFinite(account?.balance)?account.balance:null,unrealized:flat?0:null};
}
module.exports={liveTodayStatistics,liveAccountSummary};
