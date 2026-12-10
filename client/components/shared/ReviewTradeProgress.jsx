const React=require('react');
const {reviewTradeProgress}=require('../../utils/reviewTradeProgress');
const {formatMarketPrice,tradePriceDecimals}=require('../../utils/marketPriceFormat');
const currency=n=>Number.isFinite(n)?n.toLocaleString(undefined,{style:'currency',currency:'USD'}):'—';
const tone=n=>n>0?'text-positive':n<0?'text-negative':'text-text-secondary';
function ReviewTradeProgress({trade,result,reveal,source}){
 const [expanded,setExpanded]=React.useState(false);
 const p=React.useMemo(()=>expanded&&source&&reveal&&result?reviewTradeProgress(trade,reveal,result,source.baseInterval):null,[expanded,trade,result,reveal?.fills,source]);
 const available=p&&!p.empty;
 const metrics=[['Total P/L',available?p.total:null],['Open P/L',available?p.unrealized:null],['Realized',available?p.realized:null],['Best observed',available?p.best:null],['Worst observed',available?p.worst:null],['Drawdown (marks)',available?-p.drawdown:null]];
 return <section aria-label="Trade progression" className="rounded-lg border border-border bg-bg-surface">
  <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)} className="w-full flex items-center justify-between gap-2 p-3 text-sm font-semibold text-left"><span>Trade progression</span><span aria-hidden="true" className="text-text-secondary">{expanded?'⌃':'⌄'}</span></button>
  {expanded&&<div className="px-3 pb-3 text-xs space-y-3 border-t border-border pt-3">
   <p role="status" className="min-h-[2rem] text-text-secondary">{!p?'Waiting for verified market context':p.empty?'No entry revealed':p.quantity?(trade.direction==='long'?'Long':'Short')+' × '+p.quantity+' · Avg '+formatMarketPrice(p.averagePrice,tradePriceDecimals(trade)):'Position closed'}</p>
   <div className="grid grid-cols-2 gap-x-3 gap-y-3 tabular-nums">{metrics.map(([label,n])=><div key={label}><p className="text-text-secondary">{label}</p><p className={'font-semibold text-sm '+tone(n)}>{currency(n)}</p></div>)}</div>
   <p className="text-xs text-text-secondary tabular-nums">{available?p.points.toLocaleString():'—'} contract-points</p>
   <p className="text-[11px] text-text-secondary">Extrema include whole-position bar highs/lows only when exposure was unchanged; drawdown uses ordered fills and closes. {available?(p.complete?'Virtual P/L before costs.':'Incomplete candle context; extrema and drawdown are partial observations.'):''}</p>
  </div>}
 </section>;
}
module.exports={ReviewTradeProgress};
