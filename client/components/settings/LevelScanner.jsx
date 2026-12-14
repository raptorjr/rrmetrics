const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {useConfirm}=require('../shared/AppModal');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const btn='rounded-lg border border-border bg-bg-input px-3 py-2 text-sm min-h-[44px] disabled:opacity-40';
const input='block w-full min-w-0 mt-1 rounded-lg border border-border bg-bg-input px-3 py-2 text-base text-text-primary';
const label='block text-xs text-text-secondary min-w-0';
const panel='rounded-lg border border-border p-3 space-y-2 min-w-0';
const request=async(action,body={},signal)=>{
 const r=await authFetch('/api/level-alerts/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
 const value=await r.json();if(!r.ok)throw Error(value.error||'Level Scanner request failed.');return value;
};
const emptyDraft={id:null,sourceId:'',contractId:'',name:'',direction:'above',condition:'touch',timeframe:'1m',level:''};
const formatTime=value=>Number.isFinite(value)?formatDateTimeEST(value):'—';
const states={disabled:'Monitoring off',idle:'Waiting for armed alerts',connecting:'Connecting',listening:'Subscribed to market feed',retry:'Feed unavailable · retry scheduled',unavailable:'Feed unavailable'};
function LevelScanner({initialSourceId='',initialContractId='',onNotifications}){
 const askConfirm=useConfirm(),busyRef=useRef(false),refreshRef=useRef(null),mounted=useRef(false);
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[draft,setDraft]=useState(null),[history,setHistory]=useState(null);
 useEffect(()=>{
  mounted.current=true;
  const refresh=async()=>{
   if(busyRef.current||refreshRef.current)return;
   const c=new AbortController();refreshRef.current=c;
   try{const value=await request('status',{},c.signal);if(mounted.current&&!c.signal.aborted)setData(value);}
   catch(e){if(mounted.current&&!c.signal.aborted)setError(e.message||'Could not load scanner.');}
   finally{if(refreshRef.current===c)refreshRef.current=null;}
  };
  refresh();const timer=setInterval(refresh,3000);
  return()=>{mounted.current=false;clearInterval(timer);refreshRef.current?.abort();refreshRef.current=null;};
 },[]);
 const run=async fn=>{
  if(busyRef.current)return;busyRef.current=true;refreshRef.current?.abort();setBusy(true);setError('');
  try{await fn();}catch(e){if(mounted.current)setError(e.message||'Scanner request failed.');}
  finally{busyRef.current=false;if(mounted.current)setBusy(false);}
 };
 const mutate=async(action,body)=>{const value=await request(action,body);if(mounted.current)setData(value);return value;};
 const sources=data?.sources||[],source=sources.find(s=>s.id===draft?.sourceId),contracts=source?.contracts||[];
 const change=p=>setDraft(d=>({...d,...p}));
 const begin=()=>{
  const s=sources.find(s=>s.id===initialSourceId&&s.enabled&&s.contracts.length)||sources.find(s=>s.enabled&&s.contracts.length);
  const c=s?.contracts.find(c=>c.contract_id===initialContractId)||s?.contracts[0];
  setDraft({...emptyDraft,sourceId:s?.id||'',contractId:c?.contract_id||''});
 };
 const edit=a=>{setDraft({id:a.id,sourceId:a.source_id,contractId:a.contract_id,name:a.name,direction:a.direction,level:String(a.level),condition:a.condition,timeframe:a.timeframe});};
 const submit=e=>{
  e.preventDefault();if(!draft||!draft.name.trim()||!draft.level.trim()||!Number.isFinite(Number(draft.level)))return;
  run(async()=>{await mutate(draft.condition==='touch'?(draft.id?'edit-touch':'create-touch'):draft.id?'edit':'create',{id:draft.id,sourceId:draft.sourceId,contractId:draft.contractId,name:draft.name.trim(),direction:draft.direction,level:Number(draft.level),timeframe:draft.timeframe});setDraft(null);setHistory(null);});
 };
 const toggle=s=>run(async()=>{
  if(!s.monitoringEnabled&&!await askConfirm({title:'Enable background monitoring?',message:'RR Metrics will maintain a read-only market subscription while alerts are armed, even when the browser is closed. Enabled notification devices receive crossings. No orders will be placed.',confirmLabel:'Enable monitoring'}))return;
  await mutate(s.monitoringEnabled?'disable':'enable',{sourceId:s.id,confirm:true});
 });
 const remove=a=>run(async()=>{if(!await askConfirm({title:'Delete alert?',message:'This removes the alert and its trigger history.',confirmLabel:'Delete',danger:true}))return;await mutate('remove',{id:a.id});if(history?.id===a.id)setHistory(null);if(draft?.id===a.id)setDraft(null);});
 const showHistory=a=>run(async()=>{const value=await request('events',{id:a.id});setHistory({id:a.id,name:a.name,events:value.events});});
 return <section className="space-y-3 min-w-0" data-level-scanner>
  <p className="text-sm text-text-secondary">Watch price levels on the server and receive a notification when a trade reaches or crosses a level. Alerts trigger once; rearm to watch again. No orders are submitted.</p>
  {error&&<p role="alert" className="text-sm text-negative break-words">{error}</p>}
  {!data&&!error&&<p role="status" className="text-sm text-text-secondary">Loading scanner…</p>}
  {data&&<>
   {!data.liveEnabled&&<p className="text-sm text-warning">Live access is disabled. Monitoring cannot run.</p>}
   {!data.schedulerStarted&&<p className="text-sm text-warning">Background scheduler is not running.</p>}
   <div className={panel}><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">Notification devices</strong><span className="text-xs text-text-secondary">{data.devices} enabled</span></div>
    {!data.devices&&<p className="text-xs text-warning">Enable at least one device before starting monitoring.</p>}
    {onNotifications&&<button className={btn} type="button" onClick={onNotifications}>Manage notifications</button>}
   </div>
   <h4 className="text-sm font-semibold">Market sources</h4>
   {!sources.length&&<p className="text-sm text-text-secondary">No supported Live providers configured.</p>}
   {sources.map(s=><div key={s.id} className={panel}><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm break-words">{s.label||s.provider}</strong><span className="text-xs text-text-secondary">{s.enabled?(s.monitoringEnabled?'Enabled':'Off'):'Provider disabled'}</span></div>
    <p className="text-xs text-text-secondary">{!s.enabled?'Provider disabled':states[s.monitorState]||'Feed status unavailable'}{Number.isFinite(s.lastTradeAt)?' · Last trade '+formatTime(s.lastTradeAt):''}</p>
    {!s.contracts.length&&<p className="text-xs text-warning">No known active contracts. Connect Live charts to load the provider catalogue.</p>}
    <button className={btn} type="button" disabled={busy||(!s.monitoringEnabled&&(!data.liveEnabled||!data.devices||!s.enabled))} onClick={()=>toggle(s)}>{s.monitoringEnabled?'Disable monitoring':'Enable monitoring'}</button>
   </div>)}
   <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">Alerts ({data.alerts.length})</h4><button type="button" className={btn} disabled={busy||!data.liveEnabled||!sources.some(s=>s.enabled&&s.contracts.length)} onClick={begin}>New alert</button></div>
   {draft&&<form className={panel} onSubmit={submit}>
    <h4 className="text-sm font-semibold">{draft.id?'Edit alert':'New price alert'}</h4>
    <label className={label}>Alert name<input className={input} required maxLength={80} value={draft.name} onChange={e=>change({name:e.target.value})}/></label>
    <label className={label}>Market source<select className={input} value={draft.sourceId} disabled={!!draft.id} required onChange={e=>{const s=sources.find(s=>s.id===e.target.value);change({sourceId:e.target.value,contractId:s?.contracts[0]?.contract_id||''});}}><option value="">Select source</option>{sources.filter(s=>s.enabled).map(s=><option key={s.id} value={s.id}>{s.label||s.provider}</option>)}</select></label>
    <label className={label}>Contract<select className={input} value={draft.contractId} disabled={!!draft.id} required onChange={e=>change({contractId:e.target.value})}><option value="">Select contract</option>{contracts.map(c=><option key={c.contract_id} value={c.contract_id}>{c.name} · {c.contract_id}</option>)}</select></label>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{draft.condition==='touch'?<label className={label}>Timeframe<input className={input} required pattern="[1-9][0-9]{0,3}[smhdwM]" value={draft.timeframe} onChange={e=>change({timeframe:e.target.value})}/></label>:<label className={label}>Direction<select className={input} value={draft.direction} onChange={e=>change({direction:e.target.value})}><option value="above">Cross above</option><option value="below">Cross below</option></select></label>}<label className={label}>Price level<input className={input} type="number" step="any" inputMode="decimal" required value={draft.level} onChange={e=>change({level:e.target.value})}/></label></div>
    <p className="text-xs text-text-secondary">Exact futures delivery; levels are not automatically moved to the next contract. {draft.condition==='touch'?'Touch triggers once from either direction. New notifications are armed; editing preserves their state.':draft.id?'Saving pauses the alert until you rearm it.':'The first valid trade establishes a baseline.'}</p>
    <div className="flex flex-wrap gap-2"><button type="submit" className="min-h-[44px] rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold disabled:opacity-40" disabled={busy||!draft.contractId||!draft.name.trim()||!draft.level.trim()}>{draft.id?'Save changes':'Create alert'}</button><button type="button" className={btn} disabled={busy} onClick={()=>setDraft(null)}>Cancel</button></div>
   </form>}
   {!data.alerts.length&&<p className="text-sm text-text-secondary">No alerts yet.</p>}
   {data.alerts.map(a=>{const s=sources.find(s=>s.id===a.source_id),c=s?.contracts.find(c=>c.contract_id===a.contract_id);return <div key={a.id} className={panel} data-level-alert={a.id}>
    <div className="flex flex-wrap items-start justify-between gap-2"><strong className="text-sm break-words">{a.name}</strong><span className={'text-xs '+(a.status==='triggered'?'text-positive':'text-text-secondary')}>{a.status==='armed'?'Armed':a.status==='paused'?'Paused':'Triggered'}</span></div>
    <p className="text-sm break-words">{c?.name||a.contract_id} · {a.condition==='touch'?'Touch':a.direction==='above'?'Above':'Below'} {a.level}{a.timeframe?' · '+a.timeframe:''}</p><p className="text-xs text-text-secondary">{s?.label||a.provider} · {a.contract_id}{a.drawing_id||a.attached_drawing_id?' · Chart-linked':''}</p>
    {a.status==='armed'&&(!s?.monitoringEnabled||s?.monitorState!=='listening'||!s?.subscribedContracts?.includes(a.contract_id)||!data.devices||!c)&&<p className="text-xs text-warning">Armed rule, not currently confirmed monitoring this contract.</p>}
    <div className="flex flex-wrap gap-2"><button className={btn} disabled={busy||a.status!=='armed'&&(!data.liveEnabled||!c)} onClick={()=>run(()=>mutate(a.status==='armed'?'pause':'arm',{id:a.id}))}>{a.status==='armed'?'Pause':'Rearm'}</button><button className={btn} disabled={busy||!data.liveEnabled||!!(a.drawing_id||a.attached_drawing_id)} title={a.drawing_id||a.attached_drawing_id?'Move the linked drawing on the chart to change its level':undefined} onClick={()=>edit(a)}>Edit</button><button className={btn} disabled={busy} onClick={()=>showHistory(a)}>History</button><button className={btn+' text-negative'} disabled={busy} onClick={()=>remove(a)}>Delete</button></div>
   </div>;})}
   {history&&<div className={panel}><div className="flex flex-wrap justify-between gap-2 items-center"><h4 className="text-sm font-semibold break-words">{history.name} · Trigger history</h4><button className={btn} onClick={()=>setHistory(null)}>Hide history</button></div>
    {!history.events.length&&<p className="text-sm text-text-secondary">No triggers recorded.</p>}
    {history.events.map(e=><div key={e.id} className="border-t border-border pt-2 space-y-1"><p className="text-sm">Trade {e.price} · Level {e.level}</p><p className="text-xs text-text-secondary">{formatTime(e.trade_ms)} · {e.contract_id}</p>{e.deliveries.length?e.deliveries.map(d=><p key={d.device_id} className="text-xs text-text-secondary">{d.deviceName||'Notification device'}: {d.status==='accepted'?'Accepted by push service':d.status}{d.detail&&d.status!=='accepted'?' · '+d.detail:''}</p>):<p className="text-xs text-warning">No recipient delivery recorded.</p>}</div>)}
   </div>}
  </>}
 </section>;
}
module.exports=LevelScanner;
