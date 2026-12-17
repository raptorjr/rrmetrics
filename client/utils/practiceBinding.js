// Authentication may overlap read-only managed account recovery, but the
// independent account/contract/book read cannot start before the ordinary
// account-current gate. Event-driven local wait; no new network calls or
// provider polling. Scope loss or cancellation cannot release a late read.
function waitForPracticeBinding({signal,valid,ready,subscribe}){
 return new Promise((resolve,reject)=>{
  let finished=false,off=()=>{};
  const finish=ok=>{if(finished)return;finished=true;signal.removeEventListener('abort',abort);off();ok?resolve():reject(Error('Practice binding unavailable.'));};
  const abort=()=>finish(false);
  const check=()=>{try{if(signal.aborted||!valid())finish(false);else if(ready())finish(true);}catch{finish(false);}};
  if(signal.aborted){abort();return;}
  signal.addEventListener('abort',abort,{once:true});
  try{off=subscribe(check);if(finished)off();else check();}catch{finish(false);}
 });
}
module.exports={waitForPracticeBinding};
