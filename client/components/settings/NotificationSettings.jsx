const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {useConfirm}=require('../shared/AppModal');
const PositionMonitorSettings=require('./PositionMonitorSettings');
const btn='rounded-lg border border-border bg-bg-input px-3 py-2 text-sm min-h-[44px] disabled:opacity-40';
const request=async(action,body={})=>{
 const r=await authFetch('/api/notifications/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Notification request failed.');return data;
};
const keyBytes=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'=')),c=>c.charCodeAt(0));
function NotificationSettings(){
 const askConfirm=useConfirm(),manager=useRef(null),subscription=useRef(null),busyRef=useRef(false);
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[ready,setReady]=useState(false);
 const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const standalone=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const supported=window.isSecureContext&&('Notification'in window)&&('PushManager'in window||!!window.pushManager)&&('serviceWorker'in navigator)&&(!ios||standalone);
 const suggestedName=ios?'iPhone / iPad':/Android/i.test(navigator.userAgent)?'Android phone':'Browser';
 const [name,setName]=useState(suggestedName),[clock,setClock]=useState(Date.now),[offset,setOffset]=useState(0);
 const load=async(initial=false)=>{const result=await request('status',{endpoint:subscription.current?.endpoint});const now=Date.now();setClock(now);setOffset(Number.isFinite(result.serverNow)?result.serverNow-now:0);setData(result);
  if(initial){const saved=result.devices.find(d=>d.id===result.currentId);if(saved)setName(saved.name);}
  return result;};
 useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(timer);},[]);
 const secondsLeft=d=>Math.max(0,Math.ceil(((d.retryAt??0)-clock-offset)/1000));
 useEffect(()=>{
  let alive=true;
  (async()=>{
   try{
    if(supported){
     const registration=await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});
     // ready can wait indefinitely on a broken install; report failure rather than freeze UI.
     const active=registration.active?registration:await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker did not activate.')),10000))]);
     if(!alive)return;
     manager.current=window.pushManager||active.pushManager;subscription.current=await manager.current.getSubscription();
    }
    if(alive){await load(true);if(alive)setReady(!!manager.current);}
   }catch(e){if(alive)setError(e.message||'Notification setup unavailable.');}
  })();
  return()=>{alive=false;};
 },[supported]);
 const run=async fn=>{
  if(busyRef.current)return;
  busyRef.current=true;setBusy(true);setError('');setMessage('');
  try{await fn();}catch(e){setError(e.message||'Notification request failed.');}finally{busyRef.current=false;setBusy(false);}
 };
 const register=()=>run(async()=>{
  if(!manager.current||!data?.publicKey)return;
  // Called directly by the user's button, with registration and key prepared
  // before the gesture. No prompt during page load.
  let s=subscription.current;
  const expected=keyBytes(data.publicKey);
  if(s){const existing=new Uint8Array(s.options.applicationServerKey||[]);if(existing.length!==expected.length||existing.some((v,i)=>v!==expected[i]))throw Error('This browser has a subscription for a different server key. Remove its notification permission in browser settings, then retry.');}
  else{s=await manager.current.subscribe({userVisibleOnly:true,applicationServerKey:expected});subscription.current=s;}
  await request('register',{name,subscription:s.toJSON()});await load(true);setMessage(data.currentId?'Device refreshed. Your saved name and test history are preserved.':'Device registered. Send a test notification to check delivery.');
 });
 const remove=id=>run(async()=>{
  if(!await askConfirm({title:'Remove notification device?',message:'RR Metrics will stop sending notifications to this subscription.',confirmLabel:'Remove',danger:true}))return;
  const r=await request('remove',{id});if(!r.removed)throw Error('Device no longer registered.');
  if(data.currentId===id&&subscription.current){await subscription.current.unsubscribe().catch(()=>{});subscription.current=null;}
  await load();
 });
 const sendTest=id=>run(async()=>{const r=await request('test',{id});const latest=await load();const device=latest.devices.find(d=>d.id===id);const detail=device?.lastDetail?' ('+device.lastDetail+')':'';
  if(r.status==='accepted')setMessage('Push service accepted the test. Check the device notification center; receipt is not guaranteed.');
  else if(r.status==='expired')setError('Subscription expired. Remove this device and enable notifications again on it.');
  else if(r.status==='rate-limited')setMessage('RR test cooldown is active. The button shows when you can test again.');
  else if(r.status==='provider-rate-limited')setError('Push service requested a retry delay'+detail+'.');
  else setError('Test not accepted'+detail+'.');
 });
 return <section className="space-y-3 min-w-0">
  <p className="text-sm text-text-secondary">Receive RR notifications even when the app is closed. Device registration requires a trusted HTTPS address and a signed-in passkey. Price alerts are set up in the Level Scanner; messages about your positions and orders below.</p>
  {ios&&!standalone&&<p className="rounded border border-border p-3 text-sm text-warning">On iPhone or iPad, add RR Metrics to your Home Screen using Safari’s Share menu, then open the installed app and return here.</p>}
  {!supported&&!ios&&<p className="text-sm text-warning">This browser or connection does not support Web Push. Use a supported browser over trusted HTTPS.</p>}
  {supported&&<div className="border border-border rounded-lg p-3 space-y-2"><label className="block text-xs text-text-secondary">Device name<input aria-label="Device name" maxLength={64} className="block w-full mt-1 rounded border border-border bg-bg-input p-2 text-base text-text-primary" value={name} onChange={e=>setName(e.target.value)}/></label><button type="button" className={btn+' w-full'} disabled={busy||!ready||!data||!name.trim()} onClick={register}>{data?.currentId?'Refresh this device':'Enable notifications on this device'}</button></div>}
  {error&&<p role="alert" className="text-sm text-negative">{error}</p>}{message&&<p role="status" className="text-sm text-positive">{message}</p>}
  <h4 className="font-semibold text-sm">Registered devices</h4>
  {!data&&!error&&<p role="status" className="text-xs text-text-secondary">Loading notification settings…</p>}
  {data&&!data.devices.length&&<p className="text-sm text-text-secondary">No registered devices.</p>}
  {data?.devices.map(d=><div className="rounded-lg border border-border p-3 space-y-2" key={d.id}><div className="flex flex-wrap items-center gap-2"><strong className="text-sm break-all">{d.name}</strong>{data.currentId===d.id&&<span className="text-xs text-accent">This device</span>}<span className="ml-auto text-xs text-text-secondary">{d.enabled?'Enabled':'Disabled'}</span></div>{d.lastStatus&&<p className="text-xs text-text-secondary">Last test: {d.lastStatus==='accepted'?'accepted by push service':d.lastStatus}{d.lastDetail?' · '+d.lastDetail:''}</p>}<div className="flex flex-wrap gap-2"><button className={btn} disabled={busy||!d.enabled||secondsLeft(d)>0} onClick={()=>sendTest(d.id)}>{secondsLeft(d)>0?'Send test ('+secondsLeft(d)+'s)':'Send test'}</button><button className={btn} disabled={busy} onClick={()=>run(async()=>{await request('enable',{id:d.id,enabled:!d.enabled});await load();})}>{d.enabled?'Disable':'Enable'}</button><button className={btn+' text-negative'} disabled={busy} onClick={()=>remove(d.id)}>Remove</button></div></div>)}
  <div className="border-t border-border pt-3"><PositionMonitorSettings/></div>
 </section>;
}
module.exports=NotificationSettings;
