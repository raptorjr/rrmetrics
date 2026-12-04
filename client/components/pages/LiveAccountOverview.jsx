const React=require('react');
const typeName=type=>({1:'Limit',2:'Market',3:'Stop limit',4:'Stop',5:'Trailing stop',6:'Join bid',7:'Join ask'}[type]??('Type '+type));
const format=value=>Number.isFinite(value)?value.toLocaleString(undefined,{maximumFractionDigits:8}):'—';
function LiveAccountOverview({state,select,refresh,demo}){
 const account=state.accounts.find(a=>String(a.id)===state.selected);
 const snapshot=state.snapshot?.accountId===account?.id?state.snapshot:null;
 return <section className="shrink-0 rounded-lg border border-border bg-bg-surface px-3 py-2 space-y-2 text-xs">
  <div className="flex flex-wrap gap-3 items-center">
   <label className="flex items-center gap-2 text-text-secondary">Account
    <select aria-label="Provider account" value={state.selected} onChange={e=>void select(e.target.value)} className="max-w-[260px] min-w-[160px] rounded-md border border-border bg-bg-input text-text-primary px-2 py-1">
     <option value="">Select account</option>
     <optgroup label={state.group}>{state.accounts.map(a=><option key={a.id} value={String(a.id)}>{a.name}</option>)}</optgroup>
    </select>
   </label>
   {account&&<><span className="text-text-secondary">Balance <strong className="ml-1 text-text-primary">{format(account.balance)} USD</strong></span>
    {!demo&&<span className="text-text-secondary">Provider trading flag: {account.canTrade?'Enabled':'Disabled'} · type unverified</span>}
    {snapshot&&<span className="text-text-secondary">{snapshot.positions.length} open positions · {snapshot.orders.length} working orders</span>}</>}
   <span className="text-text-secondary">{demo?'Offline sample account data':'Read-only account snapshot'}</span>
   <button type="button" className="ml-auto rounded-md border border-border px-2 py-1 disabled:opacity-50" disabled={state.loading} onClick={()=>void refresh()}>{state.loading?'Loading…':'Refresh'}</button>
  </div>
  {state.error&&<p role="alert" className="text-negative">{state.error}</p>}
  {!state.loading&&!state.error&&!state.accounts.length&&<p className="text-text-secondary">No visible active accounts returned.</p>}
  {snapshot&&<details className="text-text-secondary"><summary className="cursor-pointer">Account details · snapshot received {new Date(snapshot.receivedAt).toLocaleTimeString()}</summary>
   <div className="grid gap-3 pt-2 lg:grid-cols-2">
    <div><h3 className="font-semibold text-text-primary mb-1">Open positions</h3>
     {!snapshot.positions.length?<p>No open positions.</p>:<div className="overflow-auto"><table className="w-full text-left whitespace-nowrap"><thead><tr><th>Contract</th><th>Side</th><th>Qty</th><th>Average</th></tr></thead><tbody>{snapshot.positions.map(p=><tr key={p.id} className="border-t border-border"><td className="pr-2 py-1">{p.contractId}</td><td>{p.side}</td><td>{p.size}</td><td>{format(p.averagePrice)}</td></tr>)}</tbody></table></div>}
    </div>
    <div><h3 className="font-semibold text-text-primary mb-1">Working orders</h3>
     {!snapshot.orders.length?<p>No working orders.</p>:<div className="overflow-auto"><table className="w-full text-left whitespace-nowrap"><thead><tr><th>Contract</th><th>Side / type</th><th>Qty</th><th>Price</th></tr></thead><tbody>{snapshot.orders.map(o=><tr key={o.id} className="border-t border-border"><td className="pr-2 py-1">{o.contractId}</td><td>{o.side} / {typeName(o.type)}</td><td>{o.size}</td><td>{[o.limitPrice!=null?'L '+format(o.limitPrice):'',o.stopPrice!=null?'S '+format(o.stopPrice):'',o.trailPrice!=null?'Trail distance '+format(o.trailPrice):''].filter(Boolean).join(' · ')||'—'}</td></tr>)}</tbody></table></div>}
    </div>
   </div>
  </details>}
  {demo&&<p className="text-text-secondary">Sample positions and orders are independent of temporary paper trading.</p>}
 </section>;
}
module.exports=LiveAccountOverview;
