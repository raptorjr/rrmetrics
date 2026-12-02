const React=require('react');
const {useMemo,useState}=React;
const {buildMarketReplayStatistics,replayTradingDay,replayStatisticsDayLabel}=require('../../utils/replayDailyStats');
const formatMoney=value=>(value<0?'-$':'$')+Math.abs(value).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
// One presentation and metric definition for both replay execution versions.
// Backtests intentionally show Today only; practice retains Month and Account.
function ReplayStatisticsPanel({session,closedTrades,openBooks,replayTime,unrealizedPnl,legacyInstrument=null}){
 const practice=session.mode==='practice';
 const [chosenScope,setStatsScope]=useState('today');
 const statsScope=practice?chosenScope:'today';
 const scopedStats=useMemo(()=>buildMarketReplayStatistics(practice?session.priorSessions||[]:[],closedTrades,openBooks,false,legacyInstrument),[practice,session.priorSessions,closedTrades,openBooks,legacyInstrument]);
 const tradingDay=replayTradingDay(replayTime);
 const statisticsViews={today:scopedStats.day(tradingDay),session:scopedStats.session,account:scopedStats.account};
 const displayStats=statisticsViews[statsScope];
 const views=practice?Object.values(statisticsViews):[displayStats];
 const needsClosedPnl=view=>view.realizedPnl==null||Math.abs(view.realizedPnl-view.netPnl)>=.005;
 const reserveClosedPnl=views.some(needsClosedPnl),reserveWarning=views.some(view=>view.realizedPnl==null),reserveEmpty=views.some(view=>!view.total);
 const dayLabel=replayStatisticsDayLabel(tradingDay,session);
 const hasPosition=openBooks.some(b=>b.position);
 const statsProfitFactor=displayStats.profitFactor==null?(displayStats.grossProfit>0?'∞':'—'):displayStats.profitFactor.toFixed(2);
 return (<div className="mt-auto shrink-0 bg-bg-surface border border-border rounded-lg p-3 space-y-2">
            <h3 className="text-sm font-semibold">{practice?'Practice statistics':'Backtest statistics · Today'}</h3>
            {practice&&<div className="flex rounded-lg bg-bg-input p-0.5 gap-0.5" role="group" aria-label="Statistics period">
              {['today','session','account'].map(scope=><button key={scope} type="button" aria-pressed={statsScope===scope} onClick={()=>setStatsScope(scope)} className={'flex-1 rounded-md px-2 py-1.5 text-xs font-medium '+(statsScope===scope?'bg-accent text-accent-text':'text-text-secondary hover:text-text-primary')}>{scope==='session'&&practice?'Month':scope[0].toUpperCase()+scope.slice(1)}</button>)}
            </div>}
            <p className="text-[10px] text-text-secondary" title={statsScope==='today'?'Trading day within this replay period; day rolls at 18:00 New York time.':undefined}>{statsScope==='today'?dayLabel+' · 18:00 ET rollover':statsScope==='session'?'Current virtual month':'All sessions through current replay'}</p>
            <div className="grid grid-cols-2 gap-2">
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Closed trades</div><div className="text-xl font-semibold text-text-primary">{displayStats.total}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Win rate</div><div className="text-xl font-semibold text-text-primary">{displayStats.winRate.toFixed(1)}%</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary" title="Includes realized partial exits, excludes unrealized P/L and unmodeled costs">Realized P/L</div><div className={'text-lg font-semibold '+(displayStats.realizedPnl==null?'text-text-secondary':displayStats.realizedPnl<0?'text-negative':'text-positive')}>{displayStats.realizedPnl==null?'—':formatMoney(displayStats.realizedPnl)}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Profit factor</div><div className="text-lg font-semibold text-text-primary">{statsProfitFactor}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Average win</div><div className="text-sm font-semibold text-positive">{displayStats.wins?formatMoney(displayStats.grossProfit/displayStats.wins):'—'}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Average loss</div><div className="text-sm font-semibold text-negative">{displayStats.losses?formatMoney(-displayStats.grossLoss/displayStats.losses):'—'}</div></div>
            </div>
            <div className="border-t border-border pt-2 flex justify-between text-xs"><span className="text-text-secondary">Wins / losses / BE</span><span className="text-text-primary">{displayStats.wins} / {displayStats.losses} / {displayStats.breakeven}</span></div>
            {reserveClosedPnl&&<div aria-hidden={!needsClosedPnl(displayStats)} className={'flex justify-between text-xs gap-2 '+(needsClosedPnl(displayStats)?'':'invisible')}><span className="text-text-secondary" title="Entire P/L of trades completed in this period; realized exits may have occurred on other days.">Closed trade P/L</span><strong className={displayStats.netPnl>=0?'text-positive':'text-negative'}>{formatMoney(displayStats.netPnl)}</strong></div>}
            {reserveWarning&&<p aria-hidden={displayStats.realizedPnl!=null} className={'text-xs text-text-secondary '+(displayStats.realizedPnl==null?'':'invisible')}>Daily realized P/L unavailable: saved fills could not be reconciled across trading days.</p>}
            {hasPosition&&<div className="flex justify-between text-xs gap-2"><span className="text-text-secondary">Unrealized P/L (open positions)</span><strong className={unrealizedPnl>=0?'text-positive':'text-negative'}>{formatMoney(unrealizedPnl)}</strong></div>}
            {reserveEmpty&&<p aria-hidden={!!displayStats.total} className={'text-xs text-text-secondary '+(displayStats.total?'invisible':'')}>No completed trades in this period.</p>}
          </div>);
}
module.exports=ReplayStatisticsPanel;
