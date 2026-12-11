const React=require('react');
function PracticeProtectionEvidence({evidence}){
 const [copied,setCopied]=React.useState(false);
 React.useEffect(()=>setCopied(false),[evidence]);
 const copy=async()=>{try{await navigator.clipboard.writeText(JSON.stringify(evidence,null,2));setCopied(true);}catch{setCopied(false);}};
 if(evidence.nativeGroups){
  const n=evidence.nativeGroups,t=n.transition;
  const descriptions={'complete-one-contract-groups':'Matching filled parents and active one-contract exit pairs','flat':'Complete account is flat and order-free','inactive-contract':'Selected contract is not active','other-account-exposure':'Other contracts have exposure or working orders','unsupported-position':'Requires one net position of 1–3 contracts','incomplete-coverage':'Working exits do not cover the position as independent pairs','duplicate-order':'Duplicate order identity','unsupported-child':'Child identity, status, size, price or fill is unsupported','inconsistent-pair':'Parent, sibling links or price orientation are inconsistent','lookup-bound-exceeded':'Too many exact lookups for this test','exact-evidence-unavailable':'Exact order evidence is unavailable','snapshot-changed':'Account state changed during the read; refresh','parent-evidence-mismatch':'Exact parent fill does not match its child pair'};
  return <div className="border border-border rounded p-2 space-y-2 text-xs">
   <div className="flex justify-between items-center gap-2"><p className="font-medium">Native OCO group investigation</p><button type="button" className="underline shrink-0" onClick={copy}>{copied?'Copied':'Copy evidence'}</button></div>
   <p className={['complete-one-contract-groups','flat'].includes(n.status)?'text-text-primary':'text-warning'}>{descriptions[n.status]??'Unverified state'}</p>
   <p>Account: {n.accountPositions} open positions · {n.accountWorkingOrders} working or suspended orders</p>
   {n.groups.map(g=><div key={g.group} className="border-t border-border pt-1"><p className="font-medium">Group {g.group} · 1 contract · {g.siblingLinks} links</p><p>SL: {g.stopTicksFromEntry} ticks from entry · TP: {g.targetTicksFromEntry} ticks from entry</p></div>)}
   {t&&<div className="border-t border-border pt-2 space-y-1"><p className="font-medium">Compared with previous inspection</p><p>Position change: {t.quantityDelta>0?'+':''}{t.quantityDelta} · Added groups: {t.addedGroups.join(', ')||'none'} · Removed groups: {t.removedGroups.join(', ')||'none'}</p><p>Surviving child identities unchanged: {t.survivingIdentitiesPreserved?'yes':'no'} · RR mutation in this session: {t.rrMutationSincePrevious?'yes':'none observed'}</p>{t.priceChanges.map(g=><p key={g.group}>Group {g.group}: SL {g.stopTicks} ticks · TP {g.targetTicks} ticks change</p>)}{t.terminalPairs.map(g=><p key={g.group}>Group {g.group}: {g.filled?g.filled+' filled, sibling cancelled':'terminal outcome unverified'}</p>)}{t.singlePairExitObserved&&<p className="text-text-primary font-medium">One pair exit observed with exact terminal evidence and matching net reduction.</p>}</div>}
   <p className="text-text-secondary">Read-only, manually refreshed. Group numbers are local to this connection. A matching snapshot is not proof of future OCO behavior or automatic cancellation; external actions are not excluded. No raw IDs, absolute prices or credentials are copied.</p>
  </div>;
 }
 return <div className="border border-border rounded p-2 space-y-1 text-xs">
  <div className="flex justify-between items-center gap-2"><p className="font-medium">Selected contract · provider order evidence</p><button type="button" className="underline shrink-0" onClick={copy}>{copied?'Copied':'Copy evidence'}</button></div>
  <p>{evidence.position?evidence.position.side+' × '+evidence.position.quantity:'Flat'}</p>
  {evidence.rows.length===0?<p>No working or suspended orders.</p>:evidence.rows.map(r=><div key={r.row} className="border-t border-border pt-1"><p>Order {r.row} · {({1:'Limit',2:'Market',3:'Stop limit',4:'Stop',5:'Trailing stop',6:'Join bid',7:'Join ask'})[r.type]} · {({1:'Open',6:'Pending',7:'Cancelling',8:'Suspended'})[r.status]} · {r.side} × {r.quantity} · {r.relativeSide}</p><p>Parent: {r.parent} {r.parentField?'':'(field omitted)'} · Linked: {r.linked} {r.linkedField?'':'(field omitted)'} · Filled: {r.fillVolume??'unknown'}</p></div>)}
  <p className="text-text-secondary">Snapshot only. Relationships are observations, not proof of reduce-only or automatic cancellation. IDs, prices and credentials are excluded.</p>
 </div>;
}
module.exports=PracticeProtectionEvidence;
