// Local read-only baseline acquisition. No provider poll or execution gate
// is changed. Every response must still belong to the live generation.
const {waitForRetry}=require('./recovery');
function timing(data){
 const out={};
 for(const key of ['baselineWaitMs','baselineCooldownMs'])if(Number.isFinite(data?.[key])&&data[key]>=0&&data[key]<=86400000)out[key]=data[key];
 return out;
}
async function runManagedBaseline({signal,valid,capture,read,accept,observe=()=>{},clock=()=>performance.now(),delay=waitForRetry}){
 const active=()=>!signal.aborted&&valid();
 const emit=fields=>{try{observe(fields);}catch{}};
 while(active()){
  const before=capture(),started=clock();
  let reason,status,data;
  try{
   data=await read(signal);
   if(!active())return;
   if(accept(data,before)===true){reason='baseline-accepted';status='ok';}
   else{reason=data?.managedCurrent!==true?'baseline-not-current':data.sharedSnapshot!==false?'baseline-shared':'baseline-rejected';status='unavailable';}
  }catch(error){
   if(!active())return;
   reason=error?.code==='RR_TIMEOUT'?'baseline-timeout':[401,403].includes(error?.status)?'baseline-denied':error?.status===429?'baseline-limited':'baseline-unavailable';
   status=reason==='baseline-timeout'?'timeout':reason==='baseline-denied'?'denied':reason==='baseline-limited'?'limited':'unavailable';
  }
  emit({durationMs:Math.max(0,clock()-started),status,reason,...timing(data)});
  if(active())await delay(signal,1000);
 }
}
// Move an already scheduled ordinary managed cache read forward when a
// current independent baseline has just arrived. Never start another
// concurrent read, bypass a rate-limit deadline, or publish display readiness
// from the baseline response itself. The ordinary poll still validates it.
function earlierManagedPoll(session,now){
 if(session?.managed!==true||session.managedCurrent===true||session.running||!Number.isFinite(session.next)||!Number.isFinite(now)||session.next<=now)return null;
 if((session.limitedUntil??0)>now)return null;
 return now;
}
module.exports={runManagedBaseline,earlierManagedPoll};
