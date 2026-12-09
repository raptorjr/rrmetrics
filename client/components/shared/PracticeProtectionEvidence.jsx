const React=require('react');
function PracticeProtectionEvidence({evidence}){
 const [copied,setCopied]=React.useState(false);
 React.useEffect(()=>setCopied(false),[evidence]);
 const copy=async()=>{try{await navigator.clipboard.writeText(JSON.stringify(evidence,null,2));setCopied(true);}catch{setCopied(false);}};
 return <div className="border border-border rounded p-2 space-y-1 text-xs">
  <div className="flex justify-between items-center gap-2"><p className="font-medium">Selected contract · provider order evidence</p><button type="button" className="underline shrink-0" onClick={copy}>{copied?'Copied':'Copy evidence'}</button></div>
  <p>{evidence.position?evidence.position.side+' × '+evidence.position.quantity:'Flat'}</p>
  {evidence.rows.length===0?<p>No working or suspended orders.</p>:evidence.rows.map(r=><div key={r.row} className="border-t border-border pt-1"><p>Order {r.row} · {({1:'Limit',2:'Market',3:'Stop limit',4:'Stop',5:'Trailing stop',6:'Join bid',7:'Join ask'})[r.type]} · {({1:'Open',6:'Pending',7:'Cancelling',8:'Suspended'})[r.status]} · {r.side} × {r.quantity} · {r.relativeSide}</p><p>Parent: {r.parent} {r.parentField?'':'(field omitted)'} · Linked: {r.linked} {r.linkedField?'':'(field omitted)'} · Filled: {r.fillVolume??'unknown'}</p></div>)}
  <p className="text-text-secondary">Snapshot only. Relationships are observations, not proof of reduce-only or automatic cancellation. IDs, prices and credentials are excluded.</p>
 </div>;
}
module.exports=PracticeProtectionEvidence;
