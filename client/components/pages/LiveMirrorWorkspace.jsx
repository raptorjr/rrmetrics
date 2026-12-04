const React=require('react');
const {useState}=React;
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {mirrorView}=require('../../utils/liveMirrorView');
const {emptyAdvisory,liveAdvisoryRisk}=require('../../utils/liveMirrorAdvisory');
const ReplayRiskPanel=require('../shared/ReplayRiskPanel');
const ReplayStrategyPanel=require('../shared/ReplayStrategyPanel');
const format=(v,digits=8)=>Number.isFinite(v)?v.toLocaleString(undefined,{maximumFractionDigits:digits}):'—';
const money=(v,currency)=>Number.isFinite(v)?v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})+' '+currency:'—';
const typeName=v=>({1:'Limit',2:'Market',3:'Stop limit',4:'Stop',5:'Trailing stop',6:'Join bid',7:'Join ask'}[v]??('Type '+v));
const name=a=>a.displayName??a.name;
const priceText=o=>[o.limitPrice!=null?'Limit '+format(o.limitPrice):'',o.stopPrice!=null?'Stop '+format(o.stopPrice):'',o.trailPrice!=null?'Trail distance '+format(o.trailPrice):''].filter(Boolean).join(' · ')||'—';
const panel='rounded-lg border border-border bg-bg-surface p-3 space-y-3 min-w-0';
const th='text-left text-text-secondary font-medium whitespace-nowrap py-2 pr-3';
const td='py-2 pr-3 whitespace-nowrap';
function AccountUnavailable({rows,kind}){
 const missing=rows.filter(r=>!r.available);
 return missing.length?<p className="text-xs text-negative">{kind} unavailable for {missing.map(r=>name(r.account)).join(', ')}.</p>:null;
}
function LiveMirrorWorkspace({snapshot,selected,setSelected,group,refresh,busy,stale=false,advisories,onAdvisory}){
 const [historyLimit,setHistoryLimit]=useState(25);
 const view=mirrorView(snapshot,selected),{rows,positions,orders,trades,complete}=view;
 const account=selected?rows[0]?.account:null,hasAccounts=rows.length>0,all=!selected;
 const currency=account?.currencyCode??'USD';
 const advisory=advisories?.[selected]??emptyAdvisory();
 const risk=liveAdvisoryRisk(advisory.profile,account,stale?null:rows[0]?.history,snapshot.accountReceivedAt,Math.max(30000,snapshot.nextPollMs*snapshot.accounts.length*2+15000));
 const ready=!stale&&!!account&&!!rows[0]?.available;
 return <div className="space-y-3">
  <section className={panel}>
   <div className="flex flex-wrap gap-2 items-center justify-between"><div className="flex gap-2 flex-wrap items-center"><label className="text-xs text-text-secondary" htmlFor="rr-live-view-account">Account</label><select id="rr-live-view-account" value={selected} onChange={e=>setSelected(e.target.value)} className="rounded border border-border bg-bg-input text-text-primary px-2 py-1 text-sm"><option value="">All monitored accounts</option><optgroup label={group}>{snapshot.accounts.filter(a=>a.monitored!==false).map(a=><option key={a.id} value={String(a.id)}>{name(a)}</option>)}</optgroup></select><span className="text-xs text-text-secondary">{stale?'Last known · not current':'Read-only · no market feed'}</span></div><button type="button" className="rounded border border-border px-2 py-1 text-xs disabled:opacity-40" disabled={busy} onClick={refresh}>{busy?'Refreshing…':'Refresh'}</button></div>
   <div className="grid gap-2 grid-cols-2 md:grid-cols-4">
    <div className="rounded border border-border bg-bg-input p-2"><p className="text-xs text-text-secondary">{all?'Monitored accounts':'Balance'}</p><p className="font-semibold tabular-nums">{all?rows.length:money(account?.balance,currency)}</p></div>
    <div className="rounded border border-border bg-bg-input p-2"><p className="text-xs text-text-secondary">Open positions</p><p className="font-semibold tabular-nums">{!hasAccounts?'—':complete?positions.length:positions.length+' + unavailable'}</p></div>
    <div className="rounded border border-border bg-bg-input p-2"><p className="text-xs text-text-secondary">Working orders</p><p className="font-semibold tabular-nums">{!hasAccounts?'—':complete?orders.length:orders.length+' + unavailable'}</p></div>
    <div className="rounded border border-border bg-bg-input p-2"><p className="text-xs text-text-secondary">Unrealized P/L / equity</p><p className="font-semibold">—</p><p className="text-xs text-text-secondary">No market data</p></div>
   </div>
   <p className="text-xs text-text-secondary">Balances received {formatDateTimeEST(snapshot.accountReceivedAt)}. Position and order snapshots are fetched separately, not atomically.</p>
  </section>
  <div className="grid gap-3 xl:grid-cols-2">
   <section className={panel}>
    <h3 className="font-semibold text-sm">Open positions <span className="font-normal text-text-secondary">({positions.length}{!complete?'+?':''})</span></h3>
    <AccountUnavailable rows={rows} kind="Positions"/>
    {!positions.length&&<p className="text-xs text-text-secondary">{!hasAccounts?'No monitored accounts.':complete?'No open positions.':'No positions in available snapshots.'}</p>}
    {!!positions.length&&<div className="overflow-auto"><table className="w-full text-xs"><thead><tr>{all&&<th className={th}>Account</th>}<th className={th}>Contract</th><th className={th}>Side</th><th className={th}>Qty</th><th className={th}>Average price</th><th className={th}>Unrealized P/L</th></tr></thead><tbody>{positions.map(p=><tr key={p.key} className="border-t border-border">{all&&<td className={td}>{name(p.account)}</td>}<td className={td} title={'Position ID '+p.id}>{p.contractId}</td><td className={td+' '+(p.side==='Long'?'text-positive':'text-negative')}>{p.side}</td><td className={td}>{p.size}</td><td className={td}>{format(p.averagePrice)}</td><td className={td}>—</td></tr>)}</tbody></table></div>}
   </section>
   <section className={panel}>
    <h3 className="font-semibold text-sm">Working orders <span className="font-normal text-text-secondary">({orders.length}{!complete?'+?':''})</span></h3>
    <AccountUnavailable rows={rows} kind="Orders"/>
    {!orders.length&&<p className="text-xs text-text-secondary">{!hasAccounts?'No monitored accounts.':complete?'No working orders.':'No orders in available snapshots.'}</p>}
    {!!orders.length&&<div className="overflow-auto"><table className="w-full text-xs"><thead><tr>{all&&<th className={th}>Account</th>}<th className={th}>Contract</th><th className={th}>Side / type</th><th className={th}>Qty</th><th className={th}>Filled</th><th className={th}>Price</th><th className={th}>Order ID</th></tr></thead><tbody>{orders.map(o=><tr key={o.key} className="border-t border-border">{all&&<td className={td}>{name(o.account)}</td>}<td className={td}>{o.contractId}</td><td className={td}><span className={o.side==='Buy'?'text-positive':'text-negative'}>{o.side}</span> / {typeName(o.type)}</td><td className={td}>{o.size}</td><td className={td}>{format(o.fillVolume)}{o.filledPrice!=null?' @ '+format(o.filledPrice):''}</td><td className={td}>{priceText(o)}</td><td className={td}>{o.id}</td></tr>)}</tbody></table></div>}
   </section>
  </div>
  {account?<div key={selected} className="grid gap-3 xl:grid-cols-2"><ReplayRiskPanel monitorOnly monitorReason={risk.reason} profile={advisory.profile} rows={risk.rows} ready={ready} canAssign={ready} onPause={()=>{}} onAssign={profile=>onAdvisory(selected,{kind:'profile',profile})}/><ReplayStrategyPanel monitorOnly selection={advisory.selection} canChange={ready} canEdit={ready} onPause={()=>{}} onSelect={strategy=>onAdvisory(selected,{kind:'strategy',strategy})} onAnswer={(id,answer)=>onAdvisory(selected,{kind:'answer',id,answer})} onClear={()=>onAdvisory(selected,{kind:'clear'})}/></div>:<section className={panel}><h3 className="font-semibold text-sm">Personal risk and strategy</h3><p className="text-xs text-text-secondary">Select one monitored account to use its advisory risk profile and manual strategy checklist.</p></section>}
  <section className={panel}>
   <div className="flex flex-wrap gap-2 justify-between items-center"><h3 className="font-semibold text-sm">Recent execution legs · rolling 24 hours</h3><span className="text-xs text-text-secondary">Actual provider reports · not journal entries</span></div>
   <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">{rows.map(r=><span key={r.account.id}>{name(r.account)}: {r.history?.error?'Unavailable':r.history?.receivedAt?formatDateTimeEST(r.history.receivedAt)+(r.history.truncated?' · truncated':''):'Awaiting history'}</span>)}</div>
   <p className="text-xs text-text-secondary">One account's history is refreshed per snapshot cycle. Partial fills and corrections retain their provider IDs. Voided legs are shown for inspection but do not imply a valid execution. A blank gross P/L denotes an opening leg or unavailable value; these legs are not reconstructed trades.</p>
   {!trades.length?<p className="text-xs text-text-secondary">{hasAccounts&&rows.every(r=>r.history&&!r.history.error&&!r.history.truncated)?'No execution legs returned for these windows.':'No execution history available yet.'}</p>:<div className="overflow-auto"><table className="w-full text-xs"><thead><tr>{all&&<th className={th}>Account</th>}<th className={th}>Time</th><th className={th}>Contract</th><th className={th}>Side</th><th className={th}>Qty</th><th className={th}>Price</th><th className={th}>Gross P/L</th><th className={th}>Fees</th><th className={th}>Commission</th><th className={th}>Order / trade ID</th><th className={th}>Status</th></tr></thead><tbody>{trades.slice(0,historyLimit).map(t=><tr key={t.key} className={'border-t border-border '+(t.voided?'opacity-60':'')}>{all&&<td className={td}>{name(t.account)}</td>}<td className={td}>{formatDateTimeEST(t.creationTimestamp)}</td><td className={td}>{t.contractId}</td><td className={td}>{t.side===0?'Buy':'Sell'}</td><td className={td}>{t.size}</td><td className={td}>{format(t.price)}</td><td className={td}>{money(t.profitAndLoss,t.account.currencyCode??'USD')}</td><td className={td}>{money(t.fees,t.account.currencyCode??'USD')}</td><td className={td}>{money(t.commissions,t.account.currencyCode??'USD')}</td><td className={td} title={t.fillId!=null?'Fill ID '+t.fillId:undefined}>{t.orderId} / {t.id}</td><td className={td}>{t.voided?'Voided':'Reported'}</td></tr>)}</tbody></table></div>}
   {trades.length>historyLimit&&<button type="button" className="text-xs underline" onClick={()=>setHistoryLimit(n=>n+25)}>Show more ({Math.min(trades.length,historyLimit)} of {trades.length})</button>}
  </section>
 </div>;
}
module.exports=LiveMirrorWorkspace;
