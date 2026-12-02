const React=require('react');
const {useState,useMemo}=React;
const DashboardPage=require('./DashboardPage');
const AnalyticsPage=require('./AnalyticsPage');
const InfoTooltip=require('../shared/InfoTooltip');
const {practicePeriodsForAccount,summarizePracticePeriods}=require('../../utils/virtualAnalytics');

// Domain selection only: all dashboard, chart and calendar rendering belongs
// to the same pages and tile catalogues as imported accounts.
function VirtualDashboardPage({accounts,rawPeriods,classic,analytics=false,mixed=false,sidebarCollapsed,instrumentSelection=null,onInstrumentChange,practicePeriodProps}){
 const [chosen,setChosen]=useState(null);
 const classicSelected=mixed&&chosen==='classic';
 const account=accounts.find(a=>a.id===chosen)||accounts[0];
 const periods=useMemo(()=>practicePeriodsForAccount(rawPeriods,account?.id),[rawPeriods,account?.id]);
 const model=useMemo(()=>summarizePracticePeriods(periods),[periods]);
 if(!account)return classic||null;
 const Page=analytics?AnalyticsPage:DashboardPage;
 const format=value=>value==null?'—':new Intl.NumberFormat(undefined,{style:'currency',currency:'USD'}).format(value);
 return <div className="space-y-4">
  <div className="flex flex-wrap items-center gap-2 text-sm text-text-secondary">
   {accounts.length>1||mixed?<select aria-label="Replay analytics account" className="min-w-0 rounded-lg bg-bg-input border border-border px-3 py-2 text-sm text-text-primary" value={classicSelected?'classic':account.id} onChange={e=>setChosen(e.target.value)}>
    {accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
    {mixed&&<option value="classic">Traditional backtests</option>}
   </select>:<strong className="text-text-primary">{account.name}</strong>}
   {!classicSelected&&<>
    <span>{account.periodName}</span>
    <span className="flex items-center gap-1">{instrumentSelection!==null?'Account balance':'Balance'} {format(model.balance)} <InfoTooltip text={'Saved cash balance includes realized partial exits. Dashboard and Analytics tiles report completed trades, before unmodeled fees and slippage. Realized account P/L: '+format(model.realizedPnl)+'.'}/></span>
   </>}
  </div>
  {classicSelected?classic:<>
   {account.developmentTest&&<p className="text-xs text-warning">Development account: historical source months are reused after three months.</p>}
   <Page {...practicePeriodProps} instrumentSelection={instrumentSelection} onInstrumentChange={onInstrumentChange} key={account.id} trades={model.trades} virtualPeriods={periods} backtesting evalFilter="all" sidebarCollapsed={sidebarCollapsed}/>
  </>}
 </div>;
}
module.exports=VirtualDashboardPage;
