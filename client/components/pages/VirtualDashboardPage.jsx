const React=require('react');
const {useState,useMemo}=React;
const DashboardGrid=require('../shared/DashboardGrid');
const InfoTooltip=require('../shared/InfoTooltip');
const StatCard=require('../shared/StatCard');
const {createPerformanceTiles}=require('../shared/performanceTileCatalog');
const {createAnalyticsTiles}=require('../shared/analyticsTileCatalog');
const {practicePeriodsForAccount,filterPracticePeriods,summarizePracticePeriods,compareVirtualTrades}=require('../../utils/virtualAnalytics');
const money=n=>n==null?'—':new Intl.NumberFormat(undefined,{style:'currency',currency:'USD',minimumFractionDigits:2}).format(n);
const tone=n=>n==null||n===0?'text-text-secondary':n>0?'text-positive':'text-negative';
const selectClass='min-w-0 rounded-lg bg-bg-input border border-border px-3 py-2 text-sm text-text-primary';
function Panel({title,help,children}){
 return <section className="h-full min-h-0 min-w-0 flex flex-col rounded-xl bg-bg-surface border border-border p-3">
  <div className="flex items-center gap-1.5 mb-2 shrink-0"><h3 className="text-sm font-semibold text-text-primary">{title}</h3><InfoTooltip text={help}/></div>
  <div className="min-h-0 min-w-0 flex-1 overflow-auto">{children}</div>
 </section>;
}
function VirtualCalendar({periods}){
 const [chosen,setChosen]=useState(null);
 const period=periods.find(p=>p.id===chosen)||periods.at(-1);
 const [selectedDay,setSelectedDay]=useState(null);
 const day=selectedDay?.periodId===period?.id?period?.days.find(d=>d.day===selectedDay.day):null;
 if(!period)return <p className="text-sm text-text-secondary">No virtual months in this period.</p>;
 return <div className="space-y-2">
  <select aria-label="Virtual calendar month" className={selectClass+' w-full'} value={period.id} onChange={e=>{setChosen(e.target.value);setSelectedDay(null);}}>{periods.map(p=><option value={p.id} key={p.id}>{p.label}</option>)}</select>
  <div className="grid grid-cols-7 gap-1">
   {period.days.map(d=><button type="button" key={d.day} disabled={!d.elapsed} aria-pressed={day?.day===d.day} onClick={()=>setSelectedDay({periodId:period.id,day:d.day})} title={'Day '+d.day+' · '+(!d.elapsed?'Not reached':d.realizedPnl===null?'Daily P/L unavailable':money(d.realizedPnl))} className={'min-h-[40px] min-w-0 rounded border p-1 text-left '+(day?.day===d.day?'border-accent':'border-border')+' '+(!d.elapsed?'opacity-35 bg-bg-input':d.realizedPnl>0?'bg-positive/10':d.realizedPnl<0?'bg-negative/10':'bg-bg-input')}>
    <span className="block text-[10px] text-text-secondary">{String(d.day).padStart(2,'0')}</span>
    {d.elapsed&&<span className={'block text-[10px] font-medium truncate '+tone(d.realizedPnl)}>{d.realizedPnl===null?'—':d.realizedPnl===0?'0':(d.realizedPnl>0?'+':'−')+Math.abs(d.realizedPnl).toLocaleString(undefined,{maximumFractionDigits:0})}</span>}
   </button>)}
  </div>
  {day&&<div className="rounded border border-border p-2 text-xs"><strong>Day {String(day.day).padStart(2,'0')}</strong><div className="flex flex-wrap justify-between gap-2 mt-1"><span>Realized P/L <strong className={tone(day.realizedPnl)}>{money(day.realizedPnl)}</strong></span><span>{day.closedTrades} completed trades</span></div></div>}
 </div>;
}
function Curve({values,labels}){
 if(values.length<2)return <div className="h-full flex items-center justify-center text-sm text-text-secondary">No results yet</div>;
 const w=540,h=190,pad=14,left=86,right=15,bottom=28;
 let low=values.reduce((min,v)=>Math.min(min,v),Infinity),high=values.reduce((max,v)=>Math.max(max,v),-Infinity);
 if(low===high){const padding=Math.max(1,Math.abs(low)*.01);low-=padding;high+=padding;}
 const range=high-low;
 const x=i=>left+i*(w-left-right)/(values.length-1),y=v=>pad+(high-v)*(h-pad-bottom)/range;
 return <svg viewBox={'0 0 '+w+' '+h} className="w-full h-full min-h-[130px]" role="img" aria-label="Performance in virtual sequence">
  {[0,.5,1].map(f=>{const v=low+range*f;return <g key={f}><line x1={left} x2={w-right} y1={y(v)} y2={y(v)} stroke="rgb(var(--border))"/><text x={left-6} y={y(v)+4} textAnchor="end" fontSize="10" fill="rgb(var(--text-secondary))">{money(v)}</text></g>;})}
  <polyline fill="none" stroke="rgb(var(--accent))" strokeWidth="2" points={values.map((v,i)=>x(i)+','+y(v)).join(' ')}/>
  {[...new Set(Array.from({length:Math.min(5,values.length)},(_,i)=>Math.round(i*(values.length-1)/Math.max(1,Math.min(5,values.length)-1))))].map(i=><g key={i}><circle cx={x(i)} cy={y(values[i])} r="3" fill="rgb(var(--accent))"><title>{labels[i]}: {money(values[i])}</title></circle><text x={x(i)} y={h-7} textAnchor={i===0?'start':i===values.length-1?'end':'middle'} fontSize="10" fill="rgb(var(--text-secondary))">{labels[i]}</text></g>)}
 </svg>;
}
function MonthResults({periods}){
 const groups=[...new Set(periods.map(p=>p.year))];
 return <div className="space-y-3">
  {groups.map(year=>{const months=periods.filter(p=>p.year===year),total=summarizePracticePeriods(months);return <div key={year}>
   <div className="flex items-center justify-between gap-2 text-xs mb-1"><strong>Year {year}</strong><strong className={tone(total.realizedPnl)}>{money(total.realizedPnl)}</strong></div>
   <div className="overflow-x-auto"><table className="w-full text-xs text-left whitespace-nowrap"><thead className="text-text-secondary"><tr><th className="py-1 pr-2">Month</th><th className="py-1 pr-2 text-right">Realized P/L</th><th className="py-1 pr-2 text-right">Balance</th><th className="py-1 text-right">Trades</th></tr></thead><tbody>
    {months.map(p=><tr key={p.id} className="border-t border-border"><td className="py-1.5 pr-2">{p.month}{p.status!=='completed'&&<span className="ml-1 text-text-secondary">({p.progress}%)</span>}</td><td className={'py-1.5 pr-2 text-right '+tone(p.realizedPnl)}>{money(p.realizedPnl)}</td><td className="py-1.5 pr-2 text-right">{money(p.balance)}</td><td className="py-1.5 text-right">{p.trades.length}</td></tr>)}
   </tbody></table></div>
  </div>;})}
 </div>;
}
const safeIds=new Set(['totalPL','winRate','totalTrades','avgDuration','avgWinLoss','bestTrade','worstTrade','breakevenRate','profitFactor','expectancy','maxDrawdown']);
function VirtualDashboardPage({accounts,rawPeriods,onOpen,analytics=false,mixed=false}){
 const [accountChoice,setAccountChoice]=useState(null),[filterChoice,setFilterChoice]=useState({accountId:null,value:'all'});
 const account=accounts.find(a=>a.id===accountChoice)||accounts[0];
 const periods=useMemo(()=>practicePeriodsForAccount(rawPeriods,account?.id),[rawPeriods,account?.id]);
 const years=[...new Set(periods.map(p=>p.year))];
 const filters=['all',...years.map(y=>'year:'+y),...periods.map(p=>'month:'+p.sequence)];
 const filter=filterChoice.accountId===account?.id&&filters.includes(filterChoice.value)?filterChoice.value:'all';
 const selected=useMemo(()=>filterPracticePeriods(periods,filter),[periods,filter]);
 const model=useMemo(()=>summarizePracticePeriods(selected),[selected]);
 const statTile=(id,label,value,tooltip,color)=>({id,label,category:'Virtual Account',minColumns:1,minRows:1,defaultColumns:2,defaultRows:1,render:()=> <StatCard label={label} value={value} tooltip={tooltip} color={color}/>});
 const panelTile=(id,label,help,render,cols=4,rows=3)=>({id,label,category:'Virtual Account',minColumns:2,minRows:2,defaultColumns:cols,defaultRows:rows,description:help,preview:<div className="rounded border border-border bg-bg-input p-3 text-xs text-text-secondary">{label}</div>,render:()=> <Panel title={label} help={help}>{render()}</Panel>});
 const items=[
  statTile('practiceBalance','Saved balance',money(model.balance),'Realized account balance at the end of the selected period, including partial exits; excludes unrealized P/L.'),
  statTile('practiceRealized','Realized P/L',money(model.realizedPnl),'Change in saved cash balance over the selected virtual months, including realized partial exits.',tone(model.realizedPnl)),
  statTile('practiceStart','Starting balance',money(model.startingBalance),'Balance at the beginning of the selected virtual period.'),
  ...createPerformanceTiles({...model,sharpeRatio:0,sortinoRatio:0,kelly:{kellyPct:0,optimalRisk:0},kellyDrawdown:0}).filter(t=>safeIds.has(t.id)).map(t=>t.id==='totalPL'?{...t,label:'Closed-trade P/L',description:'P/L of completed trades; excludes realized partial exits on open positions.',render:()=> <StatCard label="Closed-trade P/L" value={money(model.stats.totalPL)} color={tone(model.stats.totalPL)} tooltip="Recorded P/L of completed trades, before unmodeled fees and slippage. Open partial exits are excluded."/>}:t.id==='maxDrawdown'?{...t,label:'Closed-trade drawdown',description:'Largest peak-to-trough decline in closed-trade P/L in virtual sequence.',render:()=> <StatCard label="Closed-trade drawdown" value={money(model.maxDrawdown)} color="text-negative" tooltip="Largest peak-to-trough decline in completed-trade P/L, not mark-to-market equity."/>}:t),
  ...createAnalyticsTiles(model.trades,compareVirtualTrades),
  panelTile('virtualCalendar','Virtual calendar','Day numbers are relative to each historical month using the futures trading day (18:00 New York). Days are shown in sequence, not aligned to fictional weekdays. Realized P/L uses exit fills; an unreconciled daily split is shown as unavailable. Future days are dimmed.',()=> <VirtualCalendar periods={selected}/>,4,4),
  panelTile('virtualMonthly','Monthly results','Saved realized P/L and ending balance for each virtual month, including an unfinished month at its saved checkpoint.',()=> <MonthResults periods={selected}/>,4,3),
  panelTile('virtualBalanceCurve','Monthly balance','Saved balances at each virtual month boundary and the latest checkpoint. Not mark-to-market equity.',()=> <Curve values={selected.length?[selected[0].startingBalance,...selected.map(p=>p.balance)]:[]} labels={['Start',...selected.map(p=>'Y'+p.year+' '+p.month.slice(0,3))]}/>,4,2),
  panelTile('virtualTradeCurve','Closed-trade P/L curve','Cumulative completed-trade P/L ordered by virtual month, then actual exit time within that month. Open partial exits are not included.',()=> <Curve values={model.curve} labels={model.curve.map((_,i)=>i===0?'Start':'Trade '+i)}/>,4,2)
 ];
 if(!account)return null;
 const defaults=analytics?['totalPL','winRate','totalTrades','profitFactor','expectancy','maxDrawdown','longShortBreakdown','detailedStatistics','tickerPerformance','virtualTradeCurve']:['practiceBalance','practiceRealized','totalTrades','winRate','avgWinLoss','profitFactor','virtualCalendar','virtualMonthly','virtualBalanceCurve','virtualTradeCurve'];
 return <div className="space-y-4">
  <div className="flex flex-wrap justify-between items-center gap-2">
   <div className="flex items-center gap-2"><h1 className="text-2xl font-bold text-text-primary">{analytics?'Virtual Analytics':'Virtual Dashboard'}</h1><InfoTooltip text="These results follow the order you traded virtual months, never their original historical dates. Account balances are not pooled. Completed-trade statistics exclude open positions and unmodeled fees/slippage. Win rate excludes exact breakeven trades; max drawdown is based on closed-trade P/L, not equity. Average trades/day uses entry days with completed trades."/></div>
   <button type="button" onClick={onOpen} className="rounded-lg border border-border bg-bg-input px-3 py-2 text-sm hover:border-accent">Open Virtual Trading</button>
  </div>
  <div className="flex flex-wrap items-center gap-2">
   {accounts.length>1?<select aria-label="Practice account" className={selectClass} value={account.id} onChange={e=>{setAccountChoice(e.target.value);setFilterChoice({accountId:e.target.value,value:'all'});}}>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>:<strong className="text-sm">{account.name}</strong>}
   <select aria-label="Virtual period" className={selectClass} value={filter} onChange={e=>setFilterChoice({accountId:account.id,value:e.target.value})}><option value="all">All virtual months</option>{years.map(year=><optgroup key={year} label={'Year '+year}><option value={'year:'+year}>{'Year '+year+' · All months'}</option>{periods.filter(p=>p.year===year).map(p=><option key={p.id} value={'month:'+p.sequence}>{p.label}</option>)}</optgroup>)}</select>
   <span className="text-xs text-text-secondary">{account.periodName} · {account.accountStatus==='depleted'?'Capital exhausted':account.canContinue?'Ready for next month':account.progress+'% complete'}</span>
  </div>
  {account.developmentTest&&<p className="text-xs text-warning">Development account: historical source months are reused after three months.</p>}
  {mixed&&<p className="text-xs text-text-secondary">Traditional backtest results are shown separately below.</p>}
  {!periods.length?<p role="status" className="text-sm text-text-secondary">No saved virtual periods available.</p>:<DashboardGrid storageKey={analytics?'rrmetrics_virtual_analytics_tiles':'rrmetrics_virtual_dashboard_tiles'} items={items} defaultOrder={items.map(t=>t.id)} defaultVisible={defaults}/>}
 </div>;
}
module.exports=VirtualDashboardPage;
