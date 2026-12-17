const React=require('react');
const {useState,useEffect,useSyncExternalStore}=React;
const trace=require('../../utils/tradingDiagnostics');
const {FRAMES}=require('../../utils/relayProbe');
const {runRelayComparison}=require('../../utils/relayComparison');
function CommunicationProbe(){
 const [running,setRunning]=useState(false),[count,setCount]=useState(0),[phase,setPhase]=useState('SSE'),[report,setReport]=useState(null),[message,setMessage]=useState('');const active=React.useRef(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 async function start(){
  if(active.current)return;
  const controller=new AbortController();active.current=controller;setRunning(true);setCount(0);setPhase('SSE');setReport(null);setMessage('');
  const result=await runRelayComparison({signal:controller.signal,onFrame:(name,n)=>{if(active.current===controller){setPhase(name);setCount(Math.min(n,FRAMES));}}});
  if(active.current!==controller)return;
  active.current=null;setReport(result);setRunning(false);
 }
 async function copy(){try{await navigator.clipboard.writeText(JSON.stringify(report,null,2));setMessage('Communication report copied.');}catch{setMessage('Clipboard unavailable. Use Save report.');}}
 function save(){const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='rr-communication-probe.json';document.body.appendChild(a);try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}}
 const button='rounded border border-border px-3 py-2 text-sm disabled:opacity-40';
 return <section className="space-y-2 border-t border-border pt-4"><h2 className="font-semibold">Communication test</h2><p className="text-sm text-text-secondary">Compare SSE and WebSocket with identical synthetic bursts and local request-response samples (about 25 seconds). Keep this page visible. No provider requests or trading actions.</p><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={running} onClick={start}>Run communication test</button>{running&&<button type="button" className={button} onClick={()=>active.current?.abort()}>Cancel test</button>}{report&&<><button type="button" className={button} onClick={copy}>Copy communication report</button><button type="button" className={button} onClick={save}>Save communication report</button></>}</div>{running&&<p role="status" className="text-sm">{phase} · {count} / {FRAMES} samples</p>}{report&&<p role="status" className="text-sm">{report.complete?'Completed':report.status==='cancelled'?'Cancelled':'Incomplete'} · SSE {report.sse.frames.length} frames ({report.sse.status}) · WebSocket {report.websocket.frames.length} frames ({report.websocket.status})</p>}{message&&<p role="status" className="text-sm">{message}</p>}</section>;
}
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
 return <div className="space-y-4"><p className="text-sm text-text-secondary">Start recording, close this panel or return to Live, perform your normal operations, then return here to stop and export one chronological report. Recent history is included automatically.</p><div role="status" className="text-sm">{status.recording?'Recording':'Not recording'} · {status.count} events{status.dropped?' · '+status.dropped+' events omitted (recording limit)':''}</div><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={status.recording} onClick={()=>run(trace.start)}>Start recording</button><button type="button" className={button} disabled={!status.recording} onClick={()=>run(trace.stop)}>Stop recording</button><button type="button" className={button} onClick={copy}>Copy diagnostic report</button><button type="button" className={button} onClick={save}>Save report</button></div>{message&&<p role="status" className="text-sm">{message}</p>}<p className="text-xs text-text-secondary">Local to this browser tab. No additional provider calls. Up to 10,000 events or 30 minutes per recording, with a bounded recent-history buffer. No passwords, tokens, account IDs or raw payloads. Includes operational market prices and timings; review before sharing. Reloading the page clears the recording.</p><p className="text-xs text-text-secondary">For a single-button automated test, use Automated Practice test in the connected Live Practice order panel.</p><CommunicationProbe/></div>;
}
function TradingDiagnosticsPage(){return <div className="p-6 space-y-4 max-w-3xl"><h1 className="text-xl font-semibold">Trading Diagnostics</h1><TradingDiagnosticsControls/></div>;}
function TradingRecordingIndicator(){const recording=useSyncExternalStore(trace.subscribeRecording,trace.isRecording,trace.isRecording);return recording?<><span aria-hidden="true" className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-bg-surface pointer-events-none"/><span className="sr-only">Trading diagnostics recording active</span></>:null;}
module.exports=TradingDiagnosticsPage;
module.exports.TradingDiagnosticsControls=TradingDiagnosticsControls;
module.exports.TradingRecordingIndicator=TradingRecordingIndicator;
