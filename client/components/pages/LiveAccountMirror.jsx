const React=require('react');
const {useState,useRef,useEffect}=React;
const {liveRequest}=require('../../utils/liveAccess');
const {secureOrigin}=require('../../utils/liveDiagnostics');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const LiveMirrorWorkspace=require('./LiveMirrorWorkspace');
const {mergeMirrorSnapshot}=require('../../utils/liveMirrorView');
const {updateAdvisory}=require('../../utils/liveMirrorAdvisory');
const field='rounded-md border border-border bg-bg-input px-3 py-2 text-sm text-text-primary min-w-0';
const button='rounded-md border border-border px-3 py-2 text-sm disabled:opacity-40';
function LiveAccountMirror({visible,onActivity}){
 const secure=secureOrigin(window.location,window.isSecureContext);
 const access=useRef(''),input=useRef(null),session=useRef(null),unlockingRef=useRef(null);
 const [connections,setConnections]=useState(null),[connectionId,setConnectionId]=useState(''),[selected,setSelected]=useState(''),[active,setActive]=useState(false),[busy,setBusy]=useState(false),[unlocking,setUnlocking]=useState(false),[snapshot,setSnapshot]=useState(null),[error,setError]=useState(''),[status,setStatus]=useState('Stopped');
 const [advisories,setAdvisories]=useState({});
 const [snapshotStale,setSnapshotStale]=useState(false),[retryAt,setRetryAt]=useState(null);
 const [monitorEditing,setMonitorEditing]=useState(false),[monitorDraft,setMonitorDraft]=useState(null),[savingMonitor,setSavingMonitor]=useState(false);
 useEffect(()=>{onActivity(active);},[active,onActivity]);
 const stop=()=>{const s=session.current;session.current=null;if(s){clearTimeout(s.timer);s.controller.abort();}setActive(false);setBusy(false);setStatus('Stopped');setSnapshot(null);setSnapshotStale(false);setRetryAt(null);setSelected('');setAdvisories({});setMonitorEditing(false);};
 const lock=()=>{stop();unlockingRef.current?.abort();unlockingRef.current=null;access.current='';setConnections(null);setConnectionId('');setUnlocking(false);setError('');};
 useEffect(()=>()=>{const s=session.current;if(s){clearTimeout(s.timer);s.controller.abort();}session.current=null;unlockingRef.current?.abort();access.current='';},[]);
 const unlock=async e=>{
  e.preventDefault();if(!secure||unlockingRef.current)return;
  const key=input.current?.value.trim()||'';if(input.current)input.current.value='';
  const c=new AbortController();unlockingRef.current=c;setUnlocking(true);setError('');
  try{const r=await liveRequest('connections',key,{},c.signal);if(unlockingRef.current!==c)return;access.current=key;setConnections(r.connections);setConnectionId(r.connections[0]?.id||'');}
  catch(e){if(unlockingRef.current===c)setError(e.message);}
  finally{if(unlockingRef.current===c){unlockingRef.current=null;setUnlocking(false);}}
 };
 function schedule(s,at){
  if(session.current!==s)return;
  clearTimeout(s.timer);s.next=at;s.timer=setTimeout(()=>void poll(s),Math.max(0,at-Date.now()));
 }
 function invalidate(s){
  if(session.current!==s)return;
  s.dirty=true;if(!s.running)schedule(s,Math.max(Date.now(),s.earliest));
 }
 const poll=async s=>{
  if(session.current!==s||s.running)return;
  clearTimeout(s.timer);s.running=true;s.dirty=false;setBusy(true);setStatus('Refreshing');
  let delay=30_000;
  try{
   const data=await liveRequest('mirror',access.current,{connectionId:s.id},s.controller.signal);
   if(session.current!==s)return;
   setSnapshot(old=>mergeMirrorSnapshot(old,data));setSnapshotStale(false);setRetryAt(null);setAdvisories(old=>Object.fromEntries(Object.entries(old).filter(([id])=>data.accounts.some(a=>String(a.id)===id&&a.monitored!==false))));setSelected(old=>data.accounts.some(a=>String(a.id)===old&&a.monitored!==false)?old:'');setError('');setStatus(data.snapshots.some(a=>a.error)?'Some accounts unavailable':'Monitoring');
   delay=data.nextPollMs+250;s.earliest=Date.now()+Math.max(3000,data.minPollMs??data.nextPollMs)+250;
  }catch(e){
   if(session.current!==s)return;
   setError(e.message);setSnapshotStale(true);setStatus('Unavailable');
   if(e.status!==429)setSnapshot(null);
   if([401,403,404].includes(e.status)){stop();setStatus('Stopped — read access unavailable');if(e.status===403){access.current='';setConnections(null);}return;}
   if(e.status===429){delay=(e.retryAfterMs??60000)+500;setStatus(e.code==='mirror_busy'||e.code==='mirror_cooldown'?'Waiting for RR refresh':'Rate limited — automatic backoff');setRetryAt(Date.now()+delay);}else setRetryAt(null);
   s.earliest=Date.now()+delay;
  }finally{
   s.running=false;
   if(session.current===s){setBusy(false);schedule(s,s.dirty?Math.max(Date.now(),s.earliest):Date.now()+delay);}
  }
 };
 const start=()=>{
  if(session.current||!secure||!access.current||!connectionId)return;
  const s={id:connectionId,controller:new AbortController(),timer:null,running:false,next:0,earliest:0,dirty:false};session.current=s;setActive(true);setError('');setSnapshot(null);setSnapshotStale(false);setRetryAt(null);setSelected('');setAdvisories({});void poll(s);
 };
 // Monitoring lives outside the visible tree and remains active on navigation.
 if(!visible)return null;
 const accounts=snapshot?.accounts??[];
 const money=(n,currency)=>Number.isFinite(n)?n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})+' '+currency:'—';
 const refresh=()=>{const s=session.current;if(s&&!s.running)invalidate(s);};
 const saveMonitor=async()=>{const s=session.current;if(!s||savingMonitor)return;setSavingMonitor(true);try{await liveRequest('mirror-settings',access.current,{connectionId:s.id,accountIds:monitorDraft},s.controller.signal);if(session.current===s){setMonitorEditing(false);invalidate(s);}}catch(e){if(session.current===s)setError(e.message);}finally{setSavingMonitor(false);}};
 return <div className="space-y-3">
  <section className="rounded-xl border border-border bg-bg-surface p-3 space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">Topstep account mirror</h2><span className="text-xs text-text-secondary">Read-only · REST polling · no market data</span></div>
   <p className="text-xs text-text-secondary">Uses the journal's existing session on Babylon. It never requests a new Topstep login, renews a token or sends orders. Monitor settings are independent of journal import selection. User streaming is disabled because it interfered with TopstepX login during live testing.</p>
   {!secure&&<p role="alert" className="text-sm text-warning">Use the existing trusted HTTPS or localhost tunnel to unlock Live access.</p>}
   {!connections?<form className="flex flex-wrap items-end gap-2" onSubmit={unlock}><label className="text-xs text-text-secondary flex-1 min-w-[180px]">RR Live access key<input ref={input} type="password" autoComplete="off" disabled={!secure||unlocking} required className={field+' w-full mt-1'}/></label><button className={button} disabled={!secure||unlocking}>{unlocking?'Unlocking…':'Unlock'}</button></form>:<div className="flex flex-wrap gap-2 items-end"><label className="text-xs text-text-secondary">Provider<select className={field+' block mt-1'} value={connectionId} disabled={active} onChange={e=>{setConnectionId(e.target.value);setSnapshot(null);setSelected('');setError('');}}>{connections.length?connections.map(c=><option key={c.id} value={c.id}>{c.label}</option>):<option value="">No configured Topstep provider</option>}</select></label>{active?<button className={button} onClick={stop}>Stop monitoring</button>:<button className={button+' bg-accent text-accent-text'} disabled={!connectionId} onClick={start}>Start monitoring</button>}<button className={button} onClick={lock}>Lock</button></div>}
   <div className="flex flex-wrap items-center gap-3 text-xs"><span role="status">{status}</span>{active&&<span className="text-text-secondary">REST only</span>}{snapshot&&<span className="text-text-secondary">Balances received {formatDateTimeEST(snapshot.accountReceivedAt)} · refresh every ~{Math.round(snapshot.nextPollMs/1000)} s plus request time</span>}{active&&<button className="underline disabled:opacity-40 ml-auto" disabled={busy} onClick={refresh} title="Refresh is bounded by the current polling interval">Refresh when ready</button>}</div>
   {error&&<p role="status" className={'text-sm '+(retryAt?'text-warning':'text-negative')}>{error}{retryAt?' Next automatic retry: '+formatDateTimeEST(retryAt)+'.':''}</p>}
   {snapshot&&snapshotStale&&<p role="alert" className="text-xs text-warning">Last received data only — balances, positions, orders and execution history may have changed. Risk evaluation is paused until a fresh snapshot arrives.</p>}
  </section>
  {snapshot&&<section className="rounded-xl border border-border bg-bg-surface p-3 space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-sm">Accounts ({accounts.filter(a=>a.monitored!==false).length} monitored / {accounts.length} available)</h3><span className="text-xs text-text-secondary">Balances only · live equity / unrealized P/L unavailable</span></div>
   {!!accounts.length&&<div className="space-y-2"><button className={button} disabled={savingMonitor} onClick={()=>{setMonitorDraft(snapshot.monitorIds??null);setMonitorEditing(v=>!v);}}>Configure monitored accounts</button>{monitorEditing&&<div className="rounded border border-border p-3 space-y-2 text-sm"><label className="flex gap-2 items-center"><input type="checkbox" checked={monitorDraft===null} onChange={e=>setMonitorDraft(e.target.checked?null:accounts.map(a=>a.id))}/>Automatically monitor all visible active accounts</label>{monitorDraft!==null&&accounts.map(a=><label key={a.id} className="flex items-center gap-2"><input type="checkbox" checked={monitorDraft.includes(a.id)} onChange={e=>setMonitorDraft(old=>e.target.checked?[...old,a.id]:old.filter(id=>id!==a.id))}/>{a.displayName??a.name}</label>)}<button className={button} disabled={savingMonitor} onClick={saveMonitor}>{savingMonitor?'Saving…':'Save monitor settings'}</button></div>}</div>}
   {!accounts.length?<p className="text-sm text-text-secondary">No visible active accounts returned by the provider.</p>:<div className="overflow-auto"><table className="text-sm text-left whitespace-nowrap w-full"><thead className="text-xs text-text-secondary"><tr><th className="py-2">Account</th><th>Balance</th><th>Positions</th><th>Working orders</th><th>Snapshot</th></tr></thead><tbody>{accounts.map(a=>{const s=snapshot.snapshots.find(s=>s.accountId===a.id);return <tr key={a.id} className={'border-t border-border '+(selected===String(a.id)?'bg-bg-input':'')}><td className="py-2 pr-3"><button className="text-accent underline text-left disabled:opacity-50" disabled={a.monitored===false} onClick={()=>setSelected(String(a.id))}>{a.displayName??a.name}</button><div className="text-xs text-text-secondary">{a.name!==(a.displayName??a.name)?a.name+' · ':''}{a.journalSelected?'Journal import enabled':'Not selected for journal import'}</div></td><td className="pr-3">{money(a.balance,a.currencyCode)}</td><td>{s?.positions?.length??'—'}</td><td>{s?.orders?.length??'—'}</td><td className="text-xs">{a.monitored===false?'Not monitored':s?.error?'Unavailable':s?.receivedAt?formatDateTimeEST(s.receivedAt):'—'}</td></tr>;})}</tbody></table></div>}
   <p className="text-xs text-text-secondary">Select an account to focus the workspace; monitoring of other accounts continues.</p>
  </section>}
  {snapshot&&<LiveMirrorWorkspace snapshot={snapshot} selected={selected} setSelected={setSelected} group={connections?.find(c=>c.id===connectionId)?.label??'Topstep'} refresh={refresh} busy={busy} stale={snapshotStale} advisories={advisories} onAdvisory={(id,action)=>setAdvisories(old=>({...old,[id]:updateAdvisory(old[id],action)}))}/>}
 </div>;
}
module.exports=LiveAccountMirror;
