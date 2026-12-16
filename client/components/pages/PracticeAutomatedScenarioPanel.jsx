const React=require('react');
const {useState,useMemo}=React;
const {parseAutomatedScenario}=require('../../utils/practiceAutomatedScenario');
function PracticeAutomatedScenarioPanel({accountLabel,contractId,enabled,nativeReady,nativeEnabled,active,result,source,onSourceChange,sourceReady,onRun,onStop}){
 const [expanded,setExpanded]=useState(false),[message,setMessage]=useState('');
 const review=useMemo(()=>{try{return {plan:parseAutomatedScenario(source)};}catch(e){return {error:e.message};}},[source]);
 const native=review.plan?.steps.some(s=>s.op==='nativeEntry')===true,modeReady=native?nativeReady:!nativeEnabled;
 const button='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
 async function copy(){try{await navigator.clipboard.writeText(JSON.stringify(result,null,2));setMessage('Result copied. Export the full trace from Trading Diagnostics if needed.');}catch{setMessage('Clipboard unavailable.');}}
 return <div className="rounded border border-border p-2 space-y-2 text-xs"><button type="button" className={button} disabled={active} onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded||active}>Automated Practice test {active?'· running':expanded?'▾':'▸'}</button>
 {(expanded||active)&&<><p className="text-warning">Practice only · {accountLabel} · {contractId}. One finite run, no automatic retries. Ordinary market entries are unprotected; native scenarios use up to two linked one-contract pairs and bounded TP exits. Keep RR visible and monitor TopstepX in a separate window. Stop or flatten in TopstepX if anything is unexpected.</p>
 <label className="block">Scenario JSON<textarea aria-label="Automated scenario JSON" className="block w-full h-40 rounded border border-border bg-bg-input p-2 font-mono text-xs" disabled={active||!sourceReady} value={source} onChange={e=>onSourceChange(e.target.value)}/></label>
 {review.error?<p role="alert" className="text-warning">{review.error}</p>:<div><p>Reviewed plan: {review.plan.name}</p>{review.plan.steps.map((s,i)=><p key={i}>{i+1}. {s.op}{s.side?' · '+s.side:''}{s.exitKind?' · '+s.exitKind:''}{s.offsetTicks?' · '+s.offsetTicks+' ticks away from observed market':''}{s.stopTicks?' · SL '+s.stopTicks+' / TP '+s.targetTicks+' ticks':''}</p>)}<p>Start and finish: entire account flat, no working or suspended orders.</p></div>}
 {!modeReady&&<p className="text-warning">{native?'Enable Fixed native TP + SL and verify Auto OCO mode in the Practice ticket (MGC only; compact mode off).':'Disable native brackets for an ordinary scenario.'}</p>}
 <div className="flex gap-2 flex-wrap"><button type="button" className={button+' bg-accent text-accent-text'} disabled={!enabled||active||!review.plan||!modeReady} onClick={()=>{setMessage('');onRun(source);}}>Run once (Practice)</button><button type="button" className={button} disabled={!active} onClick={onStop}>Stop test</button><button type="button" className={button} disabled={active||!result} onClick={copy}>Copy test result</button></div>
 {result&&<div role="status" className="space-y-1"><p>{result.status} · {result.message}</p>{result.lateVerification&&<p>Late TP fill and sibling cancellation verified · {result.lateVerification.currentQuantity} remaining contracts · {result.lateVerification.workingOrders} working orders. Original run was stopped; no automatic resume.</p>}{result.steps.map(s=><p key={s.step}>{s.step}. {s.operation} · {s.status}{s.failureStage?' · '+s.failureStage:''}{s.targetPendingReason&&s.status==='stopped'?' · '+s.targetPendingReason:''}{s.totalMs!==undefined?' · '+s.totalMs+' ms total, '+s.providerMs+' ms provider, '+s.verificationMs+' ms verification, '+s.requests+' requests':''}</p>)}</div>}
 {message&&<p role="status">{message}</p>}</>}
 </div>;
}
module.exports=PracticeAutomatedScenarioPanel;
