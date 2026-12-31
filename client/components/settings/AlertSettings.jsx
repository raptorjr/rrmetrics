const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {useConfirm}=require('../shared/AppModal');
const usePositionMonitor=require('../shared/usePositionMonitor');
const InfoTooltip=require('../shared/InfoTooltip');
const {watchLabel,toggleAccount,CLOSE_MINUTES}=require('../../utils/positionMonitorView');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const btn='rounded-lg border border-border bg-bg-input px-3 py-2 text-sm min-h-[44px] disabled:opacity-40';
const box='h-5 w-5 shrink-0',group='text-sm font-semibold',note='text-xs text-text-secondary';
const request=async(action,body={})=>{
 const r=await authFetch('/api/notifications/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Alerts are unavailable right now.');return data;
};
const keyBytes=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'=')),c=>c.charCodeAt(0));
function Device({device,current,busy,wait,onEnable,onRename,onTest,onRemove,onRefresh}){
 const [open,setOpen]=useState(false),[name,setName]=useState(device.name);
 useEffect(()=>setName(device.name),[device.name]);
 return <div className="rounded-lg border border-border" data-alert-device={device.id}>
  <div className="flex items-center gap-1 pl-3">
   <input type="checkbox" className={box} aria-label={'Send to '+device.name} checked={device.enabled} disabled={busy} onChange={e=>onEnable(e.target.checked)}/>
   <button type="button" className="flex flex-1 min-w-0 items-center gap-2 min-h-[44px] px-2 text-left text-sm" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><span className="min-w-0 truncate">{device.name}</span>{current&&<span className="shrink-0 text-xs text-accent">This device</span>}<svg className={'ml-auto shrink-0 text-text-secondary '+(open?'rotate-180':'')} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
  </div>
  {open&&<div className="space-y-2 border-t border-border p-3">
   <form className="flex gap-2" onSubmit={e=>{e.preventDefault();if(name.trim()&&name.trim()!==device.name)onRename(name.trim());}}><input aria-label="Device name" maxLength={64} className="min-w-0 flex-1 rounded-lg border border-border bg-bg-input px-3 text-base text-text-primary min-h-[44px]" value={name} onChange={e=>setName(e.target.value)}/><button type="submit" className={btn} disabled={busy||!name.trim()||name.trim()===device.name}>Rename</button></form>
   <div className="flex flex-wrap gap-2"><button type="button" className={btn} disabled={busy||!device.enabled||wait>0} onClick={onTest}>{wait>0?'Send test ('+wait+'s)':'Send test'}</button>{current&&<button type="button" className={btn} disabled={busy} onClick={onRefresh}>Reconnect</button>}<button type="button" className={btn+' text-negative'} disabled={busy} onClick={onRemove}>Remove</button></div>
   {device.lastStatus&&device.lastStatus!=='accepted'&&<p className="text-xs text-warning">Last message was not accepted{device.lastDetail?' · '+device.lastDetail:''}</p>}
  </div>}
 </div>;
}
// Which devices get messages. Every kind of alert uses the same ones.
function Devices({onChange}){
 const askConfirm=useConfirm(),manager=useRef(null),subscription=useRef(null),busyRef=useRef(false);
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[ready,setReady]=useState(false);
 const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const standalone=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const supported=window.isSecureContext&&('Notification'in window)&&('PushManager'in window||!!window.pushManager)&&('serviceWorker'in navigator)&&(!ios||standalone);
 const suggestedName=ios?(/iPhone/.test(navigator.userAgent)?'iPhone':'iPad'):/Android/i.test(navigator.userAgent)?'Android phone':'Browser';
 const [clock,setClock]=useState(Date.now),[offset,setOffset]=useState(0);
 const load=async()=>{const result=await request('status',{endpoint:subscription.current?.endpoint});const now=Date.now();setClock(now);setOffset(Number.isFinite(result.serverNow)?result.serverNow-now:0);setData(result);return result;};
 useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(timer);},[]);
 const secondsLeft=d=>Math.max(0,Math.ceil(((d.retryAt??0)-clock-offset)/1000));
 useEffect(()=>{
  let alive=true;
  (async()=>{
   let failed=false;
   try{
    if(supported){
     const registration=await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});
     // ready can wait indefinitely on a broken install; report failure rather than freeze UI.
     const active=registration.active?registration:await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker did not activate.')),10000))]);
     if(!alive)return;
     manager.current=window.pushManager||active.pushManager;subscription.current=await manager.current.getSubscription();
    }
   }catch{failed=true;}
   // The other devices are listed even when this browser cannot join them.
   try{
    if(alive)await load();
    if(alive){setReady(!!manager.current);if(failed)setError('This browser could not be set up for messages. Reload RR and try again.');}
   }catch(e){if(alive)setError(e.message);}
  })();
  return()=>{alive=false;};
 },[supported]);
 const run=async fn=>{
  if(busyRef.current)return;
  busyRef.current=true;setBusy(true);setError('');setMessage('');
  try{await fn();onChange?.();}catch(e){setError(e.message||'That did not work. Try again.');}finally{busyRef.current=false;setBusy(false);}
 };
 // Called directly by the user's button, with registration and key prepared
 // before the gesture. No prompt during page load.
 const register=name=>run(async()=>{
  if(!manager.current||!data?.publicKey)return;
  let s=subscription.current;const expected=keyBytes(data.publicKey);
  if(s){const existing=new Uint8Array(s.options.applicationServerKey||[]);if(existing.length!==expected.length||existing.some((v,i)=>v!==expected[i]))throw Error('This browser is set up for another RR server. Remove its notification permission in the browser settings, then try again.');}
  else{s=await manager.current.subscribe({userVisibleOnly:true,applicationServerKey:expected});subscription.current=s;}
  await request('register',{name,subscription:s.toJSON()});await load();setMessage(data.currentId?'This device is connected again.':'This device now receives messages. Send a test to be sure.');
 });
 const remove=device=>run(async()=>{
  if(!await askConfirm({title:'Remove '+device.name+'?',message:'RR stops sending messages to this device.',confirmLabel:'Remove',danger:true}))return;
  const r=await request('remove',{id:device.id});if(!r.removed)throw Error('That device was already removed.');
  if(data.currentId===device.id&&subscription.current){await subscription.current.unsubscribe().catch(()=>{});subscription.current=null;}
  await load();
 });
 const sendTest=id=>run(async()=>{const r=await request('test',{id});const latest=await load();const device=latest.devices.find(d=>d.id===id);const detail=device?.lastDetail?' ('+device.lastDetail+')':'';
  if(r.status==='accepted')setMessage('Test sent. It should appear within a few seconds.');
  else if(r.status==='expired')setError('This device no longer accepts messages. Remove it and add it again from that device.');
  else if(r.status==='rate-limited')setMessage('Wait a moment before the next test.');
  else setError('The test was not accepted'+detail+'.');
 });
 return <div className="space-y-2">
  <h4 className={group}>Send to</h4>
  {!data&&!error&&<p role="status" className={note}>Loading…</p>}
  {data?.devices.map(d=><Device key={d.id} device={d} current={data.currentId===d.id} busy={busy} wait={secondsLeft(d)}
   onEnable={enabled=>run(async()=>{await request('enable',{id:d.id,enabled});await load();})}
   onRename={name=>run(async()=>{const r=await request('rename',{id:d.id,name});if(!r.updated)throw Error('Could not rename this device.');await load();})}
   onTest={()=>sendTest(d.id)} onRemove={()=>remove(d)} onRefresh={()=>register(d.name)}/>)}
  {data&&supported&&!data.currentId&&<button type="button" className={btn+' w-full'} disabled={busy||!ready} onClick={()=>register(suggestedName)}>Add this device</button>}
  {data&&!data.devices.length&&!supported&&<p className={note}>No devices yet.</p>}
  {ios&&!standalone&&<p className="text-xs text-warning">To get messages on this device, add RR Metrics to the Home Screen from Safari's Share menu and open it from there.</p>}
  {!supported&&!ios&&<p className="text-xs text-warning">This browser cannot receive messages here. It needs trusted HTTPS and a browser with notifications.</p>}
  {error&&<p role="alert" className="text-sm text-warning">{error}</p>}{message&&<p role="status" className="text-sm text-positive">{message}</p>}
 </div>;
}
// The ? is outside the label, so reading about a message never turns it on.
function Choice({title,text,checked,disabled,onChange,children}){
 return <div><div className="flex items-center gap-2"><label className="flex items-center gap-3 min-h-[44px] text-sm text-text-primary"><input type="checkbox" className={box} checked={checked} disabled={disabled} onChange={e=>onChange(e.target.checked)}/>{title}</label><InfoTooltip text={text} label={'About '+title}/></div>{children}</div>;
}
// Position messages only ever inform; there is no trading function here.
function PositionMessages({monitor}){
 const {data,error,busy,save}=monitor;
 return <div className="space-y-2 border-t border-border pt-3">
  <h4 className={group}>Position messages</h4>
  {error&&<p role="alert" className="text-sm text-warning">{error}</p>}
  {!data&&!error&&<p role="status" className={note}>Loading…</p>}
  {data&&!data.sources.length&&<p className={note}>No TopstepX connection is enabled for Live.</p>}
  {data?.sources.map(s=>{
   const option=(key,value)=>save(s,{options:{...s.options,[key]:value}}),none=!data.devices;
   const props=key=>({checked:s.options[key],disabled:busy||none&&!s.options[key],onChange:value=>option(key,value)});
   return <div key={s.id} className="space-y-1" data-position-messages={s.id}>
    {data.sources.length>1&&<p className="text-xs font-semibold text-text-secondary">{s.label||'TopstepX'}</p>}
    {none&&<p className="text-xs text-warning">Choose a device above first.</p>}
    <Choice title="Order problems" text="An order still working after its position is closed, SL or TP covering more contracts than you hold, or the server losing sight of your account." {...props('orders')}/>
    <Choice title="SL or TP hit" text="What was filled, and how many contracts are left. Not sent to a device that has the account open in Live." {...props('exits')}/>
    <Choice title="Before the close" text="You still hold a position shortly before Topstep's closing time." {...props('beforeClose')}>
     {s.options.beforeClose&&<label className={'flex items-center gap-2 pl-8 pb-1 '+note}>Minutes before<select className="rounded border border-border bg-bg-input px-2 py-2 text-base text-text-primary" value={s.options.closeMinutes} disabled={busy} onChange={e=>option('closeMinutes',Number(e.target.value))}>{CLOSE_MINUTES.map(n=><option key={n} value={n}>{n}</option>)}</select></label>}
    </Choice>
    <Choice title="No SL" text="A position has had contracts without an SL for about a minute." {...props('noStop')}/>
    {s.available.length>1&&<fieldset className="space-y-1 pt-2" disabled={busy}><legend className={group}>Accounts</legend>
     {s.available.map(a=>{const next=toggleAccount(s,a.id);return <label key={a.id} className="flex items-center gap-3 min-h-[44px] text-sm"><input type="checkbox" className={box} checked={s.accounts===null||s.accounts.includes(a.id)} disabled={next===undefined} onChange={()=>save(s,{accounts:next})}/><span className="break-all">{a.name}</span></label>;})}</fieldset>}
    {s.enabled&&<p className={note}>{watchLabel(s,data.devices)}</p>}
   </div>;})}
  {data?.messages.length>0&&<details className="pt-1"><summary className="cursor-pointer text-sm min-h-[32px]">Latest messages</summary><ul className="mt-2 space-y-2">{data.messages.map(m=><li key={m.id} className="rounded-lg border border-border p-2 text-xs"><div className="flex flex-wrap gap-x-2"><strong className="text-text-primary">{m.title}</strong><span className="ml-auto text-text-secondary">{formatDateTimeEST(m.createdAt)}</span></div><p className="text-text-secondary">{m.body}</p>{!/accepted/.test(m.delivery??'')&&(/^watched(,watched)*$/.test(m.delivery??'')?<p className="text-text-secondary">Not sent: the account was open in Live.</p>:<p className="text-warning">{/pending/.test(m.delivery??'')?'Sending…':'Not delivered to a device.'}</p>)}</li>)}</ul></details>}
 </div>;
}
// The same settings in the Alerts popup and in Settings → Alerts.
function AlertSettings({monitor}){
 return <section className="space-y-3 min-w-0" data-alert-settings><Devices onChange={monitor.reload}/><PositionMessages monitor={monitor}/></section>;
}
function AlertSettingsPage(){return <AlertSettings monitor={usePositionMonitor()}/>;}
module.exports=AlertSettings;
module.exports.AlertSettingsPage=AlertSettingsPage;
