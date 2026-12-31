// Deliberately bounded diagnostic-only client. No broker execution methods.
// Never propagate provider messages, URLs, payloads, account IDs or secrets
// into the report. WebSocket URLs contain a short-lived bearer token.
const API='https://api.topstepx.com/api';
const HUB='wss://rtc.topstepx.com/hubs/';
const RS='\x1e';
const {decodeMarketEvent}=require('./projectxMarketEvents');
const STEPS=['Browser REST preflight','Authentication','Account retrieval','Contract discovery','User WebSocket','User subscription','Market WebSocket','Quote subscription','Live quotes','Live trades'];
const ROUTES=new Set(['Auth/loginKey','Account/search','Contract/search','Contract/searchById','History/retrieveBars','Position/searchOpen','Order/searchOpen','Order/search','Order/searchById','Order/v2/query','Trade/search']);
const METHODS={user:new Set(['SubscribeAccounts','SubscribeOrders','SubscribePositions','SubscribeTrades']),market:new Set(['SubscribeContractQuotes','SubscribeContractTrades','UnsubscribeContractQuotes','UnsubscribeContractTrades'])};
class DiagnosticError extends Error {}
const fault=(message,code=null,retryAfterMs=null)=>Object.assign(new DiagnosticError(message),{code,retryAfterMs});
const safeHubFailure=error=>error instanceof DiagnosticError&&['market-replaced','rate-limited','session-revoked'].includes(error.code)?{code:error.code,...(error.code==='rate-limited'?{retryAfterMs:error.retryAfterMs}: {})}:null;
function hubRetryAfter(value,now=Date.now()){
 const ms=typeof value==='string'&&/^\d+$/.test(value.trim())?Number(value)*1000:typeof value==='string'?Date.parse(value)-now:NaN;
 return Math.max(60000,Math.min(86400000,Number.isFinite(ms)?ms:60000));
}
const safeError=error=>error instanceof DiagnosticError?error.message:'Unexpected diagnostic failure (details withheld)';
function secureOrigin(location,secureContext){
 return !!secureContext&&(location.protocol==='https:'||['localhost','127.0.0.1','[::1]'].includes(location.hostname));
}
function reportText(rows,environment){
 return ['RR Live diagnostics v1','Transport: '+(environment.secure?'secure context':'insecure context'),'Device: '+(environment.mobile?'mobile':'desktop'), 'Market data: '+(environment.live?'live entitlement':'sim entitlement'),'Instrument: '+(environment.symbol==='MNQ'?'MNQ':environment.symbol==='MGC'?'MGC':'ES'),...rows.map(r=>r.label+': '+r.status+(r.detail?' — '+r.detail:'')+(Number.isFinite(r.ms)?' ('+r.ms+' ms)':''))].join('\n');
}
async function post(route,body,token,signal,fetcher=fetch,probe=false){
 if(!ROUTES.has(route))throw fault('Endpoint not permitted');
 const controller=new AbortController();
 const cancel=()=>controller.abort();
 if(signal?.aborted)cancel();
 signal?.addEventListener('abort',cancel,{once:true});
 const timer=setTimeout(cancel,12000);
 try{
  let res;
  try{res=await fetcher(API+'/'+route,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});}
  catch{throw fault(signal?.aborted?'Cancelled':controller.signal.aborted?'REST request timed out':'Browser network request blocked or failed (CSP, CORS or connectivity)');}
  if(probe){await res.body?.cancel().catch(()=>{});return res.status;}
  if(!res.ok)throw fault('HTTP '+res.status);
  let data;
  try{data=await res.json();}catch{throw fault('Invalid JSON response');}
  if(data?.success!==true||data.errorCode!==0)throw fault('Provider rejected request'+(Number.isInteger(data?.errorCode)?' (code '+data.errorCode+')':''));
  return data;
 }catch(error){if(error instanceof DiagnosticError)error.providerReadRoute=route;throw error;}finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
function parseFrames(text){
 if(typeof text!=='string'||text.length>2_000_000||!text.endsWith(RS))throw fault('Invalid SignalR text frame');
 try{return text.split(RS).slice(0,-1).map(s=>JSON.parse(s));}catch{throw fault('Invalid SignalR JSON frame');}
}
// Minimal JSON SignalR transport for the documented skipNegotiation diagnostic.
// Not a general-purpose trading connection. All calls are read-only subscriptions.
function openHub(hub,token,signal,onEvent,WebSocketImpl=WebSocket){
 return new Promise((resolve,reject)=>{
  if(!METHODS[hub]||signal?.aborted){reject(fault('Cancelled or invalid hub'));return;}
  let socket,ready=false,closed=false,seq=0,timer,ping,lastFrame=Date.now(),failure=null,terminal=null;
  // A local SSE heartbeat says nothing about the upstream socket. Probe
  // only a silent server ws transport. A pong is never a price or event.
  let probing=false;
  // Server only: ask sooner than that whether a silent line still answers.
  // The short limit applies only once this line has answered a ping before.
  let quickPing,probeAt=null,answers=false,pingMs=null;
  const inbound=()=>{lastFrame=Date.now();probing=false;probeAt=null;};
  const pong=()=>{answers=true;if(probeAt!==null)pingMs=Date.now()-probeAt;inbound();};
  const probe=()=>{if(probeAt===null)probeAt=Date.now();socket.ping();};
  const pending=new Map();
  function finish(reason){
   if(closed)return;failure=safeError(reason);terminal=safeHubFailure(reason);closed=true;clearTimeout(timer);clearInterval(ping);clearInterval(quickPing);
   signal?.removeEventListener('abort',abort);
   socket?.off?.('pong',pong);
   for(const p of pending.values()){clearTimeout(p.timer);p.reject(reason);}
   pending.clear();
   if(socket&&(socket.readyState===0||socket.readyState===1||socket.readyState===2)){try{if(typeof socket.terminate==='function')socket.terminate();else if(socket.readyState!==2)socket.close();}catch{}}
   if(!ready)reject(reason);
  }
  const abort=()=>finish(fault('Cancelled'));
  const close=()=>finish(fault('Connection closed'));
  function send(message){socket.send(JSON.stringify(message)+RS);}
  const invoke=(method,args=[])=>new Promise((res,rej)=>{
   if(!METHODS[hub].has(method)||closed||!ready){rej(fault('Subscription unavailable'));return;}
   const id=String(++seq),timeout=setTimeout(()=>{pending.delete(id);rej(fault('Subscription acknowledgement timed out'));},8000);
   pending.set(id,{resolve:res,reject:rej,timer:timeout});
   try{send({type:1,invocationId:id,target:method,arguments:args});}catch{clearTimeout(timeout);pending.delete(id);rej(fault('Subscription send failed'));}
  });
  try{socket=new WebSocketImpl(HUB+hub+'?access_token='+encodeURIComponent(token));}
  catch{reject(fault('WebSocket could not be opened'));return;}
  timer=setTimeout(()=>finish(fault('WebSocket handshake timed out')),12000);
  signal?.addEventListener('abort',abort,{once:true});
  socket.onopen=()=>{try{send({protocol:'json',version:1});}catch{finish(fault('SignalR handshake send failed'));}};
  socket.onerror=()=>finish(fault('WebSocket network or origin failure'));
  // Server ws exposes the HTTP upgrade response; browsers intentionally do not.
  if(typeof socket.on==='function')socket.on('unexpected-response',(_request,response)=>{
   const status=response.statusCode;
   const reason=status===429?fault('Market Hub connection limit reached','rate-limited',hubRetryAfter(response.headers?.['retry-after'])):
    status===401||status===403?fault('Provider session rejected','session-revoked'):fault('WebSocket upgrade rejected (HTTP '+(Number.isInteger(status)?status:0)+')');
   finish(reason);response.destroy?.();
  });
  const probeMarket=hub==='market'&&typeof socket.ping==='function'&&typeof socket.on==='function';
  if(probeMarket)socket.on('pong',pong);
  socket.onclose=e=>finish(fault('WebSocket closed (code '+(Number.isInteger(e.code)?e.code:0)+')'));
  socket.onmessage=e=>{
   try{
    inbound();
    for(const frame of parseFrames(e.data)){
     if(!ready){
      if(!frame||typeof frame!=='object'||Array.isArray(frame)||frame.error||Object.keys(frame).length!==0){finish(fault('SignalR handshake rejected'));return;}
      ready=true;clearTimeout(timer);
      ping=setInterval(()=>{
       const quiet=Date.now()-lastFrame;
       if(hub==='user'&&quiet>45000){finish(fault('User stream heartbeat timed out'));return;}
       try{
        if(probeMarket&&quiet>=45000){
         if(probing){finish(fault('Market stream heartbeat timed out'));return;}
         probing=true;probe();
        }
        send({type:6});
       }catch{finish(fault('WebSocket ping failed'));}
      },15000);
      if(probeMarket)quickPing=setInterval(()=>{
       const at=Date.now();
       if(answers&&probeAt!==null&&at-probeAt>=10000){finish(fault('Market stream heartbeat timed out'));return;}
       if(probeAt===null&&at-lastFrame>=4500)try{probe();}catch{finish(fault('WebSocket ping failed'));}
      },5000);
      resolve({invoke,close,health:()=>({silentMs:Math.max(0,Date.now()-lastFrame),answers,pingMs}),isOpen:()=>!closed,failureReason:()=>failure,terminal:()=>terminal});continue;
     }
     if(frame?.type===3){
      const p=pending.get(frame.invocationId);
      if(p){pending.delete(frame.invocationId);clearTimeout(p.timer);if(hub==='market'&&(frame.result===4||frame.result?.errorCode===4||frame.result?.code===4||frame.result==='MarketDataSessionReplaced')){const error=fault('Market data replaced','market-replaced');p.reject(error);finish(error);return;}if(frame.error||typeof frame.result==='number'&&frame.result!==0||frame.result?.success===false)p.reject(fault('Provider rejected subscription'));else p.resolve();}
     }else if(frame?.type===1&&typeof frame.target==='string'){
      onEvent(frame.target,frame.arguments);
      if(frame.target==='GatewayLogout'){finish(fault('Provider session revoked','session-revoked'));return;}
      if(hub==='market'&&frame.target==='GatewayMarketDataReplaced'){finish(fault('Market data replaced','market-replaced'));return;}
     }
     else if(frame?.type===7){finish(fault('Provider closed SignalR connection'));return;}
    }
   }catch{finish(fault('Invalid SignalR message'));}
  };
 });
}
function waitForMarket(events,hub,signal,duration=20000){
 return new Promise(resolve=>{
  let timer;
  const end=()=>{clearInterval(timer);signal?.removeEventListener('abort',end);resolve();};
  if(signal?.aborted){resolve();return;}
  const start=Date.now();
  signal?.addEventListener('abort',end,{once:true});
  timer=setInterval(()=>{if((events.quotes&&events.trades)||!hub.isOpen()||Date.now()-start>=duration)end();},200);
 });
}
async function runDiagnostics({username,apiKey,symbol='MNQ',live=false,secure,signal,onUpdate,fetcher=fetch,WebSocketImpl=WebSocket}){
 const rows=STEPS.map(label=>({label,status:'Not run'}));
 let token=null,userHub=null,marketHub=null;
 const put=(index,status,detail,ms)=>{rows[index]={label:STEPS[index],status,detail,ms};onUpdate(rows.map(r=>({...r})));};
 const step=async(index,fn)=>{
  if(signal?.aborted){put(index,'Cancelled');return null;}
  put(index,'Running');const start=Date.now();
  try{const result=await fn();put(index,'Passed',result?.detail,Date.now()-start);return result;}
  catch(e){put(index,signal?.aborted?'Cancelled':'Failed',safeError(e),Date.now()-start);return null;}
 };
 try{
  await step(0,async()=>({detail:'HTTP '+await post('Auth/loginKey',{},null,signal,fetcher,true)+' (empty request; browser could read response)'}));
  if(!secure){put(1,'Not run','HTTPS or localhost required for credentials');return rows;}
  const auth=await step(1,async()=>{
   const data=await post('Auth/loginKey',{userName:username,apiKey},null,signal,fetcher);
   if(typeof data.token!=='string'||!data.token)throw fault('Missing session token');
   token=data.token;return {detail:'Token received; not included in report'};
  });
  username='';apiKey='';
  if(!auth)return rows;
  let account=null,contract=null;
  await step(2,async()=>{
   const data=await post('Account/search',{onlyActiveAccounts:true},token,signal,fetcher);
   if(!Array.isArray(data.accounts))throw fault('Missing account array');
   account=data.accounts.find(a=>a?.isVisible&&Number.isSafeInteger(a.id))||null;
   return {detail:data.accounts.length+' active account(s); identifiers withheld'};
  });
  await step(3,async()=>{
   const data=await post('Contract/search',{searchText:symbol,live},token,signal,fetcher);
   if(!Array.isArray(data.contracts))throw fault('Missing contract array');
   contract=data.contracts.find(c=>c?.activeContract&&typeof c.id==='string'&&typeof c.name==='string'&&c.name.toUpperCase().startsWith(symbol))||null;
   if(!contract)throw fault('No matching active contract for selected data entitlement');
   return {detail:'Active contract found'};
  });
  await step(4,async()=>{userHub=await openHub('user',token,signal,()=>{},WebSocketImpl);return {detail:'SignalR handshake accepted'};});
  if(userHub)await step(5,async()=>{
   await userHub.invoke('SubscribeAccounts');
   if(account){for(const method of ['SubscribeOrders','SubscribePositions','SubscribeTrades'])await userHub.invoke(method,[account.id]);}
   return {detail:account?'Account and account-specific subscriptions acknowledged':'Account subscription acknowledged; no visible account for further tests'};
  });
  // Close the user hub before opening the market hub; no need to wait for an account change.
  userHub?.close();userHub=null;
  const events={quotes:0,trades:0};
  await step(6,async()=>{marketHub=await openHub('market',token,signal,(target,args)=>{
   if(!contract)return;
   const decoded=decodeMarketEvent(target,args,contract.id);
   events.quotes+=decoded.quotes.length;
   events.trades+=decoded.trades.length;
  },WebSocketImpl);return {detail:'SignalR handshake accepted'};});
  if(marketHub&&contract){
   const sub=await step(7,async()=>{await marketHub.invoke('SubscribeContractQuotes',[contract.id]);return {detail:'Quote subscription acknowledged'};});
   let tradeSub=false;
   try{await marketHub.invoke('SubscribeContractTrades',[contract.id]);tradeSub=true;}catch{}
   if(sub||tradeSub){
    put(8,'Running','Waiting up to 20 seconds');put(9,'Running','Waiting up to 20 seconds');
    const start=Date.now();await waitForMarket(events,marketHub,signal);
    for(const [index,count,ack] of [[8,events.quotes,!!sub],[9,events.trades,tradeSub]]){
     put(index,signal?.aborted?'Cancelled':count?'Passed':!ack?'Failed':'Inconclusive',count?count+' event(s) received; values withheld':!ack?'Subscription not acknowledged':marketHub.isOpen()?'No events observed; market may be closed or entitlement limited':'Connection closed before events arrived',Date.now()-start);
    }
   }else{put(8,'Not run','Quote subscription failed');put(9,'Failed','Trade subscription not acknowledged');}
  }
 }finally{userHub?.close();marketHub?.close();token=null;username='';apiKey='';}
 return rows;
}
module.exports={secureOrigin,reportText,parseFrames,post,openHub,runDiagnostics,STEPS,safeError,safeHubFailure,hubRetryAfter};
