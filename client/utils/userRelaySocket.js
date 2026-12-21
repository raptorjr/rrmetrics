const {createRelayFrameCheck,relayTimingFields}=require('./userRelayTiming');
const trace=require('./tradingDiagnostics');
const {boundedRead,record}=require('./recovery');
// No bearer, connection id only after same-origin cookie-authenticated upgrade.
function readUserRelaySocket(connectionId,signal,onBatch,validate,{Socket=globalThis.WebSocket,origin=globalThis.location?.origin,connectMs=5000}={}){
 const started=performance.now();let stage='socket-upgrade',reason='socket-network',closeCode;
 return boundedRead('mirror-events',signal,connectMs,(child,arm)=>new Promise((resolve,reject)=>{
  let socket,finished=false,sequence=0,connected=false,terminal=false;
  const check=createRelayFrameCheck();
  const stop=(error)=>{if(finished)return;finished=true;child.removeEventListener('abort',cancel);if(socket){socket.onopen=socket.onmessage=socket.onerror=socket.onclose=null;try{socket.close();}catch{}}error?reject(error):resolve();};
  const cancel=()=>stop();
  child.addEventListener('abort',cancel,{once:true});if(child.aborted){cancel();return;}
  try{
   const url=new URL('/api/live/mirror-events-ws',origin);
   if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw Error('Invalid event relay.');
   url.protocol=url.protocol==='https:'?'wss:':'ws:';socket=new Socket(url.href);
   socket.onopen=()=>{if(!child.aborted){stage='socket-subscribe';trace.record('relay-transport',{transport:'websocket',stage:'socket-upgrade',status:'ok',durationMs:performance.now()-started});try{socket.send(JSON.stringify({connectionId}));arm(10000);}catch{reason='socket-send';stop(Error('Invalid event relay.'));}}};
   socket.onmessage=e=>{
    if(finished||child.aborted)return;
    try{
     const frameAt=Date.now(),decodeStarted=performance.now();
     if(typeof e.data!=='string'||e.data.length>2000000)throw Error('Invalid event relay batch.');
     const batch=JSON.parse(e.data);
     if(batch&&Object.hasOwn(batch,'relayError')){
      if(sequence!==0||![400,401,403,404,409,422,429,502].includes(batch.relayError))throw Error('Invalid event relay batch.');
      reason='socket-http';const error=Error('WebSocket stream unavailable (HTTP '+batch.relayError+')');error.status=batch.relayError;error.deviceAuthRequired=error.status===401&&batch.deviceAuthRequired===true;if(error.status===429)error.retryAfterMs=60000;stop(error);return;
     }
     if(terminal||!['connecting','connected','disconnected','revoked'].includes(batch?.status)||!validate(batch)||!batch.relayTiming||!check(batch.relayTiming)||sequence===0&&batch.status!=='connecting'||connected&&batch.status==='connecting')throw Error('Invalid event relay batch.');
     sequence++;if(batch.status==='connecting'){stage='socket-first-frame';arm(120000);}if(batch.status==='connected'){stage='socket-established';connected=true;arm(35000);record('mirror-events','connected');}
     terminal=batch.status==='disconnected'||batch.status==='revoked'||batch.revoked===true;
     trace.record('relay-frame',{transport:'websocket',status:batch.status,...relayTimingFields(batch.relayTiming,frameAt,Math.max(0,performance.now()-decodeStarted)),chunkSequence:sequence,chunkBytes:new TextEncoder().encode(e.data).byteLength,chunkAt:frameAt});
     onBatch(batch);
     if(terminal)stop();
    }catch(error){reason='socket-frame';stop(error);}
   };
   socket.onerror=()=>{reason='socket-network';stop(Error('WebSocket network or origin failure'));};
   socket.onclose=e=>{reason='socket-closed';if(Number.isInteger(e?.code)&&e.code>=1000&&e.code<=4999)closeCode=e.code;stop(terminal?undefined:Error('Provider stream ended'));};
  }catch{reason='socket-constructor';stop(Error('WebSocket could not be opened'));}
 })).catch(error=>{
  if(!signal.aborted)trace.record('relay-transport',{transport:'websocket',stage,status:error?.code==='RR_TIMEOUT'?'timeout':[401,403].includes(error?.status)?'denied':error?.status===429?'limited':'unavailable',reason:error?.code==='RR_TIMEOUT'?'socket-timeout':reason,statusCode:error?.status,closeCode,durationMs:performance.now()-started});
  throw error;
 });
}
// Market events over WebSocket: one subscription message (the same body the
// SSE request carries), then the same JSON frames the SSE stream would send.
// Resolves when the server ends the stream normally, like the SSE reader.
const MARKET_STATUSES=['connecting','connected','disconnected','revoked','replaced','rate-limited'];
function readMarketRelaySocket(body,signal,onBatch,validate,{Socket=globalThis.WebSocket,origin=globalThis.location?.origin,connectMs=5000,maxFrame=8_000_000,onFrame=()=>{}}={}){
 return boundedRead('market-events',signal,connectMs,(child,arm)=>new Promise((resolve,reject)=>{
  let socket,finished=false,frames=0;
  const stop=(error)=>{if(finished)return;finished=true;child.removeEventListener('abort',cancel);if(socket){socket.onopen=socket.onmessage=socket.onerror=socket.onclose=null;try{socket.close();}catch{}}error?reject(error):resolve();};
  const cancel=()=>stop();
  child.addEventListener('abort',cancel,{once:true});if(child.aborted){cancel();return;}
  try{
   const url=new URL('/api/live/market-events-ws',origin);
   if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw Error('Invalid event relay.');
   url.protocol=url.protocol==='https:'?'wss:':'ws:';socket=new Socket(url.href);
   socket.onopen=()=>{if(child.aborted)return;try{socket.send(JSON.stringify(body));arm(120000);}catch{stop(Error('Invalid event relay.'));}};
   socket.onmessage=e=>{
    if(finished||child.aborted)return;
    try{
     if(typeof e.data!=='string'||e.data.length>maxFrame)throw Error('Event relay frame exceeds limit.');
     const batch=JSON.parse(e.data);
     if(batch&&Object.hasOwn(batch,'relayError')){
      if(frames!==0||![400,401,403,404,409,422,429,502].includes(batch.relayError))throw Error('Invalid event relay batch.');
      const error=Error('WebSocket stream unavailable (HTTP '+batch.relayError+')');error.status=batch.relayError;error.deviceAuthRequired=error.status===401&&batch.deviceAuthRequired===true;if(error.status===429)error.retryAfterMs=60000;stop(error);return;
     }
     if(!MARKET_STATUSES.includes(batch?.status)||!validate(batch))throw Error('Invalid event relay batch.');
     frames++;onFrame(frames);
     if(batch.status==='connected'){arm(35000);record('market-events','connected');}
     onBatch(batch);
    }catch(error){stop(error);}
   };
   socket.onerror=()=>stop(Error('WebSocket network or origin failure'));
   // 1000 = the server finished the stream, as when an SSE response ends.
   socket.onclose=e=>stop(e?.code===1000?undefined:Error('Provider stream ended'));
  }catch{stop(Error('WebSocket could not be opened'));}
 }));
}
module.exports={readUserRelaySocket,readMarketRelaySocket};
