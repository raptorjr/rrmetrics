const React=require('react');
const InfoTooltip=require('./InfoTooltip');
const money=n=>Number.isFinite(n)?(n<0?'-$':'$')+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
function OpenTradingPositions({positions,orders=[],onClose,onCancel,onModify,manageProvider=false,compactMarkDetails=false,liveMarks=false,readOnly=false,available=true,staleSnapshot=false}){
 const total=positions.every(p=>Number.isFinite(p.unrealizedPnl))?positions.reduce((sum,p)=>sum+p.unrealizedPnl,0):null;
 const color=n=>n==null?'text-text-secondary':n<0?'text-negative':'text-positive';
 return <section className="rounded-lg border border-border bg-bg-surface p-3 text-xs space-y-2">
  <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold flex items-center gap-1">Open positions <span className="text-xs text-text-secondary font-normal">{available?positions.length:'—'}</span>{compactMarkDetails&&!readOnly&&<InfoTooltip label="About open-position prices" text="Unrealized P/L uses each market's last completed price. When a market has no current candle, its last price is retained. Hover over a position's P/L to see its price availability. Closing a position still requires an eligible execution candle."/>}</h3>{positions.length>0&&<strong className={color(total)+' tabular-nums'}>{money(total)}</strong>}</div>
  {!available?<p className="text-text-secondary">Account snapshot unavailable.</p>:!positions.length&&<p className="text-text-secondary">No open positions</p>}
  {staleSnapshot&&<p className="text-xs text-warning">Last known snapshot · not current.</p>}
  {positions.map(p=><div key={p.id} className="flex items-center gap-2 min-w-0">
   <strong className={'shrink-0 '+(p.direction==='long'?'text-positive':'text-negative')}>{p.direction==='long'?'Long':'Short'} × {p.quantity}</strong>
   <span className="min-w-0 flex-1 truncate font-medium" title={p.label}>{p.label}{readOnly&&Number.isFinite(p.entryPrice)&&<span className="block text-[10px] font-normal text-text-secondary">Avg {p.entryPrice.toLocaleString(undefined,{maximumFractionDigits:8})}</span>}</span>
   <span className={color(p.unrealizedPnl)+' tabular-nums whitespace-nowrap'} title={p.stale?(liveMarks?'No fresh market transaction.':'Last completed price; no current candle.'):liveMarks?'Latest market price':compactMarkDetails?'Latest completed market price':undefined}>{money(p.unrealizedPnl)}{!compactMarkDetails&&p.stale?'*':''}</span>
   <button type="button" disabled={(!manageProvider&&readOnly)||p.closeDisabled} title={readOnly&&!manageProvider?'Read-only · close in TopstepX':p.closeDisabled?(liveMarks?'Wait for synchronized account and fresh market data':'Wait for a current completed candle'):'Close '+p.label+' position'} aria-label={'Close '+p.label+' position'} className="shrink-0 px-2 py-1 rounded border border-border hover:bg-bg-input disabled:opacity-40" onClick={()=>{if(!readOnly||manageProvider)onClose?.(p.marketKey,p.id);}}>×</button>
  </div>)}
  {!compactMarkDetails&&positions.some(p=>p.stale)&&<p className="text-text-secondary">{liveMarks?'* No fresh market transaction.':'* Last completed price; no current candle.'}</p>}
  {(readOnly||orders.length>0)&&<><h3 className="text-sm font-semibold border-t border-border pt-2">Working orders <span className="text-xs text-text-secondary font-normal">{available?orders.length:'—'}</span></h3>{readOnly&&available&&!orders.length&&<p className="text-text-secondary">No working orders</p>}{orders.map(o=>{
   const price=readOnly?(o.priceLabel??'—'):Number.isFinite(o.decimals)?Number(o.triggerPrice).toFixed(o.decimals):o.triggerPrice;
   const side=o.direction==='long'?'Buy':'Sell',kind=readOnly?(o.typeLabel??'Order'):o.type==='limit'?'Limit':'Stop';
   const description=side+' '+o.quantity+' '+o.label+' '+kind+' @ '+price+(o.intent==='reduce'?' · Reduce only':'');
   return <div key={o.id} className="flex items-center gap-2" title={description}><span className={'shrink-0 '+(o.direction==='long'?'text-positive':'text-negative')}>{side} × {o.quantity}</span><span className="flex-1 min-w-0 truncate">{o.label} · {kind}{o.intent==='reduce'?' · Reduce':''}{readOnly&&Number.isFinite(o.fillVolume)&&o.fillVolume>0&&<span className="block text-[10px] text-text-secondary">Filled {o.fillVolume} / {o.quantity}</span>}</span><span className="tabular-nums whitespace-nowrap">{price}</span>{manageProvider&&onModify&&[1,4].includes(o.providerType)&&<button type="button" disabled={o.cancelDisabled} className="px-2 py-1 border border-border rounded disabled:opacity-40" aria-label={'Modify '+description} onClick={()=>onModify(o.marketKey,o.id)}>Edit</button>}<button type="button" disabled={(!manageProvider&&readOnly)||o.cancelDisabled} title={readOnly&&!manageProvider?'Read-only · cancel in TopstepX':undefined} className="px-2 py-1 border border-border rounded disabled:opacity-40" aria-label={'Cancel '+description+' #'+o.id} onClick={()=>{if(!readOnly||manageProvider)onCancel?.(o.marketKey,o.id);}}>×</button></div>;
  })}</>}
 </section>;
}
module.exports=OpenTradingPositions;
