const React=require('react');
const {useState,useMemo}=React;
const {parseAutomatedScenario,SAMPLE}=require('../../utils/practiceAutomatedScenario');
function PracticeAutomatedScenarioPanel({accountLabel,contractId,enabled,active,result,onRun,onStop}){
 const [expanded,setExpanded]=useState(false),[source,setSource]=useState(SAMPLE),[message,setMessage]=useState('');
 const review=useMemo(()=>{try{return {plan:parseAutomatedScenario(source)};}catch(e){return {error:e.message};}},[source]);
 const button='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
 async function copy(){try{await navigator.clipboard.writeText(JSON.stringify(result,null,2));setMessage('Result copied. Export the full trace from Trading Diagnostics if needed.');}catch{setMessage('Clipboard unavailable.');}}
 return <div className="rounded border border-border p-2 space-y-2 text-xs"><button type="button" className={button} disabled={active} onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded||active}>Automated Practice test {active?'· running':expanded?'▾':'▸'}</button>
 {(expanded||active)&&<><p className="text-warning">Practice only · {accountLabel} · {contractId}. One contract maximum, one finite run, no automatic retries. Market entries are unprotected. Keep RR visible and monitor TopstepX in a separate window. Stop or flatten in TopstepX if anything is unexpected.</p>
 <label className="block">Scenario JSON<textarea aria-label="Automated scenario JSON" className="block w-full h-40 rounded border border-border bg-bg-input p-2 font-mono text-xs" disabled={active} value={source} onChange={e=>setSource(e.target.value)}/></label>
 {review.error?<p role="alert" className="text-warning">{review.error}</p>:<div><p>Reviewed plan: {review.plan.name}</p>{review.plan.steps.map((s,i)=><p key={i}>{i+1}. {s.op}{s.side?' · '+s.side:''}{s.offsetTicks?' · '+s.offsetTicks+' ticks away from observed market':''}</p>)}<p>Start and finish: entire account flat, no working or suspended orders.</p></div>}
 <div className="flex gap-2 flex-wrap"><button type="button" className={button+' bg-accent text-accent-text'} disabled={!enabled||active||!review.plan} onClick={()=>{setMessage('');onRun(source);}}>Run once (Practice)</button><button type="button" className={button} disabled={!active} onClick={onStop}>Stop test</button><button type="button" className={button} disabled={active||!result} onClick={copy}>Copy test result</button></div>
 {result&&<div role="status" className="space-y-1"><p>{result.status} · {result.message}</p>{result.steps.map(s=><p key={s.step}>{s.step}. {s.operation} · {s.status}{s.totalMs!==undefined?' · '+s.totalMs+' ms total, '+s.providerMs+' ms provider, '+s.verificationMs+' ms verification, '+s.requests+' requests':''}</p>)}</div>}
 {message&&<p role="status">{message}</p>}</>}
 </div>;
}
module.exports=PracticeAutomatedScenarioPanel;
