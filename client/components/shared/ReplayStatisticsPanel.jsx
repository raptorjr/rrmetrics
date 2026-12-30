const React=require('react');
const {useMemo,useState}=React;
const {buildMarketReplayStatistics,replayTradingDay,replayStatisticsDayLabel}=require('../../utils/replayDailyStats');
const {liveStatisticsViews}=require('../../utils/liveAccountStatistics');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const formatMoney=value=>(value<0?'-$':'$')+Math.abs(value).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
// One presentation and metric definition for both replay execution versions.
// Identical Today, Month and Account controls for both account modes.
const EMPTY=[];
const UNKNOWN={total:null,winRate:null,realizedPnl:null,profitFactor:null,grossProfit:null,grossLoss:null,wins:null,losses:null,breakeven:null,netPnl:null};
function ReplayStatisticsPanel({session={},closedTrades=EMPTY,openBooks=EMPTY,replayTime,unrealizedPnl,legacyInstrument=null,monitorOnly=false,liveRealized=null,liveTodayStats=null,liveJournalStats=null,liveJournalStatus='loading',period,onPeriodChange,phone=false}){
 const practice=session.mode==='practice';
 const [localScope,setLocalScope]=useState('today');
 const statsScope=period??localScope;
 const setStatsScope=onPeriodChange??setLocalScope;
 const scopedStats=useMemo(()=>monitorOnly?null:buildMarketReplayStatistics(session.priorSessions||[],closedTrades,openBooks,false,legacyInstrument),[session.priorSessions,closedTrades,openBooks,legacyInstrument,monitorOnly]);
 const tradingDay=replayTradingDay(replayTime);
 const liveViews=monitorOnly?liveStatisticsViews(tradingDay,liveTodayStats,liveRealized,liveJournalStats):null;
 const statisticsViews=monitorOnly?{today:{...UNKNOWN,...liveViews.today},month:{...UNKNOWN,...liveViews.month},account:{...UNKNOWN,...liveViews.account}}:{today:scopedStats.day(tradingDay),month:practice?scopedStats.session:scopedStats.month(tradingDay),account:scopedStats.account};
 const displayStats=statisticsViews[statsScope];
 const views=Object.values(statisticsViews);
 const needsClosedPnl=view=>view.realizedPnl==null||Math.abs(view.realizedPnl-view.netPnl)>=.005;
 const reserveClosedPnl=!monitorOnly&&views.some(needsClosedPnl),reserveWarning=!monitorOnly&&views.some(view=>view.realizedPnl==null),reserveEmpty=!monitorOnly&&views.some(view=>!view.total);
 const liveNeedsClosedPnl=view=>Number.isFinite(view.netPnl)&&needsClosedPnl(view);
 const reserveLiveClosedPnl=monitorOnly&&views.some(liveNeedsClosedPnl);
 const showClosedPnl=monitorOnly?liveNeedsClosedPnl(displayStats):needsClosedPnl(displayStats);
 const imported=monitorOnly&&(statsScope!=='today'||['mixed','imported'].includes(liveViews.todaySource));
 const journalLabel=liveJournalStatus==='error'?'Imported history unavailable':liveJournalStats?.status==='unimported'?'No imported history yet':liveJournalStats?.status==='incomplete'?'Partial imported history':liveJournalStats?.scopes?'Imported history':'Loading imported history…';
 const liveLabel=statsScope==='today'?(liveViews?.todaySource==='live'?'Live trading day · 18:00 ET rollover':liveViews?.todaySource==='mixed'?journalLabel+' · live realized P/L':liveViews?.todaySource==='realized-only'?'Live realized P/L · closed trades unavailable':journalLabel+' · trading day'):journalLabel+(statsScope==='month'?' · current month':' · account');
 const liveSourceTooltip=[liveLabel,
  statsScope==='today'?'Trading day rolls at 18:00 New York time.':null,
  imported?(liveJournalStats?.scopes?'Stored executions only; new trades appear after import.':liveJournalStats?.status==='unimported'?'History must be imported before totals are known.':liveJournalStatus==='error'?'Could not read journal statistics.':null):null,
  imported&&liveJournalStats?.lastImportedAt?'Last imported execution update: '+formatDateTimeEST(liveJournalStats.lastImportedAt):null,
  imported&&liveJournalStats?.status==='incomplete'?'Some history could not be reconciled.':null,
  imported&&liveJournalStats?.missingCosts?'Missing reported costs treated as zero by the importer.':null
 ].filter(Boolean).join('\n');
 // The phone shows the source only when the figures may be missing or partial.
 const sourceProblem=imported&&(liveJournalStatus==='error'||['unimported','incomplete'].includes(liveJournalStats?.status)||!!liveJournalStats?.missingCosts);
 const dayLabel=replayStatisticsDayLabel(tradingDay,session);
 const hasPosition=openBooks.some(b=>b.position);
 const statsProfitFactor=displayStats.profitFactor==null?(displayStats.grossProfit>0?'∞':'—'):displayStats.profitFactor.toFixed(2);
 return (<div className="mt-auto shrink-0 bg-bg-surface border border-border rounded-lg p-3 space-y-2">
            <h3 className="text-sm font-semibold">{monitorOnly?'Live statistics':practice?'Practice statistics':'Backtest statistics'}</h3>
            <div className="flex rounded-lg bg-bg-input p-0.5 gap-0.5" role="group" aria-label="Statistics period">
              {['today','month','account'].map(scope=><button key={scope} type="button" aria-pressed={statsScope===scope} onClick={()=>setStatsScope(scope)} className={'flex-1 rounded-md px-2 py-1.5 text-xs font-medium '+(statsScope===scope?'bg-accent text-accent-text':'text-text-secondary hover:text-text-primary')}>{scope[0].toUpperCase()+scope.slice(1)}</button>)}
            </div>
            {(!phone||sourceProblem)&&<p className={'text-[10px] text-text-secondary'+(monitorOnly?' truncate':'')} title={monitorOnly?liveSourceTooltip:statsScope==='today'?'Trading day within this replay period; day rolls at 18:00 New York time.':undefined}>{monitorOnly?liveLabel+(imported&&liveJournalStats?.missingCosts?' · costs incomplete':''):statsScope==='today'?dayLabel+' · 18:00 ET rollover':statsScope==='month'?'Current month':'All sessions through current replay'}</p>}
            <div className="grid grid-cols-2 gap-2">
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Closed trades</div><div className="text-xl font-semibold text-text-primary">{displayStats.total??'—'}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Win rate</div><div className="text-xl font-semibold text-text-primary">{displayStats.winRate==null?'—':displayStats.winRate.toFixed(1)+'%'}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary" title="Includes realized partial exits, excludes unrealized P/L and unmodeled costs">Realized P/L</div><div className={'text-lg font-semibold '+(displayStats.realizedPnl==null?'text-text-secondary':displayStats.realizedPnl<0?'text-negative':'text-positive')}>{displayStats.realizedPnl==null?'—':formatMoney(displayStats.realizedPnl)}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Profit factor</div><div className="text-lg font-semibold text-text-primary">{statsProfitFactor}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Average win</div><div className="text-sm font-semibold text-positive">{displayStats.wins?formatMoney(displayStats.grossProfit/displayStats.wins):'—'}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Average loss</div><div className="text-sm font-semibold text-negative">{displayStats.losses?formatMoney(-displayStats.grossLoss/displayStats.losses):'—'}</div></div>
            </div>
            <div className="border-t border-border pt-2 flex justify-between text-xs"><span className="text-text-secondary">Wins / losses / BE</span><span className="text-text-primary">{displayStats.wins??'—'} / {displayStats.losses??'—'} / {displayStats.breakeven??'—'}</span></div>
            {(reserveClosedPnl||reserveLiveClosedPnl)&&<div aria-hidden={!showClosedPnl} className={'flex justify-between text-xs gap-2 '+(showClosedPnl?'':'invisible')}><span className="text-text-secondary" title="Entire P/L of trades completed in this period; realized exits may have occurred on other days.">Closed trade P/L</span><strong className={displayStats.netPnl>=0?'text-positive':'text-negative'}>{formatMoney(displayStats.netPnl)}</strong></div>}
            {reserveWarning&&<p aria-hidden={displayStats.realizedPnl!=null} className={'text-xs text-text-secondary '+(displayStats.realizedPnl==null?'':'invisible')}>Daily realized P/L unavailable: saved fills could not be reconciled across trading days.</p>}
            {hasPosition&&<div className="flex justify-between text-xs gap-2"><span className="text-text-secondary">Unrealized P/L (open positions)</span><strong className={unrealizedPnl>=0?'text-positive':'text-negative'}>{formatMoney(unrealizedPnl)}</strong></div>}
            {reserveEmpty&&<p aria-hidden={!!displayStats.total} className={'text-xs text-text-secondary '+(displayStats.total?'invisible':'')}>No completed trades in this period.</p>}
          </div>);
}
module.exports=ReplayStatisticsPanel;
