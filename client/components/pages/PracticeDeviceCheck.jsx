const React=require('react');
const {AppModal}=require('../shared/AppModal');
const {checkPracticeDevice,secureOrigin}=require('../../utils/projectxPracticeExecution');
function PracticeDeviceCheck({accountId,contractId,marketLabel,onClose}){
 const username=React.useRef(null),apiKey=React.useRef(null),running=React.useRef(null);
 const [busy,setBusy]=React.useState(false),[result,setResult]=React.useState(null),[error,setError]=React.useState(false),[includeBracketEvidence,setIncludeBracketEvidence]=React.useState(false);
 React.useEffect(()=>()=>running.current?.abort(),[]);
 const secure=secureOrigin(window.location,window.isSecureContext);
 const field='w-full rounded border border-border bg-bg-input px-3 py-2 text-sm';
 async function run(event){
  event.preventDefault();if(running.current||!secure)return;
  const controller=new AbortController();running.current=controller;
  const name=username.current.value.trim(),key=apiKey.current.value.trim();
  username.current.value='';apiKey.current.value='';setBusy(true);setResult(null);setError(false);
  try{
   const report=await checkPracticeDevice({username:name,apiKey:key,accountId,contractId,secure,signal:controller.signal,includeBracketEvidence});
   if(!controller.signal.aborted)setResult(report);
  }catch{if(!controller.signal.aborted)setError(true);}
  finally{if(running.current===controller)running.current=null;if(!controller.signal.aborted)setBusy(false);}
 }
 return <AppModal title="Practice execution · device check" onCancel={onClose} busy={busy}>
  <form className="space-y-3 text-sm" onSubmit={run} autoComplete="off">
   <p className="text-text-secondary">Check direct Topstep authentication from this browser and verify the account selected when this dialog opened. Babylon never receives these credentials. This check cannot submit orders.</p>
   {marketLabel&&<p className="text-text-secondary text-xs">Selected market: {marketLabel}</p>}
   <p className="text-warning text-xs">A new API-key login may affect an existing API session. Run only when ready to reconnect RR Metrics if necessary. No market subscription is opened.</p>
   <label className="block text-xs">Topstep API username<input ref={username} type="text" className={field} required disabled={busy||!secure} autoComplete="off"/></label>
   <label className="block text-xs">API key<input ref={apiKey} type="password" className={field} required disabled={busy||!secure} autoComplete="off"/></label>
   {contractId&&<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={includeBracketEvidence} disabled={busy} onChange={e=>setIncludeBracketEvidence(e.target.checked)}/>Include complete working and suspended bracket evidence (read-only)</label>}
   {!secure&&<p role="alert" className="text-warning">Trusted HTTPS or localhost is required.</p>}
   {result&&<div role="status" className="space-y-1 text-xs">
    <p>Direct authentication: passed</p>
    <p>Selected account identity: {result.selectedMatched?'matched':'not matched'}</p>
    <p>Provider label: {result.label}</p>
    <p>Tradable and visible: {result.canTrade&&result.visible?'yes':'no'}</p><p>Provider simulated flag: {result.simulated===null?'missing':result.simulated?'yes':'no'}</p>
    <p className={result.eligible?'text-positive':'text-warning'}>{result.eligible?'Practice identity verified for the prototype.':'Practice identity not verified; execution stays disabled.'}</p>
    {result.executionRead&&<><p>Exact contract: {result.executionRead.activeContract?'matched, active':'matched, inactive'}</p><p>Open orders and positions: verified ({result.executionRead.orders} orders, {result.executionRead.positions} positions across account)</p></>}
    {result.bracketEvidence&&<div className="border border-border rounded p-2 space-y-1">
     <p className="font-medium">Selected contract · provider order evidence</p>
     <p>{result.bracketEvidence.position?result.bracketEvidence.position.side+' × '+result.bracketEvidence.position.quantity:'Flat'}</p>
     {result.bracketEvidence.rows.length===0?<p>No working or suspended orders.</p>:result.bracketEvidence.rows.map(r=><div key={r.row} className="border-t border-border pt-1"><p>Order {r.row} · {({1:'Limit',2:'Market',3:'Stop limit',4:'Stop',5:'Trailing stop',6:'Join bid',7:'Join ask'})[r.type]} · {({1:'Open',6:'Pending',7:'Cancelling',8:'Suspended'})[r.status]} · {r.side} × {r.quantity} · {r.relativeSide}</p><p>Parent: {r.parent} {r.parentField?'':'(field omitted)'} · Linked: {r.linked} {r.linkedField?'':'(field omitted)'} · Filled: {r.fillVolume??'unknown'}</p></div>)}
     <p className="text-text-secondary">Relationships are provider observations, not proof of reduce-only or automatic cancellation. IDs, prices and credentials are excluded.</p>
    </div>}
    {!result.executionRead&&result.eligible&&<p>Select a loaded market chart to check contract and account state.</p>}
    {result.timings&&<p className="tabular-nums text-text-secondary">Direct authentication: {result.timings.authenticationMs} ms · Account: {result.timings.accountMs} ms{Number.isFinite(result.timings.snapshotMs)?' · Fresh state: '+result.timings.snapshotMs+' ms':''}</p>}
    <p>No orders sent. This diagnostic cannot transmit orders.</p>
   </div>}
   {error&&<p role="alert" className="text-warning text-xs">Direct device check failed. Check credentials, browser connectivity or provider access. No orders sent.</p>}
   <div className="flex justify-end gap-2"><button type="button" disabled={busy} className="rounded border border-border px-3 py-2" onClick={onClose}>Close</button><button type="submit" disabled={busy||!secure} className="rounded bg-accent text-accent-text px-3 py-2 disabled:opacity-40">{busy?'Checking…':'Run read-only check'}</button></div>
  </form>
 </AppModal>;
}
module.exports=PracticeDeviceCheck;
