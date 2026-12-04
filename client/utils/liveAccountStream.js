// A User hub connection per selected account, same ephemeral token as market
// data. Events only invalidate the REST view; no assumptions about delta
// payloads, timestamps, zero-size position deletion or order lifecycle.
const EVENTS=new Set(['GatewayUserAccount','GatewayUserOrder','GatewayUserPosition','GatewayUserTrade']);
function watchAccount({open,accountId,signal,changed,status,retryMs=5000,checkMs=1000}){
 let closed=false,hub=null,attempt=null,timer=null,delay=retryMs;
 const clear=()=>{clearTimeout(timer);timer=null;};
 const stop=()=>{if(closed)return;closed=true;clear();attempt?.abort();hub?.close();hub=null;signal?.removeEventListener('abort',stop);};
 function later(fn,ms){clear();timer=setTimeout(fn,ms);timer.unref?.();}
 function lost(){
  if(closed)return;
  attempt?.abort();hub?.close();hub=null;
  status('reconnecting');
  later(connect,delay);delay=Math.min(30000,delay*2);
 }
 function check(){if(closed)return;if(!hub?.isOpen())lost();else later(check,checkMs);}
 async function connect(){
  if(closed||signal?.aborted)return;
  const controller=new AbortController();attempt=controller;
  try{
   const next=await open(controller.signal,(target)=>{
    if(!closed&&attempt===controller&&!controller.signal.aborted&&EVENTS.has(target))changed();
   });
   if(closed||attempt!==controller||controller.signal.aborted){next.close();return;}
   hub=next;
   await hub.invoke('SubscribeAccounts');
   for(const method of ['SubscribeOrders','SubscribePositions','SubscribeTrades'])await hub.invoke(method,[accountId]);
   if(closed||attempt!==controller||controller.signal.aborted)return;
   if(!hub.isOpen())throw Error('User stream closed');
   delay=retryMs;status('connected');changed();later(check,checkMs);
  }catch{if(!closed&&attempt===controller)lost();}
 }
 if(signal?.aborted){stop();return stop;}
 signal?.addEventListener('abort',stop,{once:true});
 status('connecting');void connect();
 return stop;
}
module.exports={watchAccount};
