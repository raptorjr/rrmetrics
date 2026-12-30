const React=require('react');
const {useState,useEffect,useSyncExternalStore}=React;
const trace=require('../../utils/tradingDiagnostics');
const {liveRequest,readLiveConnections}=require('../../utils/liveAccess');
const {typeName,rows,verdict}=require('../../utils/accountCheck');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const InfoTooltip=require('../shared/InfoTooltip');
// A phone's home-screen app has no download folder; there the share sheet
// saves or sends the file. Everywhere else it is an ordinary download.
async function deliverReport(report){
 const name='rr-problem-report.json',text=JSON.stringify(report,null,2);
 if(window.matchMedia?.('(pointer: coarse)').matches&&navigator.canShare){
  for(const type of ['application/json','text/plain']){
   const file=new File([text],type==='text/plain'?name.replace('.json','.txt'):name,{type});
   if(!navigator.canShare({files:[file]}))continue;
   try{await navigator.share({files:[file]});return 'Report ready.';}
   catch(e){if(e?.name==='AbortError')return '';break;}
  }
 }
 const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),a=document.createElement('a');
 a.href=url;a.download=name;document.body.appendChild(a);
 try{a.click();return 'Report saved.';}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
function TradingDiagnosticsControls(){
 const [status,setStatus]=useState(()=>trace.status()),[message,setMessage]=useState('');
 useEffect(()=>{const timer=setInterval(()=>setStatus(trace.status()),500);return()=>clearInterval(timer);},[]);
 const run=fn=>{fn();setStatus(trace.status());setMessage('');};
 const save=async options=>{try{setMessage(await deliverReport(trace.report(options)));}catch{setMessage('Could not save the report. Use Copy instead.');}};
 const copy=async options=>{
  try{await navigator.clipboard.writeText(JSON.stringify(trace.report(options),null,2));setMessage('Report copied.');}
  catch{setMessage('Could not copy the report. Use Save instead.');}
 };
 const button='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm min-h-[44px] disabled:opacity-40',note='text-xs text-text-secondary';
 const recorded=!status.recording&&status.recorded;
 return <div className="space-y-4" data-problem-report>
  {!status.recording&&<div className="space-y-2"><strong className="block text-sm">Something just went wrong</strong><p className={note}>Saves about the last 3 minutes. Do this before you reload RR.</p>
   <button type="button" className={button+' font-semibold'} onClick={()=>save({recent:true})}>Save what just happened</button>
   <button type="button" className="text-xs underline text-text-secondary min-h-[32px]" onClick={()=>copy({recent:true})}>Copy instead</button></div>}
  <div className="space-y-2"><strong className="block text-sm">I can make it happen again</strong>
   <p role="status" className={note}>{status.recording?'Recording · '+status.count+' events. Close this and repeat the problem, then come back and stop.':recorded?'Recording finished · '+status.count+' events'+(status.dropped?' · '+status.dropped+' left out (limit reached)':'')+'.':'Records for up to 30 minutes, including the minutes before you start.'}</p>
   {status.recording?<button type="button" className={button+' font-semibold'} onClick={()=>run(trace.stop)}>Stop recording</button>
    :<button type="button" className={button} onClick={()=>run(trace.start)}>{recorded?'Start a new recording':'Start recording'}</button>}
   {recorded&&<div className="flex gap-2"><button type="button" className={button} onClick={()=>save()}>Save recording</button><button type="button" className={button} onClick={()=>copy()}>Copy recording</button></div>}</div>
  {message&&<p role="status" className="text-sm">{message}</p>}
  <p className={note}>The report holds what RR did, with prices and quantities, but no passwords, account names or account numbers. It stays on this device until you send it.</p>
 </div>;
}
// What TopstepX reports about each account. Runs only when pressed.
function AccountCheck(){
 const [result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const check=async()=>{
  setBusy(true);setError('');
  try{
   const {connections}=await readLiveConnections();
   if(!connections.length)throw Error('No TopstepX connection with Live turned on.');
   const checked=[];
   for(const connection of connections)checked.push({...await liveRequest('account-check',null,{connectionId:connection.id}),id:connection.id,label:connection.label});
   setResult(checked);
  }catch(e){setError(e?.message||'Could not check the accounts.');}
  finally{setBusy(false);}
 };
 return <section className="space-y-3 rounded border border-border p-4" aria-labelledby="account-check" data-account-check>
  <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-1"><h2 id="account-check" className="font-semibold">Account check</h2><InfoTooltip text="Asks TopstepX what it reports about your accounts. RR needs these answers before it can trade a Combine or XFA. It only reads: no order is sent and nothing is turned on."/></div><button type="button" className="rounded border border-border px-3 py-1 text-sm min-h-[44px] disabled:opacity-40" disabled={busy} onClick={check}>{busy?'Checking…':result?'Check again':'Check accounts'}</button></div>
  {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
  {result?.map(connection=><div key={connection.id} className="space-y-2">
   <p className="text-xs text-text-secondary">{result.length>1?connection.label+' · ':''}{formatDateTimeEST(new Date(connection.checkedAt).toISOString())}</p>
   {!connection.accounts.length&&<p className="text-sm">TopstepX lists no active accounts.</p>}
   {connection.accounts.map(a=><div key={a.id} className="rounded border border-border p-3 text-sm" data-checked-account={a.id}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3"><strong className="break-all">{a.displayName}</strong><span className="text-text-secondary">{typeName(a.type)}</span></div>
    {a.displayName!==a.name&&<p className="text-xs text-text-secondary break-all">{a.name}</p>}
    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">{rows(a).map(([label,value,ok])=><div key={label}><dt className="text-xs text-text-secondary">{label}</dt><dd className={ok?'':'text-warning'}>{value}</dd></div>)}</dl>
    <p className="mt-2 text-xs text-text-secondary">{verdict(a)}</p>
   </div>)}
  </div>)}
 </section>;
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
  <p className="text-sm text-text-secondary">Each TopstepX REST check (every 30 s with Live open while the stream is healthy, otherwise every 10 s) is compared with what the live stream alone showed. Missed = the stream never delivered the change; late = it arrived after REST had shown it. Observation only.</p>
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
function TradingDiagnosticsPage(){return <div className="p-6 space-y-4 max-w-3xl"><h1 className="text-xl font-semibold">Trading Diagnostics</h1><TradingDiagnosticsControls/><AccountCheck/><StreamReliability/></div>;}
function TradingRecordingIndicator(){const recording=useSyncExternalStore(trace.subscribeRecording,trace.isRecording,trace.isRecording);return recording?<><span aria-hidden="true" className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-bg-surface pointer-events-none"/><span className="sr-only">Trading diagnostics recording active</span></>:null;}
module.exports=TradingDiagnosticsPage;
module.exports.TradingDiagnosticsControls=TradingDiagnosticsControls;
module.exports.TradingRecordingIndicator=TradingRecordingIndicator;
