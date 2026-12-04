const React=require('react');
const {useState,useRef,useEffect}=React;
const {secureOrigin,reportText,runDiagnostics,STEPS}=require('../../utils/liveDiagnostics');
const button='px-4 py-2 rounded-lg text-sm font-medium border border-border text-text-primary bg-bg-input hover:border-accent disabled:opacity-50';
const field='w-full min-w-0 px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm';
function Diagnostics(){
 const [symbol,setSymbol]=useState('MNQ'),[live,setLive]=useState(false),[busy,setBusy]=useState(false);
 const [rows,setRows]=useState(()=>STEPS.map(label=>({label,status:'Not run'})));
 const [report,setReport]=useState(''),[copyStatus,setCopyStatus]=useState('');
 const keyRef=useRef(null),userRef=useRef(null),runRef=useRef(null),reportRef=useRef(null);
 const secure=secureOrigin(window.location,window.isSecureContext);
 useEffect(()=>()=>{runRef.current?.abort();runRef.current=null;if(keyRef.current)keyRef.current.value='';},[]);
 async function run(probeOnly=false){
  if(runRef.current)return;
  if(!probeOnly&&(!secure||!userRef.current?.value.trim()||!keyRef.current?.value.trim()))return;
  const controller=new AbortController();runRef.current=controller;setBusy(true);setReport('');setCopyStatus('');
  setRows(STEPS.map(label=>({label,status:'Not run'})));
  const environment={secure,mobile:/iPhone|iPad|Android/i.test(navigator.userAgent),symbol,live};
  const username=probeOnly?'':userRef.current.value.trim(),apiKey=probeOnly?'':keyRef.current.value.trim();
  if(keyRef.current)keyRef.current.value='';
  let latest=[];
  try{
   latest=await runDiagnostics({username,apiKey,symbol,live,secure:secure&&!probeOnly,signal:controller.signal,onUpdate:next=>{latest=next;if(runRef.current===controller)setRows(next);}});
  }catch{latest=[...latest,{label:'Diagnostic runner',status:'Failed',detail:'Unexpected failure (details withheld)'}];}
  finally{if(runRef.current===controller){setRows(latest);setReport(reportText(latest,environment));setBusy(false);runRef.current=null;}}
 }
 const copy=async()=>{
  try{await navigator.clipboard.writeText(report);setCopyStatus('Copied');}
  catch{reportRef.current?.focus();reportRef.current?.select();setCopyStatus('Report selected. Copy it using your browser.');}
 };
 return <div className="space-y-4 max-w-4xl mx-auto">
  <section className="rounded-xl border border-border bg-bg-surface p-4 space-y-3">
   <div className="flex flex-wrap gap-2 items-center justify-between"><h2 className="font-semibold text-text-primary">TopstepX / ProjectX</h2><span className="text-xs text-text-secondary border border-border rounded-full px-2 py-1">Read-only diagnostics</span></div>
   <p className="text-sm text-text-secondary">Tests run directly from this device. No order placement, modification or cancellation is implemented. Existing journal imports are unaffected.</p>
   {!secure&&<div role="alert" className="rounded-lg border border-border p-3 text-sm text-text-primary">This page is not served over HTTPS or localhost. Credential tests are disabled. Use a trusted HTTPS connection or a localhost SSH tunnel. The empty REST probe is available now.</div>}
   <form onSubmit={e=>{e.preventDefault();run();}} className="space-y-3" autoComplete="off">
    <div className="grid gap-3 sm:grid-cols-2">
     <label className="text-sm text-text-secondary">Topstep username<input ref={userRef} className={field+' mt-1'} disabled={!secure||busy} autoComplete="off" autoCapitalize="none" spellCheck={false} required/></label>
     <label className="text-sm text-text-secondary">API key<input ref={keyRef} type="password" className={field+' mt-1'} disabled={!secure||busy} autoComplete="off" spellCheck={false} required/></label>
    </div>
    <p className="text-xs text-text-secondary">Paste your existing or a dedicated diagnostic key from <a className="text-accent underline" href="https://topstepx.com/settings?tab=api" target="_blank" rel="noopener noreferrer">TopstepX API settings</a>. RR does not reveal the journal's stored key, save this key, or send it to Babylon. It is cleared when the test starts.</p>
    <div className="grid gap-3 sm:grid-cols-2">
     <label className="text-sm text-text-secondary">Instrument<select className={field+' mt-1'} value={symbol} disabled={busy} onChange={e=>setSymbol(e.target.value)}>{['MNQ','MGC','ES'].map(v=><option key={v}>{v}</option>)}</select></label>
     <label className="text-sm text-text-secondary">Market-data entitlement<select className={field+' mt-1'} value={live?'live':'sim'} disabled={busy} onChange={e=>setLive(e.target.value==='live')}><option value="sim">Simulated (live: false)</option><option value="live">Live (live: true)</option></select></label>
    </div>
    <div className="flex flex-wrap gap-2">
     <button type="submit" className="px-4 py-2 bg-accent text-accent-text rounded-lg text-sm font-semibold disabled:opacity-50" disabled={!secure||busy}>Run diagnostics</button>
     <button type="button" className={button} disabled={busy} onClick={()=>run(true)}>Test REST without credentials</button>
     {busy&&<button type="button" className={button} onClick={()=>runRef.current?.abort()}>Cancel</button>}
    </div>
   </form>
  </section>
  <section className="rounded-xl border border-border bg-bg-surface p-4 space-y-2">
   <h2 className="font-semibold text-text-primary">Results</h2>
   <div aria-live="polite">
    {rows.map(r=><div key={r.label} className="py-2 border-b border-border last:border-b-0"><div className="flex items-start justify-between gap-2 text-sm"><span className="text-text-primary">{r.label}</span><span className={'shrink-0 '+(r.status==='Passed'?'text-positive':r.status==='Failed'?'text-negative':'text-text-secondary')}>{r.status}</span></div>{r.detail&&<p className="text-xs text-text-secondary mt-1">{r.detail}{Number.isFinite(r.ms)?' · '+r.ms+' ms':''}</p>}</div>)}
   </div>
  </section>
  {!!report&&<section className="rounded-xl border border-border bg-bg-surface p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-text-primary">Shareable diagnostic report</h2><button className={button} type="button" onClick={copy}>Copy report</button></div><p className="text-xs text-text-secondary">Contains only test statuses, timings and sanitized summaries. No API keys, tokens, account names, identifiers, balances or raw messages.</p><textarea ref={reportRef} readOnly value={report} rows={13} className={field+' font-mono resize-y'} aria-label="Diagnostic report"/>{copyStatus&&<p role="status" className="text-xs text-text-secondary">{copyStatus}</p>}</section>}
 </div>;
}
const LiveChartWorkspace=require('./LiveChartWorkspace');
const LiveAccountMirror=require('./LiveAccountMirror');
function LivePage({visible=true}){
 const [tab,setTab]=useState('mirror'),[feedActive,setFeedActive]=useState(false),[mirrorActive,setMirrorActive]=useState(false);
 return <div className="space-y-3 min-w-0"><header className="flex flex-wrap items-center justify-between gap-2 pl-12 lg:pl-0"><h1 className="text-2xl font-bold text-text-primary">Live</h1><div className="flex gap-1" role="group" aria-label="Live workspace">{[['mirror','Account mirror'],['chart','Experimental charts'],['diagnostics','Diagnostics']].map(([id,label])=><button type="button" key={id} disabled={(mirrorActive&&id!=='mirror')||(feedActive&&id==='mirror')} onClick={()=>setTab(id)} aria-pressed={tab===id} className={'px-3 py-2 rounded-lg border border-border text-sm '+(tab===id?'bg-accent text-accent-text':'bg-bg-surface text-text-secondary')}>{label}</button>)}</div></header><LiveAccountMirror visible={visible&&tab==='mirror'} onActivity={setMirrorActive}/><LiveChartWorkspace visible={visible&&tab==='chart'} onFeedActivity={setFeedActive}/>{visible&&tab==='diagnostics'&&(feedActive?<section className="rounded-xl border border-border bg-bg-surface p-4 text-sm text-text-secondary">The Live feed is still connected. To avoid a second provider login, disconnect the feed from Workspace before running diagnostics. <button type="button" className="text-accent underline" onClick={()=>setTab('chart')}>Return to workspace</button></section>:<Diagnostics/>)}</div>;
}
module.exports=LivePage;
