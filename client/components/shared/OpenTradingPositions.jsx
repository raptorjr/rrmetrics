const React=require('react');
const InfoTooltip=require('./InfoTooltip');
const money=n=>Number.isFinite(n)?(n<0?'-$':'$')+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
function OpenTradingPositions({positions,orders=[],onClose,onCancel,compactMarkDetails=false,liveMarks=false}){
 const total=positions.every(p=>Number.isFinite(p.unrealizedPnl))?positions.reduce((sum,p)=>sum+p.unrealizedPnl,0):null;
 const color=n=>n==null?'text-text-secondary':n<0?'text-negative':'text-positive';
 return <section className="rounded-lg border border-border bg-bg-surface p-3 text-xs space-y-2">
  <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold flex items-center gap-1">Open positions <span className="text-xs text-text-secondary font-normal">{positions.length}</span>{compactMarkDetails&&<InfoTooltip label="About open-position prices" text="Unrealized P/L uses each market's last completed price. When a market has no current candle, its last price is retained. Hover over a position's P/L to see its price availability. Closing a position still requires an eligible execution candle."/>}</h3>{positions.length>0&&<strong className={color(total)+' tabular-nums'}>{money(total)}</strong>}</div>
  {!positions.length&&<p className="text-text-secondary">No open positions</p>}
  {positions.map(p=><div key={p.id} className="flex items-center gap-2 min-w-0">
   <strong className={'shrink-0 '+(p.direction==='long'?'text-positive':'text-negative')}>{p.direction==='long'?'Long':'Short'} × {p.quantity}</strong>
   <span className="min-w-0 flex-1 truncate font-medium" title={p.label}>{p.label}</span>
   <span className={color(p.unrealizedPnl)+' tabular-nums whitespace-nowrap'} title={p.stale?(liveMarks?'No fresh market transaction.':'Last completed price; no current candle.'):liveMarks?'Latest market price':compactMarkDetails?'Latest completed market price':undefined}>{money(p.unrealizedPnl)}{!compactMarkDetails&&p.stale?'*':''}</span>
   <button type="button" disabled={p.closeDisabled} title={p.closeDisabled?(liveMarks?'Wait for synchronized account and fresh market data':'Wait for a current completed candle'):'Close '+p.label+' position'} aria-label={'Close '+p.label+' position'} className="shrink-0 px-2 py-1 rounded border border-border hover:bg-bg-input disabled:opacity-40" onClick={()=>onClose(p.marketKey,p.id)}>×</button>
  </div>)}
  {!compactMarkDetails&&positions.some(p=>p.stale)&&<p className="text-text-secondary">{liveMarks?'* No fresh market transaction.':'* Last completed price; no current candle.'}</p>}
  {orders.length>0&&<><h3 className="text-sm font-semibold border-t border-border pt-2">Working orders <span className="text-xs text-text-secondary font-normal">{orders.length}</span></h3>{orders.map(o=>{
   const price=Number.isFinite(o.decimals)?Number(o.triggerPrice).toFixed(o.decimals):o.triggerPrice;
   const side=o.direction==='long'?'Buy':'Sell',kind=o.type==='limit'?'Limit':'Stop';
   const description=side+' '+o.quantity+' '+o.label+' '+kind+' @ '+price+(o.intent==='reduce'?' · Reduce only':'');
   return <div key={o.id} className="flex items-center gap-2" title={description}><span className={'shrink-0 '+(o.direction==='long'?'text-positive':'text-negative')}>{side} × {o.quantity}</span><span className="flex-1 min-w-0 truncate">{o.label} · {kind}{o.intent==='reduce'?' · Reduce':''}</span><span className="tabular-nums whitespace-nowrap">{price}</span><button type="button" disabled={o.cancelDisabled} className="px-2 py-1 border border-border rounded disabled:opacity-40" aria-label={'Cancel '+description+' #'+o.id} onClick={()=>onCancel(o.marketKey,o.id)}>×</button></div>;
  })}</>}
 </section>;
}
module.exports=OpenTradingPositions;
