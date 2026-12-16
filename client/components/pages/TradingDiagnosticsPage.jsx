const React=require('react');
const {useState,useEffect,useSyncExternalStore}=React;
const trace=require('../../utils/tradingDiagnostics');
const PracticeScenarioControls=require('./PracticeScenarioControls');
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
 return <div className="space-y-4"><p className="text-sm text-text-secondary">Start recording, close this panel or return to Live, perform your normal operations, then return here to stop and export one chronological report. Recent history is included automatically.</p><div role="status" className="text-sm">{status.recording?'Recording':'Not recording'} · {status.count} events{status.dropped?' · '+status.dropped+' events omitted (recording limit)':''}</div><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={status.recording} onClick={()=>run(trace.start)}>Start recording</button><button type="button" className={button} disabled={!status.recording} onClick={()=>run(trace.stop)}>Stop recording</button><button type="button" className={button} onClick={copy}>Copy diagnostic report</button><button type="button" className={button} onClick={save}>Save report</button></div>{message&&<p role="status" className="text-sm">{message}</p>}<p className="text-xs text-text-secondary">Local to this browser tab. No additional provider calls. Up to 10,000 events or 30 minutes per recording, with a bounded recent-history buffer. No passwords, tokens, account IDs or raw payloads. Includes operational market prices and timings; review before sharing. Reloading the page clears the recording.</p><p className="text-xs text-text-secondary">For a single-button automated test, use Automated Practice test in the connected Live Practice order panel. The guided recorder below remains available for manual diagnostics.</p><PracticeScenarioControls/></div>;
}
function TradingDiagnosticsPage(){return <div className="p-6 space-y-4 max-w-3xl"><h1 className="text-xl font-semibold">Trading Diagnostics</h1><TradingDiagnosticsControls/></div>;}
function TradingRecordingIndicator(){const recording=useSyncExternalStore(trace.subscribeRecording,trace.isRecording,trace.isRecording);return recording?<><span aria-hidden="true" className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-bg-surface pointer-events-none"/><span className="sr-only">Trading diagnostics recording active</span></>:null;}
module.exports=TradingDiagnosticsPage;
module.exports.TradingDiagnosticsControls=TradingDiagnosticsControls;
module.exports.TradingRecordingIndicator=TradingRecordingIndicator;
