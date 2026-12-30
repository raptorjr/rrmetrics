const React=require('react');
const InfoTooltip=require('./InfoTooltip');
const {combineStatus,propRulesStatus}=require('../../utils/propCombineRules');
const money=n=>(n<0?'-$':'$')+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:0,maximumFractionDigits:2});

// Firm rules status for a simulated Combine. Status, not warnings: it is
// always shown for a prop account and says only what the rules say now.
function propCombineHeadline(prop,status,failed){
 if(failed)return {text:'Failed · Maximum Loss Limit',tone:'text-negative'};
 if(status.passed)return {text:'Passed',tone:'text-positive'};
 if(status.dailyLossReached)return {text:'Daily Loss Limit reached · paused until next day',tone:'text-negative'};
 if(!status.entriesAllowed)return {text:'No new positions until 17:00 Central',tone:'text-warning'};
 return {text:'Active',tone:'text-text-secondary'};
}
function Row({label,value,tone='text-text-primary',hint}){
 return <div className="flex items-center justify-between gap-2 text-xs"><span className="text-text-secondary">{label}{hint?<span className="text-text-muted"> · {hint}</span>:null}</span><span className={'tabular-nums '+tone}>{value}</span></div>;
}
function XfaCard({prop,state,failed,onRequestPayout}){
 const status=propRulesStatus(prop,prop.history??[],state.trades,state.books,state.clock),p=status.payout;
 const headline=failed?{text:'Closed · Maximum Loss Limit',tone:'text-negative'}:status.closed?{text:status.closedForInactivity?'Closed · no trades for '+status.inactivityLimit+' days':'Closed',tone:'text-text-muted'}:status.dailyLossReached?{text:'Daily Loss Limit reached · paused until next day',tone:'text-negative'}:!status.entriesAllowed?{text:'No new positions until 17:00 Central',tone:'text-warning'}:{text:'Active',tone:'text-text-secondary'};
 const x=prop.rules.xfa,standard=p.path==='standard';
 return <section className="shrink-0 rounded-lg border border-border bg-bg-surface p-3 space-y-1.5" aria-label="XFA rules">
  <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-1"><h3 className="text-sm font-semibold">{prop.label??'XFA '+prop.attempt}</h3><InfoTooltip text={'Express Funded Account of '+prop.rules.firm+' '+prop.size.label+'. The balance starts at $0. The Maximum Loss Limit trails your end-of-day balance up to $0 and moves to $0 for good after a payout. The Scaling Plan sets today\'s contract limit from yesterday\'s closing balance. '+(standard?'Standard payouts: '+x.standard.winningDays+' winning days of $'+x.standard.minDayProfit+' or more since the last payout.':'Consistency payouts: '+x.consistency.tradingDays+' trading days since the last payout, best day at most '+x.consistency.bestDayPercent+'% of the profit.')+' Up to '+x.payoutPercent+'% of the balance per payout, at least $'+x.payoutMinimum+'; you keep '+x.profitSplit+'%.'}/></div><span className={'text-xs font-medium '+headline.tone}>{headline.text}</span></div>
  <Row label="Balance" value={money(status.equity)} hint={status.equity!==status.balance?'closed '+money(status.balance):null}/>
  <Row label="Maximum Loss Limit" value={money(status.mllLevel)} hint={failed?null:money(Math.max(0,status.mllDistance))+' away'} tone={failed?'text-negative':'text-text-primary'}/>
  <Row label="Contracts today" value={status.contractsUsed+' of '+status.maxContracts} hint="Scaling Plan"/>
  {status.dailyLossLimit!=null&&<Row label="Today" value={money(status.todayPnl)} hint={'limit -'+money(status.dailyLossLimit)} tone={status.dailyLossReached?'text-negative':'text-text-primary'}/>}
  <Row label={standard?'Winning days':'Trading days'} value={(standard?p.progress.winningDays:p.progress.tradingDays)+' of '+p.progress.needed} hint={standard?'$'+p.progress.minDayProfit+'+':p.progress.bestDayPercent==null?null:'best day '+p.progress.bestDayPercent+'% (max '+p.progress.maxPercent+'%)'}/>
  {status.inactivityLimit!=null&&!status.closed&&status.inactiveDays>=Math.ceil(status.inactivityLimit/2)&&<Row label="Days without a trade" value={status.inactiveDays+' of '+status.inactivityLimit} hint="then the XFA closes" tone={status.inactiveDays>=status.inactivityLimit-5?'text-warning':'text-text-primary'}/>}
  {p.count>0&&<Row label="Paid out" value={money(p.paid)} hint={p.count+(p.count===1?' payout':' payouts')}/>}
  {!failed&&!status.closed&&p.ready&&<div className="pt-1 flex items-center justify-between gap-2"><span className="text-xs text-text-secondary">{p.reason??'Up to '+money(p.max)+' available'}</span><button type="button" className="rounded-lg bg-accent text-accent-text px-3 py-1.5 text-xs font-semibold disabled:opacity-40" disabled={!p.eligible||!onRequestPayout} onClick={()=>onRequestPayout(status)}>Request payout</button></div>}
 </section>;
}
function PropRulesCard({prop,state,failed=false,onRequestPayout}){
 if(!prop||!state)return null;
 if(prop.stage==='xfa')return <XfaCard prop={prop} state={state} failed={failed} onRequestPayout={onRequestPayout}/>;
 if(prop.stage!=='combine')return null;
 const status=combineStatus(prop,prop.history??[],state.trades,state.books,state.clock);
 const headline=propCombineHeadline(prop,status,failed);
 const raised=status.effectiveTarget>status.profitTarget;
 return <section className="shrink-0 rounded-lg border border-border bg-bg-surface p-3 space-y-1.5" aria-label="Combine rules">
  <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-1"><h3 className="text-sm font-semibold">Combine {prop.attempt}</h3><InfoTooltip text={'Rules of '+prop.rules.firm+' '+prop.rules.product+', '+prop.size.label+(prop.rules.checkedOn?' (as checked '+prop.rules.checkedOn+')':'')+'. The Maximum Loss Limit is checked at each candle\'s worst price for open positions'+(prop.rules.mllType==='trailing_eod'?'; it trails your end-of-day balance and locks at the starting balance':'')+'. Positions close at '+prop.rules.closeTime+' Central; no new positions from '+prop.rules.lastEntryTime+' until 17:00.'+(prop.rules.consistencyPercent?' Consistency: a best day above '+prop.rules.consistencyPercent+'% of the Profit Target raises the target.':'')}/></div><span className={'text-xs font-medium '+headline.tone}>{headline.text}</span></div>
  <Row label="Balance" value={money(status.equity)} hint={status.equity!==status.balance?'closed '+money(status.balance):null}/>
  <Row label="Maximum Loss Limit" value={money(status.mllLevel)} hint={failed?null:money(Math.max(0,status.mllDistance))+' away'} tone={failed?'text-negative':'text-text-primary'}/>
  <Row label="Profit Target" value={status.passed?'Reached':money(status.targetLeft)+' left'} hint={raised?'raised to '+money(status.effectiveTarget):null} tone={status.passed?'text-positive':'text-text-primary'}/>
  {prop.rules.consistencyPercent!=null&&<Row label="Best day" value={money(status.bestDay)} hint={'max '+money(prop.size.profitTarget*prop.rules.consistencyPercent/100)}/>}
  <Row label="Trading days" value={status.tradingDays+(status.minTradingDays?' of '+status.minTradingDays+' min':'')}/>
  <Row label="Contracts" value={status.contractsUsed+' of '+status.maxContracts} hint={'micros '+status.microsPerMini+':1'}/>
  {status.dailyLossLimit!=null&&<Row label="Today" value={money(status.todayPnl)} hint={'limit -'+money(status.dailyLossLimit)} tone={status.dailyLossReached?'text-negative':'text-text-primary'}/>}
 </section>;
}
module.exports={PropRulesCard,propCombineHeadline};
