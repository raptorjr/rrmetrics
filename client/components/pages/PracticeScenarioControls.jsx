const React=require('react');
const {useState,useEffect}=React;
const trace=require('../../utils/tradingDiagnostics');
const {parseScenario,evaluateScenario,SAMPLE}=require('../../utils/practiceScenario');
let draft=SAMPLE,session=null,last=null;
function PracticeScenarioControls(){
 const [input,setInput]=useState(draft),[attested,setAttested]=useState(false),[error,setError]=useState(''),[revision,refresh]=useState(0);
 useEffect(()=>{const timer=setInterval(()=>refresh(n=>n+1),500);return()=>clearInterval(timer);},[]);
 const button='rounded border border-border px-3 py-2 text-sm disabled:opacity-40';
 const evaluation=session?evaluateScenario(session.scenario,trace.report(),session.cursor):last?.evaluation;
 function begin(){try{
  if(session||trace.isRecording()||!attested)throw Error('Stop other recording and verify the Practice starting state first.');
  const scenario=parseScenario(input);const before=trace.report().events.at(-1)?.seq??0;
  trace.start();const marker=trace.report().events.at(-1);
  if(marker?.event!=='recording-start'||marker.seq<=before)throw Error('Could not establish a new recording.');
  session={scenario,cursor:marker.seq-1};last=null;setError('');refresh(n=>n+1);
 }catch(e){setError(e.message);}}
 function finish(){if(!session)return;const scenario=session.scenario;trace.stop();const evaluation=evaluateScenario(scenario,trace.report(),session.cursor);last={scenario,evaluation};session=null;setAttested(false);refresh(n=>n+1);}
 async function copy(){try{if(!last)return;await navigator.clipboard.writeText(JSON.stringify({schema:'rr-practice-scenario-result-v1',scenario:last.scenario,evaluation:last.evaluation},null,2));setError('Scenario result copied.');}catch{setError('Clipboard unavailable. Use the diagnostic report export.');}}
 const scenario=session?.scenario??last?.scenario;
 return <details className="border border-border rounded p-3 space-y-3"><summary className="cursor-pointer font-medium">Practice scenario runner {session?'· active':''}</summary>
 <p className="text-xs text-text-secondary">Paste a versioned JSON scenario. This is a guided recorder and evidence matcher, not an order sender. Check the exact Practice account, contract and starting book in TopstepX yourself. Perform each step individually with normal RR controls; return here to check it before the next. No automatic trades or cleanup. A match is not independent provider acceptance.</p>
 <label className="block text-sm">Scenario JSON<textarea className="block w-full h-48 rounded border border-border bg-bg-surface p-2 font-mono text-xs" value={input} disabled={!!session} onChange={e=>{draft=e.target.value;setInput(draft);}}/></label>
 {!session&&<label className="flex gap-2 text-xs"><input type="checkbox" checked={attested} onChange={e=>setAttested(e.target.checked)}/> I checked the selected Practice account is flat and order-free, and will keep the same account and contract throughout.</label>}
 <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={!!session||!attested||trace.isRecording()} onClick={begin}>Start guided scenario</button><button type="button" className={button} disabled={!session} onClick={finish}>Stop and retain result</button><button type="button" className={button} disabled={!last||!!session} onClick={copy}>Copy scenario result</button></div>
 {error&&<p role="status" className="text-xs">{error}</p>}
 {evaluation&&<div className="space-y-2 text-sm"><p role="status">{evaluation.status} · {evaluation.results.length}/{scenario.steps.length} · {evaluation.reason}</p>{session&&evaluation.status==='pending'&&evaluation.next!==null&&<p className="font-medium">Step {evaluation.next+1}: {scenario.steps[evaluation.next].instruction}</p>}{evaluation.results.map(row=><p key={row.step} className="text-xs">Step {row.step}: {row.outcome} · {row.before} → {row.after} · provider {row.providerMs} ms · ready {row.gestureToReadyMs} ms · {row.requests} requests</p>)}<p className="text-xs text-text-secondary">If stopped, do not continue the sequence. Manage exposure in TopstepX. Stop and export the diagnostic report; reload clears this local session.</p></div>}
 </details>;
}
module.exports=PracticeScenarioControls;
