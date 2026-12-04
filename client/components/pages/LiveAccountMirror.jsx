const React=require('react');
const {useState,useRef,useEffect}=React;
const {liveRequest}=require('../../utils/liveAccess');
const {secureOrigin}=require('../../utils/liveDiagnostics');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const LiveAccountOverview=require('./LiveAccountOverview');
const field='rounded-md border border-border bg-bg-input px-3 py-2 text-sm text-text-primary min-w-0';
const button='rounded-md border border-border px-3 py-2 text-sm disabled:opacity-40';
function LiveAccountMirror({visible,onActivity}){
 const secure=secureOrigin(window.location,window.isSecureContext);
 const access=useRef(''),input=useRef(null),session=useRef(null),unlockingRef=useRef(null);
 const [connections,setConnections]=useState(null),[connectionId,setConnectionId]=useState(''),[selected,setSelected]=useState(''),[active,setActive]=useState(false),[busy,setBusy]=useState(false),[unlocking,setUnlocking]=useState(false),[snapshot,setSnapshot]=useState(null),[error,setError]=useState(''),[status,setStatus]=useState('Stopped');
 useEffect(()=>{onActivity(active);},[active,onActivity]);
 const stop=()=>{const s=session.current;session.current=null;if(s){clearTimeout(s.timer);s.controller.abort();}setActive(false);setBusy(false);setStatus('Stopped');setSnapshot(null);setSelected('');};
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
 const poll=async s=>{
  if(session.current!==s||s.running)return;
  clearTimeout(s.timer);s.running=true;setBusy(true);setStatus('Refreshing');
  let delay=30_000;
  try{
   const data=await liveRequest('mirror',access.current,{connectionId:s.id},s.controller.signal);
   if(session.current!==s)return;
   setSnapshot(data);setSelected(old=>data.accounts.some(a=>String(a.id)===old)?old:'');setError('');setStatus(data.snapshots.some(a=>a.error)?'Some accounts unavailable':'Monitoring');
   delay=data.nextPollMs+250;
  }catch(e){
   if(session.current!==s)return;
   setError(e.message);setSnapshot(null);setStatus('Unavailable');
   if([401,403,404].includes(e.status)){stop();setStatus('Stopped — read access unavailable');if(e.status===403){access.current='';setConnections(null);}return;}
   if(e.status===429)delay=60_250;
  }finally{
   s.running=false;
   if(session.current===s){setBusy(false);s.next=Date.now()+delay;s.timer=setTimeout(()=>void poll(s),delay);}
  }
 };
 const start=()=>{
  if(session.current||!secure||!access.current||!connectionId)return;
  const s={id:connectionId,controller:new AbortController(),timer:null,running:false,next:0};session.current=s;setActive(true);setError('');setSnapshot(null);setSelected('');void poll(s);
 };
 // Monitoring lives outside the visible tree and remains active on navigation.
 if(!visible)return null;
 const accounts=snapshot?.accounts??[],selectedAccount=accounts.find(a=>String(a.id)===selected),detail=snapshot?.snapshots.find(s=>s.accountId===selectedAccount?.id);
 const detailState={accounts,selected,group:connections?.find(c=>c.id===connectionId)?.label??'Topstep',snapshot:detail&&!detail.error?detail:null,sync:detail&&!detail.error?'current':'stale',stream:'idle',loading:busy,error:detail?.error??'',listAt:snapshot?.accountReceivedAt};
 const money=(n,currency)=>Number.isFinite(n)?n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})+' '+currency:'—';
 const refresh=()=>{const s=session.current;if(s&&!s.running&&Date.now()>=s.next)void poll(s);};
 return <div className="space-y-3">
  <section className="rounded-xl border border-border bg-bg-surface p-3 space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">Topstep account mirror</h2><span className="text-xs text-text-secondary">Read-only · REST snapshots · no market feed</span></div>
   <p className="text-xs text-text-secondary">Uses the journal's existing session on Babylon. It never requests a new Topstep login, renews a token or sends orders. Monitoring all visible active accounts does not change journal import selection.</p>
   {!secure&&<p role="alert" className="text-sm text-warning">Use the existing trusted HTTPS or localhost tunnel to unlock Live access.</p>}
   {!connections?<form className="flex flex-wrap items-end gap-2" onSubmit={unlock}><label className="text-xs text-text-secondary flex-1 min-w-[180px]">RR Live access key<input ref={input} type="password" autoComplete="off" disabled={!secure||unlocking} required className={field+' w-full mt-1'}/></label><button className={button} disabled={!secure||unlocking}>{unlocking?'Unlocking…':'Unlock'}</button></form>:<div className="flex flex-wrap gap-2 items-end"><label className="text-xs text-text-secondary">Provider<select className={field+' block mt-1'} value={connectionId} disabled={active} onChange={e=>{setConnectionId(e.target.value);setSnapshot(null);setSelected('');setError('');}}>{connections.length?connections.map(c=><option key={c.id} value={c.id}>{c.label}</option>):<option value="">No configured Topstep provider</option>}</select></label>{active?<button className={button} onClick={stop}>Stop monitoring</button>:<button className={button+' bg-accent text-accent-text'} disabled={!connectionId} onClick={start}>Start monitoring</button>}<button className={button} onClick={lock}>Lock</button></div>}
   <div className="flex flex-wrap items-center gap-3 text-xs"><span role="status">{status}</span>{snapshot&&<span className="text-text-secondary">Balances received {formatDateTimeEST(snapshot.accountReceivedAt)} · refresh approximately every {Math.round(snapshot.nextPollMs/1000)} s plus request time</span>}{active&&<button className="underline disabled:opacity-40 ml-auto" disabled={busy} onClick={refresh} title="Refresh is bounded by the current polling interval">Refresh when ready</button>}</div>
   {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
  </section>
  {snapshot&&<section className="rounded-xl border border-border bg-bg-surface p-3 space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-sm">Accounts ({accounts.length})</h3><span className="text-xs text-text-secondary">Balances only · live equity / unrealized P/L unavailable</span></div>
   {!accounts.length?<p className="text-sm text-text-secondary">No visible active accounts returned by the provider.</p>:<div className="overflow-auto"><table className="text-sm text-left whitespace-nowrap w-full"><thead className="text-xs text-text-secondary"><tr><th className="py-2">Account</th><th>Balance</th><th>Positions</th><th>Working orders</th><th>Snapshot</th></tr></thead><tbody>{accounts.map(a=>{const s=snapshot.snapshots.find(s=>s.accountId===a.id);return <tr key={a.id} className={'border-t border-border '+(selected===String(a.id)?'bg-bg-input':'')}><td className="py-2 pr-3"><button className="text-accent underline text-left" onClick={()=>setSelected(String(a.id))}>{a.displayName??a.name}</button><div className="text-xs text-text-secondary">{a.name!==(a.displayName??a.name)?a.name+' · ':''}{a.journalSelected?'Journal import enabled':'Not selected for journal import'}</div></td><td className="pr-3">{money(a.balance,a.currencyCode)}</td><td>{s?.positions?.length??'—'}</td><td>{s?.orders?.length??'—'}</td><td className="text-xs">{s?.error?'Unavailable':s?.receivedAt?formatDateTimeEST(s.receivedAt):'—'}</td></tr>;})}</tbody></table></div>}
   {selectedAccount&&<LiveAccountOverview state={detailState} select={setSelected} refresh={refresh} mirror demo={false}/>}
   {!selectedAccount&&!!accounts.length&&<p className="text-xs text-text-secondary">Select an account for its positions and working orders. All accounts continue refreshing.</p>}
  </section>}
 </div>;
}
module.exports=LiveAccountMirror;
