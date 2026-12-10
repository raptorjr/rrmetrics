const React=require('react');
const {reviewTradeProgress}=require('../../utils/reviewTradeProgress');
const {formatMarketPrice,tradePriceDecimals}=require('../../utils/marketPriceFormat');
const currency=n=>Number.isFinite(n)?n.toLocaleString(undefined,{style:'currency',currency:'USD'}):'—';
const tone=n=>n>0?'text-positive':n<0?'text-negative':'text-text-secondary';
function ReviewTradeProgress({trade,result,reveal,source}){
 const p=React.useMemo(()=>source&&reviewTradeProgress(trade,reveal,result,source.baseInterval),[trade,result,reveal.fills,source]);
 return <section aria-label="Trade P/L progression" className="shrink-0 rounded-lg border border-border bg-bg-surface px-3 py-2 text-xs space-y-1">
  <div className="flex items-center justify-between gap-2"><h4 className="font-semibold">Trade progression</h4><span className="text-text-secondary">{!p?'Waiting for verified market context':p.empty?'No entry revealed':p.quantity?(trade.direction==='long'?'Long':'Short')+' × '+p.quantity+' · Avg '+formatMarketPrice(p.averagePrice,tradePriceDecimals(trade)):'Position closed'}</span></div>
  {p&&!p.empty&&<><div className="grid grid-cols-3 lg:grid-cols-6 gap-2 tabular-nums">{[['Total P/L',p.total],['Open P/L',p.unrealized],['Realized',p.realized],['Best observed',p.best],['Worst observed',p.worst],['Drawdown (marks)',-p.drawdown]].map(([label,n])=><div key={label}><p className="text-text-secondary">{label}</p><p className={'font-semibold '+tone(n)}>{currency(n)}</p></div>)}</div><p className="text-[10px] text-text-secondary">{p.points.toLocaleString()} contract-points · Extrema include whole-position bar highs/lows only when exposure was unchanged; drawdown uses ordered fills and closes. {p.complete?'Virtual P/L before costs.':'Incomplete candle context; extrema and drawdown are partial observations.'}</p></>}
 </section>;
}
module.exports={ReviewTradeProgress};
