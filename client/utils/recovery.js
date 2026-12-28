// Read-side lifecycle only. No credentials, identifiers, payloads or raw errors.
const components=new Set(['ticket-preferences','entry-controls','chart-series','preferences','journal-status','trades','device','connections','mirror','baseline','market-bars','market-catalogue','market-archive-range','market-continuous-preview','journal-statistics','journal-history','journal-chart-executions','layout','drawings','alerts','mirror-events','market-events','foreground','account-current','fast-baseline']);
const trace=[];
let generation=0,wokeAt=0;
function record(component,result='ok',elapsed=0){
 if(!components.has(component)||!['ok','timeout','unavailable','denied','limited','wake','connected'].includes(result))return;
 const ms=n=>Number.isFinite(n)?Math.min(86400000,Math.max(0,Math.round(n))):0;
 const entry={generation,component,result,durationMs:ms(elapsed),sinceWakeMs:wokeAt?ms(Date.now()-wokeAt):null};
 // Keep the first success per recovery and every transition, not every poll.
 if(trace.findLast(e=>e.component===component&&e.generation===generation)?.result===result)return;
 trace.push(entry);if(trace.length>64)trace.shift();try{require('./tradingDiagnostics').record('recovery',{component,status:result,durationMs:entry.durationMs,generation});}catch{/* Optional diagnostics must not change read-side availability. */}
}
function recoveryTrace(){return trace.map(e=>({...e}));}
if(typeof window!=='undefined')window.rrRecoveryTrace=recoveryTrace;

// Abort is best effort. Release the caller even when WebKit never settles
// fetch/json/read/cancel. A late completion cannot publish through this race.
async function boundedRead(component,parent,ms,work){
 const controller=new AbortController(),started=Date.now();
 let timer,rejectWait,finished=false;
 const interrupt=new Promise((_,reject)=>{rejectWait=reject;});
 function stop(timeout){
  if(finished)return;
  finished=true;
  const error=Error(timeout?'The server took too long to answer.':'Read cancelled.');
  error.code=timeout?'RR_TIMEOUT':'RR_CANCELLED';
  rejectWait(error);controller.abort();
 }
 const cancel=()=>stop(false);
 const arm=delay=>{if(!finished){clearTimeout(timer);timer=setTimeout(()=>stop(true),delay);}};
 if(parent?.aborted)cancel();
 else{parent?.addEventListener('abort',cancel,{once:true});arm(ms);}
 try{
  const data=await Promise.race([interrupt,finished?interrupt:work(controller.signal,arm)]);
  record(component,'ok',Date.now()-started);return data;
 }catch(e){
  if(!parent?.aborted)record(component,e?.code==='RR_TIMEOUT'?'timeout':[401,403].includes(e?.status)?'denied':e?.status===429?'limited':'unavailable',Date.now()-started);
  throw e;
 }finally{finished=true;clearTimeout(timer);parent?.removeEventListener('abort',cancel);}
}

// One clock and one set of listeners per document. Never infer provider
// health from the OS online flag. Explicit loss/recovery beats debounce.
//
// A desktop tab behind another tab keeps running: its connections stay open
// and their messages are still handled. A phone, or a frozen tab, stops.
// Each wake says which it was: continuous means the page provably ran the
// whole time and the market relay (10 s heartbeat) kept delivering, so
// nothing was missed and nothing needs rebuilding. Any doubt is not continuous.
const LIVE_GAP_MS=12000;
const observers=new WeakMap(),running=new Set();
// Called for every market relay frame: proof the page and the relay ran.
function markLiveFrame(){for(const state of running)state.frame();}
function observeLiveResume(doc,win,onResume,clock=Date.now){
 let state=observers.get(doc);
 if(!state){
  const clients=new Set();
  let hidden=doc.visibilityState==='hidden',offline=false,last=-Infinity,tick=clock();
  // While hidden: when the page last provably ran, the longest silence, a freeze.
  let hiddenAt=null,aliveAt=0,longestGap=0,frozen=hidden,frameAt=-Infinity,aliveTimer=null;
  const alive=()=>{if(hiddenAt===null)return;const now=clock();longestGap=Math.max(longestGap,now-aliveAt);aliveAt=now;};
  function wake(force=false,reason='other'){
   const now=clock();tick=now;
   if(doc.visibilityState==='hidden'||(!force&&now>=last&&now-last<500))return;
   alive();
   const continuous=reason==='visible'&&hiddenAt!==null&&!frozen&&longestGap<=LIVE_GAP_MS&&now-frameAt<=LIVE_GAP_MS&&now>=frameAt;
   const hiddenMs=hiddenAt===null?null:Math.max(0,now-hiddenAt);
   clearInterval(aliveTimer);aliveTimer=null;hiddenAt=null;frozen=false;
   last=now;hidden=false;
   if(continuous){record('foreground','connected');for(const client of [...clients])client({continuous:true,hiddenMs});return;}
   generation++;wokeAt=Date.now();record('foreground','wake');
   for(const client of [...clients])client({continuous:false,hiddenMs});
  }
  const hide=()=>{
   if(!hidden||hiddenAt===null){hiddenAt=aliveAt=clock();longestGap=0;clearInterval(aliveTimer);aliveTimer=setInterval(alive,1000);aliveTimer.unref?.();}
   hidden=true;
  };
  const freeze=()=>{hide();frozen=true;};
  const visibility=()=>{if(doc.visibilityState==='hidden')hide();else if(hidden)wake(true,'visible');};
  // Focus can arrive just before the visibility change: same return to the tab.
  const check=()=>{const now=clock();if(doc.visibilityState!=='hidden'){if(hidden)wake(true,'visible');else if(now-tick>=15000||now<tick)wake();}tick=now;};
  const events=[[doc,'visibilitychange',visibility],[doc,'freeze',freeze],[doc,'resume',visibility],
   [win,'pagehide',freeze],[win,'pageshow',e=>{if(e.persisted)frozen=true;if(e.persisted||hidden)wake();}],
   [win,'offline',()=>{offline=true;frozen=true;}],[win,'online',()=>{wake(offline);offline=false;}],[win,'focus',check]];
  const timer=setInterval(check,5000);timer.unref?.();
  for(const [target,event,fn] of events)target.addEventListener(event,fn);
  state={clients,frame(){frameAt=clock();alive();},dispose(){
   clearInterval(timer);clearInterval(aliveTimer);running.delete(state);
   for(const [target,event,fn] of events)target.removeEventListener(event,fn);
   observers.delete(doc);
  }};
  observers.set(doc,state);running.add(state);
 }
 state.clients.add(onResume);
 return()=>{if(state.clients.delete(onResume)&&!state.clients.size)state.dispose();};
}
function retryDelay(failures,error){
 if([400,401,403,404,409,422].includes(error?.status))return null;
 return Math.max([2000,5000,15000,30000][Math.min(failures,3)],error?.retryAfterMs||0,error?.status===429?60000:0);
}
function waitForRetry(signal,ms){
 return new Promise(resolve=>{
  const timer=setTimeout(done,ms);
  function done(){clearTimeout(timer);signal.removeEventListener('abort',done);resolve();}
  if(signal.aborted)done();else signal.addEventListener('abort',done,{once:true});
 });
}
module.exports={retryDelay,waitForRetry,boundedRead,observeLiveResume,markLiveFrame,recoveryTrace,record};
