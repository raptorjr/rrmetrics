const React=require('react');
const money=n=>Number.isFinite(n)?(n<0?'-$':'$')+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
function OpenTradingPositions({positions,orders=[],onClose,onCancel}){
 const total=positions.every(p=>Number.isFinite(p.unrealizedPnl))?positions.reduce((sum,p)=>sum+p.unrealizedPnl,0):null;
 const color=n=>n==null?'text-text-secondary':n<0?'text-negative':'text-positive';
 return <section className="rounded-lg border border-border bg-bg-surface p-3 text-xs space-y-2">
  <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Open positions <span className="text-xs text-text-secondary font-normal">{positions.length}</span></h3>{positions.length>0&&<strong className={color(total)+' tabular-nums'}>{money(total)}</strong>}</div>
  {!positions.length&&<p className="text-text-secondary">No open positions</p>}
  {positions.map(p=><div key={p.id} className="flex items-center gap-2 min-w-0">
   <strong className={'shrink-0 '+(p.direction==='long'?'text-positive':'text-negative')}>{p.direction==='long'?'Long':'Short'} × {p.quantity}</strong>
   <span className="min-w-0 flex-1 truncate font-medium" title={p.label}>{p.label}</span>
   <span className={color(p.unrealizedPnl)+' tabular-nums whitespace-nowrap'} title={p.stale?'Last completed mark; market has no current bar':undefined}>{money(p.unrealizedPnl)}{p.stale?'*':''}</span>
   <button type="button" disabled={p.closeDisabled} title={p.closeDisabled?'Wait for a current completed candle':'Close '+p.label+' position'} aria-label={'Close '+p.label+' position'} className="shrink-0 px-2 py-1 rounded border border-border hover:bg-bg-input disabled:opacity-40" onClick={()=>onClose(p.marketKey,p.id)}>×</button>
  </div>)}
  {positions.some(p=>p.stale)&&<p className="text-text-secondary">* Last completed price; no current candle.</p>}
  {orders.length>0&&<><h3 className="text-sm font-semibold border-t border-border pt-2">Working orders</h3>{orders.map(o=><div key={o.id} className="flex items-center gap-2"><span className="shrink-0">{o.direction==='long'?'Buy':'Sell'} × {o.quantity}</span><span className="flex-1 min-w-0 truncate" title={o.label}>{o.label} · {o.type==='limit'?'Limit':'Stop'}</span><span className="tabular-nums">{o.triggerPrice}</span><button type="button" className="px-2 py-1 border border-border rounded" aria-label={'Cancel '+o.label+' order'} onClick={()=>onCancel(o.marketKey,o.id)}>×</button></div>)}</>}
 </section>;
}
module.exports=OpenTradingPositions;
