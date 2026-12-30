// Tells the server which accounts this device has on screen, so that it does
// not also send "SL or TP hit" here. Only while Live is really visible: the
// server forgets a device within seconds when nothing is heard from it.
const WATCH_EVERY_MS=4000,WATCH_IDLE_MS=30000,WATCH_TIMEOUT_MS=4000;
// This browser's own push address, which is how the server knows the device.
async function pushEndpoint(win=window){
 const found=async manager=>(await manager?.getSubscription())?.endpoint??null;
 return await found(win.pushManager)??await found((await win.navigator.serviceWorker?.getRegistration('/'))?.pushManager);
}
function createWatchReporter({send,endpoint=pushEndpoint,doc=document,win=window,view=win.crypto?.randomUUID?.()}){
 let target=null,timer=null,pending=null,reported=null,stopped=false;
 const post=(body,options)=>send('/api/position-monitor/watching',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({view,...body}),...options});
 // Also sent while the page is being hidden, hence keepalive.
 const leave=()=>{
  clearTimeout(timer);timer=null;pending?.abort();pending=null;
  if(!reported)return;
  const last=reported;reported=null;
  Promise.resolve(post({...last,accounts:[]},{keepalive:true})).catch(()=>{});
 };
 const report=async()=>{
  clearTimeout(timer);timer=null;
  // Plain http has no id here, and no messages either.
  if(stopped||!view||!target||doc.visibilityState!=='visible')return;
  pending?.abort();
  const own=pending=new AbortController(),limit=setTimeout(()=>own.abort(),WATCH_TIMEOUT_MS),now=target;
  let wait=WATCH_EVERY_MS;
  try{
   const address=await endpoint().catch(()=>null);
   if(pending!==own)return;
   // No messages on this device: nothing to hold back.
   if(!address)wait=WATCH_IDLE_MS;
   else{
    reported={sourceId:now.sourceId,endpoint:address};
    const response=await post({...reported,accounts:now.accounts},{signal:own.signal});
    if(!response.ok||!(await response.json()).needed)wait=WATCH_IDLE_MS;
   }
  }catch{/* the next report follows */}finally{clearTimeout(limit);}
  if(pending!==own)return;
  pending=null;timer=setTimeout(report,wait);timer.unref?.();
 };
 const visibility=()=>{if(doc.visibilityState==='visible')void report();else leave();};
 doc.addEventListener('visibilitychange',visibility);win.addEventListener('pagehide',leave);win.addEventListener('pageshow',visibility);
 return {
  set(next){target=next;if(target)void report();else leave();},
  stop(){stopped=true;leave();doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',leave);win.removeEventListener('pageshow',visibility);}
 };
}
module.exports={createWatchReporter,pushEndpoint,WATCH_EVERY_MS,WATCH_IDLE_MS};
