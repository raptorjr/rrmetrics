const React=require('react');
const {useState,useEffect,useSyncExternalStore}=React;
const trace=require('../../utils/tradingDiagnostics');
const {liveRequest}=require('../../utils/liveAccess');
function TradingDiagnosticsControls(){
 const [status,setStatus]=useState(()=>trace.status()),[message,setMessage]=useState('');
 useEffect(()=>{const timer=setInterval(()=>setStatus(trace.status()),500);return()=>clearInterval(timer);},[]);
 const run=fn=>{fn();setStatus(trace.status());setMessage('');};
 async function copy(){
  try{await navigator.clipboard.writeText(JSON.stringify(trace.report(),null,2));setMessage('Diagnostic report copied.');}
  catch{setMessage('Clipboard unavailable. Use Save report instead.');}
 }
 function save(){try{const url=URL.createObjectURL(new Blob([JSON.stringify(trace.report(),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='rr-trading-diagnostics.json';document.body.appendChild(a);try{a.click();setMessage('Report download requested.');}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch{setMessage('Could not save report. Use Copy diagnostic report instead.');}}
 const button='rounded border border-border px-3 py-2 text-sm disabled:opacity-40';
 return <div className="space-y-4"><p className="text-sm text-text-secondary">Start recording, close this panel or return to Live, perform your normal operations, then return here to stop and export one chronological report. Recent history is included automatically.</p><div role="status" className="text-sm">{status.recording?'Recording':'Not recording'} · {status.count} events{status.dropped?' · '+status.dropped+' events omitted (recording limit)':''}</div><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={status.recording} onClick={()=>run(trace.start)}>Start recording</button><button type="button" className={button} disabled={!status.recording} onClick={()=>run(trace.stop)}>Stop recording</button><button type="button" className={button} onClick={copy}>Copy diagnostic report</button><button type="button" className={button} onClick={save}>Save report</button></div>{message&&<p role="status" className="text-sm">{message}</p>}<p className="text-xs text-text-secondary">Local to this browser tab. No additional provider calls. Up to 10,000 events or 30 minutes per recording, with a bounded recent-history buffer. No passwords, tokens, account IDs or raw payloads. Includes operational market prices and timings; review before sharing. Reloading the page clears the recording.</p><p className="text-xs text-text-secondary">For a single-button automated test, use Automated Practice test in the connected Live Practice order panel.</p></div>;
}
const KIND_LABELS={'order-missing':'Order the stream never sent','order-stale':'Order shown with older state','order-extra':'Order the stream still showed','position-missing':'Position the stream never sent','position-stale':'Position shown with older state','position-extra':'Position the stream still showed','trade-missing':'Fill the stream never sent'};
const seconds=ms=>ms==null?'–':(ms/1000).toFixed(ms<10000?1:0)+' s';
// Read-only reliability measurement: every REST check compared with what the
// User Hub stream alone showed. Collects evidence; changes no trading behaviour.
function StreamReliability(){
 const [data,setData]=useState(null),[error,setError]=useState('');
 const load=()=>{setError('');liveRequest('stream-shadow',null,{}).then(setData,e=>setError(e?.message||'Could not load stream reliability.'));};
 useEffect(load,[]);
 const t=data?.total,kinds=t?Object.entries(t.byKind??{}).filter(([,v])=>v.late||v.missed):[];
 return <section className="space-y-2 rounded border border-border p-4" aria-labelledby="stream-reliability">
  <div className="flex items-center justify-between"><h2 id="stream-reliability" className="font-semibold">Live stream reliability</h2><button type="button" className="rounded border border-border px-3 py-1 text-sm" onClick={load}>Refresh</button></div>
  <p className="text-sm text-text-secondary">Each Topstep REST check (every 10 s with Live open) is compared with what the live stream alone showed. Missed = the stream never delivered the change; late = it arrived after REST had shown it. Observation only.</p>
  {error&&<p role="alert" className="text-sm text-red-500">{error}</p>}
  {t&&<><dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
   <div><dt className="text-text-secondary">Checks</dt><dd>{t.checks.toLocaleString()}</dd></div>
   <div><dt className="text-text-secondary">Stream events</dt><dd>{t.events.toLocaleString()}</dd></div>
   <div><dt className="text-text-secondary">Missed</dt><dd>{t.missed}</dd></div>
   <div><dt className="text-text-secondary">Late</dt><dd>{t.late}</dd></div>
   <div><dt className="text-text-secondary">Orders compared</dt><dd>{t.orders.toLocaleString()}</dd></div>
   <div><dt className="text-text-secondary">Positions compared</dt><dd>{t.positions.toLocaleString()}</dd></div>
   <div><dt className="text-text-secondary">Fills compared</dt><dd>{t.trades.toLocaleString()}</dd></div>
   <div><dt className="text-text-secondary">Since</dt><dd>{data.since}</dd></div>
  </dl>
  {t.missed>0&&<p className="text-sm">Missed changes were already this old when REST caught them: under 5 s {t.missedAge.under5s} · 5–15 s {t.missedAge.under15s} · 15–30 s {t.missedAge.under30s} · over 30 s {t.missedAge.over30s} · no timestamp {t.missedAge.untimed}</p>}
  {kinds.length>0&&<ul className="text-sm list-disc pl-5">{kinds.map(([k,v])=><li key={k}>{KIND_LABELS[k]??k}: {v.missed} missed, {v.late} late</li>)}</ul>}
  {data.findings.length>0&&<details className="text-sm"><summary className="cursor-pointer">Recent findings ({data.findings.length})</summary><ul className="mt-2 space-y-1">{data.findings.map((f,i)=><li key={i}>{new Date(f.detectedAt).toLocaleString()} · {f.outcome} · {KIND_LABELS[f.kind]??f.kind} · age {seconds(f.ageMs)}{f.delayMs!=null?' · arrived '+seconds(f.delayMs)+' late':''}</li>)}</ul></details>}
  {t.checks===0&&<p className="text-sm text-text-secondary">No checks yet. Data is collected while Live is open with the User stream connected.</p>}
  </>}
 </section>;
}
function TradingDiagnosticsPage(){return <div className="p-6 space-y-4 max-w-3xl"><h1 className="text-xl font-semibold">Trading Diagnostics</h1><TradingDiagnosticsControls/><StreamReliability/></div>;}
function TradingRecordingIndicator(){const recording=useSyncExternalStore(trace.subscribeRecording,trace.isRecording,trace.isRecording);return recording?<><span aria-hidden="true" className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-bg-surface pointer-events-none"/><span className="sr-only">Trading diagnostics recording active</span></>:null;}
module.exports=TradingDiagnosticsPage;
module.exports.TradingDiagnosticsControls=TradingDiagnosticsControls;
module.exports.TradingRecordingIndicator=TradingRecordingIndicator;
