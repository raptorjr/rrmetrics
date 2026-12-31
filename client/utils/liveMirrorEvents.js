// Same-origin market/account relay; the provider bearer never enters the browser.
function streamReason(value){
 if(typeof value!=='string')return 'Provider stream ended';
 const allowed=['Cancelled','Connection closed','Subscription unavailable','Subscription acknowledgement timed out','Subscription send failed','WebSocket could not be opened','WebSocket handshake timed out','SignalR handshake send failed','WebSocket network or origin failure','SignalR handshake rejected','User stream heartbeat timed out','Market stream heartbeat timed out','Prices from TopstepX have stopped','WebSocket ping failed','Provider rejected subscription','Provider closed SignalR connection','Invalid SignalR message','Unexpected diagnostic failure (details withheld)','Provider stream ended','Market data replaced','Market Hub connection limit reached','Provider session revoked','Provider session rejected','Stored provider session renewed','Market event buffer overflow or invalid trade payload','Invalid event relay.','Invalid event relay batch.','Event relay frame exceeds limit.'];
 return allowed.includes(value)||/^WebSocket closed \(code \d{1,5}\)$/.test(value)||/^WebSocket stream unavailable \(HTTP \d{3}\)$/.test(value)?value:'Provider stream unavailable (details withheld)';
}
const {boundedRead,record}=require('./recovery');
const {createRelayFrameCheck,relayTimingFields}=require('./userRelayTiming');
const tradingTrace=require('./tradingDiagnostics');
const {readUserRelaySocket,readMarketRelaySocket}=require('./userRelaySocket');
// After a market socket fails before its first frame, use SSE for a while
// instead of paying the failed upgrade on every reconnect.
const MARKET_SOCKET_RETRY_MS=5*60_000;let marketSocketUnavailableUntil=0;
function readLiveEvents(action,key,body,signal,onBatch,validate,fetcher=fetch){
 return boundedRead(action,signal,120000,(child,arm)=>consume(action,key,body,child,batch=>{
  if(batch.status==='connected'){arm(35000);record(action,'connected');}
  onBatch(batch);
 },validate,fetcher));
}
async function consume(action,key,body,signal,onBatch,validate,fetcher){
 if(!['mirror-events','market-events'].includes(action)||key!=null&&!/^[a-f0-9]{64}$/.test(key||''))throw Error('Live access required.');
 const response=await fetcher('/api/live/'+action,{method:'POST',headers:{'Content-Type':'application/json',...(key?{'X-RR-Live-Key':key}:{})},body:JSON.stringify({...body,transport:'websocket'}),credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
 if(!response.ok){const e=Error('WebSocket stream unavailable (HTTP '+response.status+')');e.status=response.status;e.deviceAuthRequired=response.status===401&&response.headers?.get('X-RR-Device-Auth')==='required';if(response.status===429){let data;try{data=await response.json();}catch{}const retry=data?.retryAfterMs;e.retryAfterMs=Number.isFinite(retry)&&retry>0&&retry<=86400000?Math.max(60000,retry):require('./liveDiagnostics').hubRetryAfter(response.headers.get('Retry-After'));}throw e;}
 if(!response.body||!response.headers.get('content-type')?.includes('text/event-stream'))throw Error('Invalid event relay.');
 const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',chunkSequence=0;const checkRelay=createRelayFrameCheck();
 const abort=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener('abort',abort,{once:true});
 if(signal.aborted)abort();
 try{
  while(!signal.aborted){
   const readStarted=performance.now(),{done,value}=await reader.read(),chunkMono=performance.now(),chunkAt=Date.now();if(done)break;
   chunkSequence++;
   buffer+=decoder.decode(value,{stream:true});
   if(buffer.length>(action==='market-events'&&body.snapshotMinutes===1440?8_000_000:2_000_000))throw Error('Event relay frame exceeds limit.');
   let match;
   while((match=/\r?\n\r?\n/.exec(buffer))){
    const frame=buffer.slice(0,match.index);buffer=buffer.slice(match.index+match[0].length);
    const data=frame.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');
    if(!data)continue;
    const frameAt=Date.now(),decodeStarted=performance.now();
    const batch=JSON.parse(data);
    if(!['connecting','connected','disconnected','revoked',...(action==='market-events'?['replaced','rate-limited']:[])].includes(batch?.status)||!validate(batch))throw Error('Invalid event relay batch.');
    if(action==='mirror-events'&&!checkRelay(batch.relayTiming))throw Error('Invalid event relay batch.');
    if(!signal.aborted){
     if(action==='mirror-events'&&batch.relayTiming)tradingTrace.record('relay-frame',{transport:'sse',status:batch.status,...relayTimingFields(batch.relayTiming,frameAt,Math.max(0,performance.now()-decodeStarted)),chunkSequence,chunkBytes:value.byteLength,chunkAt,chunkWaitMs:Math.max(0,chunkMono-readStarted),chunkToDecodeMs:Math.max(0,performance.now()-chunkMono)});
     onBatch(batch);
    }
   }
  }
 }finally{signal.removeEventListener('abort',abort);abort();reader.releaseLock();}
}
async function readMirrorEvents(key,connectionId,signal,onBatch,fetcher=fetch,{preferSocket=false,onTransport=()=>{},Socket=globalThis.WebSocket,origin=globalThis.location?.origin,connectMs=5000}={}){
 const validate=b=>Array.isArray(b.trades)&&typeof b.dirty==='boolean'&&(b.orders===undefined||Array.isArray(b.orders)&&b.orders.length<=1000)&&(b.positions===undefined||Array.isArray(b.positions)&&b.positions.length<=1000);
 if(preferSocket&&key==null&&Socket&&origin){
  let published=false;onTransport('websocket');
  try{return await readUserRelaySocket(connectionId,signal,b=>{published=true;onBatch(b);},validate,{Socket,origin,connectMs});}
  catch(error){
   // Never splice two relay epochs after publishing a frame. The caller
   // invalidates its baseline and starts a new generation before retry.
   if(published||signal.aborted||[400,401,403,404,409,422,429].includes(error?.status))throw error;
   tradingTrace.record('relay-transport',{transport:'sse',stage:'socket-fallback',status:'connecting'});
  }
 }
 if(signal.aborted)return;
 onTransport('sse');
 return readLiveEvents('mirror-events',key,{connectionId},signal,onBatch,validate,fetcher);
}
const tick=t=>t&&Number.isFinite(t.ms)&&Number.isFinite(t.price)&&Number.isFinite(t.volume)&&t.volume>0;
const quote=q=>q===null||q&&Number.isFinite(q.ms)&&Number.isFinite(q.price)&&(q.previousClose===undefined||Number.isFinite(q.previousClose)&&q.previousClose>0);
const continuityEpoch=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const safeMs=v=>Number.isSafeInteger(v)&&v>=0;
const minuteMs=v=>safeMs(v)&&v%60000===0;
function validObservedBars(bars,limit=120){
 if(!Array.isArray(bars)||bars.length>limit)return false;
 let previous=-1;
 return bars.every(b=>{const ms=b?.time*1000;if(!minuteMs(ms)||ms<=previous||![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high))return false;previous=ms;return true;});
}
function validMinuteSnapshot(s,limit=120){
 if(s===null)return true;
 if(!s||!continuityEpoch(s.epoch)||!safeMs(s.sequence)||!safeMs(s.observedSinceMs)||!minuteMs(s.retainedFromMs)||!minuteMs(s.candidateFromMs)||!safeMs(s.capturedAtMs)||s.observedSinceMs>s.capturedAtMs||s.retainedFromMs>s.capturedAtMs||s.candidateFromMs!==Math.max(s.retainedFromMs,Math.floor(s.observedSinceMs/60000)*60000+60000)||typeof s.invalid!=='boolean'||(s.lastTradeMs!==null&&(!safeMs(s.lastTradeMs)||s.lastTradeMs<s.observedSinceMs||s.lastTradeMs>s.capturedAtMs))||!Array.isArray(s.bars)||s.bars.length>limit)return false;
 let previous=-1;
 return s.bars.every(b=>{const ms=b?.time*1000;if(!minuteMs(ms)||ms<=previous||ms<s.retainedFromMs||ms>s.capturedAtMs||![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high))return false;previous=ms;return true;});
}
const ms=v=>Number.isSafeInteger(v)&&v>=0;
const FEED_STATES=['live','checking','quiet','stopped'];
const validFeed=(f,allowed)=>f===undefined||!!f&&(f.line===null||!!f.line&&typeof f.line.answers==='boolean'&&Number.isFinite(f.line.silentMs)&&(f.line.pingMs===null||Number.isFinite(f.line.pingMs)))&&Array.isArray(f.contracts)&&f.contracts.length<=12&&f.contracts.every(c=>allowed.has(c?.contractId)&&FEED_STATES.includes(c.state)&&(c.quote==null||ms(c.quote.ms)&&quote(c.quote))&&(c.trade==null||ms(c.trade.ms)&&Number.isFinite(c.trade.price)));
function readMarketEvents(key,connectionId,contractIds,signal,onBatch,fetcher=fetch,{continuity=false,view,snapshotMinutes,preferSocket=false,Socket=globalThis.WebSocket,origin=globalThis.location?.origin,connectMs=5000,onTransport=()=>{},now=Date.now}={}){
 const limit=snapshotMinutes===1440?1440:120;
 const allowed=new Set(contractIds);let baselineSeen=false;
 const validContinuity=b=>{
  if(!continuity)return true;
  if(b.status==='connected'&&!baselineSeen){
   if(b.continuity!==1||!Array.isArray(b.snapshots)||b.snapshots.length!==allowed.size||new Set(b.snapshots.map(s=>s?.contractId)).size!==allowed.size||!b.snapshots.every(s=>allowed.has(s?.contractId)&&validMinuteSnapshot(s.snapshot,limit)))return false;
   baselineSeen=true;
  }else if(b.snapshots!==undefined||b.continuity!==undefined)return false;
  if(!b.events.every(e=>e.trades.every(t=>continuityEpoch(t.epoch)&&Number.isSafeInteger(t.sequence)&&t.sequence>0)))return false;
  if(b.status==='connected'&&b.continuity!==1){
   const traded=b.events.filter(e=>e.trades.length);
   if(!Array.isArray(b.updates)||b.updates.length!==traded.length||new Set(b.updates.map(u=>u?.contractId)).size!==traded.length||!b.updates.every(u=>{
    const e=traded.find(e=>e.contractId===u?.contractId),s=u?.update;
    if(!e)return false;
    if(s===null)return true;
    return s&&continuityEpoch(s.epoch)&&safeMs(s.sequence)&&typeof s.invalid==='boolean'&&validObservedBars(s.bars,limit)&&s.bars.every(bar=>e.trades.some(t=>Math.floor(t.ms/60000)*60===bar.time));
   }))return false;
  }else if(b.updates!==undefined)return false;
  return true;
 };
 const body={connectionId,contractIds,...(continuity?{continuity:1,...(view?{view}:{}),...(snapshotMinutes===1440?{snapshotMinutes}:{})}:{})};
 const validate=b=>typeof b.revoked==='boolean'&&typeof b.overflow==='boolean'&&validFeed(b.feed,allowed)&&(b.replaced===undefined||typeof b.replaced==='boolean')&&(b.status!=='rate-limited'||Number.isFinite(b.retryAfterMs)&&b.retryAfterMs>0&&b.retryAfterMs<=86400000)&&Array.isArray(b.events)&&b.events.length<=12&&b.events.every(e=>allowed.has(e?.contractId)&&Array.isArray(e.trades)&&e.trades.length<=10000&&e.trades.every(tick)&&quote(e.quote)&&(e.referenceQuote===undefined||e.referenceQuote!==null&&quote(e.referenceQuote)&&Number.isFinite(e.referenceQuote.previousClose)&&e.referenceQuote.previousClose>0))&&validContinuity(b);
 // WebSocket first (no SSE burst stalls); SSE when the socket is unavailable.
 // Never splice two streams after a frame was published: the caller restarts.
 if(preferSocket&&key==null&&Socket&&origin&&now()>=marketSocketUnavailableUntil){
  return (async()=>{
   let published=false;onTransport('websocket');
   try{return await readMarketRelaySocket(body,signal,b=>{published=true;onBatch(b);},validate,{Socket,origin,connectMs,maxFrame:snapshotMinutes===1440?8_000_000:2_000_000});}
   catch(error){
    if(published||signal.aborted||[400,401,403,404,409,422,429].includes(error?.status))throw error;
    marketSocketUnavailableUntil=now()+MARKET_SOCKET_RETRY_MS;
   }
   if(signal.aborted)return;
   onTransport('sse');
   return readLiveEvents('market-events',key,body,signal,onBatch,validate,fetcher);
  })();
 }
 onTransport('sse');
 return readLiveEvents('market-events',key,body,signal,onBatch,validate,fetcher);
}
// Best effort explicit release; a lost request is bounded by server grace.
function releaseMarketView(connectionId,view,fetcher=fetch){
 return fetcher('/api/live/market-view-release',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId,view}),credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',keepalive:true}).catch(()=>{});
}
function mergeStreamTrades(previous,incoming,allowed,max=1000){
 const map=new Map(previous.filter(t=>allowed.has(t.accountId)).map(t=>[t.accountId+':'+t.id,t]));
 for(const t of incoming){
  if(!t||!allowed.has(t.accountId)||!Number.isSafeInteger(t.id)||!Number.isFinite(t.price)||!Number.isFinite(Date.parse(t.creationTimestamp)))continue;
  const k=t.accountId+':'+t.id;map.delete(k);map.set(k,t);
 }
 const rows=[...map.values()],truncated=rows.length>max;
 return {rows:rows.slice(-max),truncated};
}
// Observation only: separate browser and server clocks.
const eventKinds=['account','order','position','trade'];
const nonnegative=v=>Number.isSafeInteger(v)&&v>=0;
const positiveTime=v=>Number.isSafeInteger(v)&&v>0;
const orderReasons=['argumentShape','ambiguousEnvelope','id','accountId','accountScope','contractId','updateTimestamp','status','size','type','side','limitPrice','stopPrice','trailPrice','filledPrice','fillVolume','fillVolumeRange','requiredPrice','parentOrderId','linkedOrderId'];
const orderFields=['id','accountId','contractId','symbolId','creationTimestamp','updateTimestamp','status','type','side','size','limitPrice','stopPrice','trailPrice','filledPrice','fillVolume','parentOrderId','linkedOrderId'];
const orderWrappers=['data','order','payload','result'];
const fieldKinds=['missing','null','array','object','number','string','boolean','other'];
function sanitizeOrderShape(s){
 if(!s||!fieldKinds.includes(s.kind))return null;
 const out={kind:s.kind};
 if(s.kind==='object'){
  out.fields=Object.fromEntries(orderFields.map(k=>[k,fieldKinds.includes(s.fields?.[k])?s.fields[k]:'other']));
  out.wrappers=Object.fromEntries(orderWrappers.map(k=>[k,fieldKinds.includes(s.wrappers?.[k])?s.wrappers[k]:'other']));
  out.unknownFieldCount=nonnegative(s.unknownFieldCount)?s.unknownFieldCount:null;
 }
 return out;
}
function sanitizeOrderRejections(samples){
 if(!Array.isArray(samples))return null;
 return samples.slice(-3).filter(s=>s&&fieldKinds.includes(s.argumentKind)&&Array.isArray(s.reasons)&&Array.isArray(s.arguments)).map(s=>({
  reasons:orderReasons.filter(r=>s.reasons.includes(r)),...([1,2,3,4,5,6,7,8].includes(s.orderStatus)?{orderStatus:s.orderStatus}:{}),...([1,2,3,4,5,6,7].includes(s.orderType)?{orderType:s.orderType}:{}),argumentKind:s.argumentKind,argumentCount:nonnegative(s.argumentCount)?s.argumentCount:null,
  arguments:s.arguments.slice(0,4).map(sanitizeOrderShape).filter(Boolean),
  nested:Object.fromEntries(orderWrappers.map(k=>[k,sanitizeOrderShape(s.nested?.[k])]).filter(([,v])=>v))
 }));
}
function userStreamDiagnostics(previous,batch,receivedAt=Date.now()){
 const d=batch?.diagnostics;
 if(!d||!eventKinds.every(k=>nonnegative(d.counts?.[k]))||!nonnegative(batch.count)||eventKinds.reduce((sum,k)=>sum+d.counts[k],0)!==batch.count||!nonnegative(d.unrecognizedCount)||!nonnegative(d.subscribedAccountCount)||!nonnegative(batch.rejectedTrades)||batch.rejectedTrades>d.counts.trade)return previous??null;
 if(batch.count===0?(d.lastEventKind!==null||batch.lastEventAt!==null):(!eventKinds.includes(d.lastEventKind)||!d.counts[d.lastEventKind]||!positiveTime(batch.lastEventAt)))return previous??null;
 if(previous&&(batch.count<previous.count||eventKinds.some(k=>d.counts[k]<previous.counts[k])))return previous;
 return {count:batch.count,counts:Object.fromEntries(eventKinds.map(k=>[k,d.counts[k]])),lastEventKind:d.lastEventKind,lastEventAt:batch.lastEventAt,lastEventReceivedAt:batch.count>(previous?.count??0)?receivedAt:previous?.lastEventReceivedAt??null,lastRelayAt:receivedAt,unrecognizedCount:d.unrecognizedCount,subscribedAccountCount:d.subscribedAccountCount,rejectedTrades:batch.rejectedTrades,rejectedOrders:nonnegative(batch.rejectedOrders)?batch.rejectedOrders:null,...(nonnegative(batch.rejectedPositions)?{rejectedPositions:batch.rejectedPositions}:{}),orderRejectionSamples:sanitizeOrderRejections(batch.orderRejectionSamples)};
}
module.exports={resetMarketSocketPreference:()=>{marketSocketUnavailableUntil=0;},readMirrorEvents,readMarketEvents,releaseMarketView,mergeStreamTrades,streamReason,userStreamDiagnostics};
