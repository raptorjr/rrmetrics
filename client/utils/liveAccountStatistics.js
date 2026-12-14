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
// Display only. Never use a historical candle, another delivery or a stale
// stream to value an open position. Match the market relay's 15s freshness.
function livePositionPnl(account,p,series,now){
 if(!account||p?.account?.id!==account.id||(p.accountId!=null&&p.accountId!==account.id)||
    (account.currencyCode??'USD')!=='USD'||!p.contractId||!['Long','Short'].includes(p.side)||
    !Number.isSafeInteger(p.size)||p.size<=0||!Number.isFinite(p.averagePrice))return null;
 const item=Object.values(series??{}).find(s=>s?.contract?.id===p.contractId);
 const mark=item?.livePriceObservation;
 if(!mark||mark.contractId!==p.contractId||!Number.isFinite(mark.price)||mark.price<=0)return null;
 const fresh=t=>Number.isFinite(t)&&now-t>=-2000&&now-t<15000;
 if(!fresh(mark.observedAt)||!fresh(mark.receivedAt))return null;
 const {tickSize,tickValue}=item.contract;
 if(!Number.isFinite(tickSize)||tickSize<=0||!Number.isFinite(tickValue)||tickValue<=0)return null;
 // A weighted entry can be between ticks. Round only the dollar result.
 const value=(mark.price-p.averagePrice)*(p.side==='Long'?1:-1)*p.size*tickValue/tickSize;
 return Number.isFinite(value)?Math.round(value*100)/100:null;
}
function liveAccountSummary(account,view,ready,risk,series,now=Date.now()){
 const values=ready&&view?.complete===true&&Array.isArray(view.positions)
  ?view.positions.map(p=>livePositionPnl(account,p,series,now)):null;
 const unrealized=values?.every(Number.isFinite)?Math.round(values.reduce((sum,n)=>sum+n,0)*100)/100:null;
 const equity=unrealized!==null&&Number.isFinite(account?.balance)?Math.round((account.balance+unrealized)*100)/100:null;
 return {balance:account?.balance,realized:Number.isFinite(risk?.net)?risk.net:null,equity,unrealized};
}
// Prefer a verified live-day view. Older scopes are imported snapshots
// until the canonical importer receives new legs; never add the two totals.
function liveStatisticsViews(day,liveToday,liveRealized,journal){
 const stored=journal?.scopes??null;
 const importedToday=journal?.day===day?stored?.today:null;
 const current=Number.isFinite(liveRealized);
 const today=liveToday?{...liveToday,realizedPnl:current?liveRealized:liveToday.realizedPnl}:importedToday?{...importedToday,realizedPnl:current?liveRealized:importedToday.realizedPnl}:current?{realizedPnl:liveRealized}:null;
 return {today,month:journal?.day?.slice(0,7)===day?.slice(0,7)?stored?.month??null:null,account:stored?.account??null,
  todaySource:liveToday?'live':importedToday?(current?'mixed':'imported'):current?'realized-only':null};
}
module.exports={liveTodayStatistics,liveAccountSummary,livePositionPnl,liveStatisticsViews};
