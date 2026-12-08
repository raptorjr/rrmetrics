// Background collection only for displayed, enrolled deliveries.
const ARCHIVE_INTERVAL=20000;
function createSelectedMarketArchiveScheduler({request,signal,selected,ready,canRun,onUpdate,interval=ARCHIVE_INTERVAL,schedule=setTimeout,cancel=clearTimeout}){
 let timer=null,stopped=false,running=false,cursor=0;
 const alive=()=>!stopped&&!signal.aborted;
 function queue(delay=interval){if(alive()&&timer===null)timer=schedule(()=>{timer=null;void step();},delay);}
 async function step(){
  if(!alive()||running)return;
  let delay=interval;
  if(!canRun()){queue();return;}
  const eligible=selected().filter(ready);
  if(!eligible.length){queue();return;}
  const item=eligible[cursor++%eligible.length];running=true;
  try{
   const r=await request(item.key);
   if(!alive()||!selected().some(x=>x.key===item.key))return;
   if(r?.contractId!==item.key||!['backfill','forward','idle','not-selected'].includes(r.status))throw Error('Invalid archive status.');
   if(r.status!=='not-selected'&&(!Number.isSafeInteger(r.backfillBefore)||r.backfillBefore<0||typeof r.backfillDone!=='boolean'||!Number.isSafeInteger(r.forwardUntil)||r.forwardUntil<0))throw Error('Invalid archive progress.');
   onUpdate(item.displaySymbol,r);
  }catch(error){
   if(alive()&&selected().some(x=>x.key===item.key)){
    if(error.status===429)delay=Math.max(interval,Math.min(86400000,error.retryAfterMs||interval));
    else{onUpdate(item.displaySymbol,{status:'unavailable'});delay=Math.max(interval,60000);if([401,403,404].includes(error.status)){stop();return;}}
   }
  }finally{running=false;queue(delay);}
 }
 function stop(){stopped=true;if(timer!==null){cancel(timer);timer=null;}signal.removeEventListener('abort',stop);}
 signal.addEventListener('abort',stop,{once:true});
 return {start:()=>queue(),stop,step};
}
module.exports={createSelectedMarketArchiveScheduler,ARCHIVE_INTERVAL};
