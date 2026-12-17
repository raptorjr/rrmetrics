// Read-only, fixed-length communication diagnostic. No trading endpoints,
// keys, identities or provider payloads. All times are local monotonic or
// explicitly labelled wall-clock differences, never authorization evidence.
const {FRAMES,balancedSample}=require('./relayProbePlan');
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=86400000;
const round=v=>Math.round(v*1000)/1000;
function createProbeDecoder({mono=()=>performance.now(),wall=Date.now,onFrame=()=>{},balanced=false}={}){
 let buffer='',sequence=0,chunkSequence=0,first=null,last=null;
 const decoder=new TextDecoder(),frames=[];
 function push(bytes,{chunkMono=mono(),chunkAt=wall(),loopLagMs=0}={}){
  chunkSequence++;buffer+=decoder.decode(bytes,{stream:true});
  if(buffer.length>262144)throw Error('Invalid probe stream');
  let match;
  while((match=/\r?\n\r?\n/.exec(buffer))){
   const frame=buffer.slice(0,match.index);buffer=buffer.slice(match.index+match[0].length);
   const data=frame.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');
   if(!data)continue;
   accept(data,{chunkMono,chunkAt,loopLagMs,chunkBytes:bytes.byteLength});
  }
 }
 function accept(data,{chunkMono=mono(),chunkAt=wall(),loopLagMs=0,chunkBytes=0}={}){
   const f=JSON.parse(data),n=sequence+1,sample=balanced?balancedSample(n):null;
   if(f?.version!==(balanced?2:1)||f.sequence!==n||n>FRAMES+1||f.kind!==(n===FRAMES+1?'complete':'sample')||!Number.isSafeInteger(f.preparedAt)||f.preparedAt<=0||!finite(f.elapsedMs)||!finite(f.scheduleLateMs)||n===1&&f.previousWriteMs!==null||n>1&&!finite(f.previousWriteMs)||typeof f.padding!=='string'||f.padding.length!==(sample?.padding??(n<=FRAMES&&n%2===0?2048:0))||last&&f.elapsedMs<last.serverElapsedMs)throw Error('Invalid probe frame');
   const receivedMono=mono(),row={sequence:n,serverElapsedMs:round(f.elapsedMs),serverPreparedAt:f.preparedAt,serverScheduleLateMs:round(f.scheduleLateMs),previousWriteMs:f.previousWriteMs===null?null:round(f.previousWriteMs),clientChunkAt:chunkAt,clientDecodeAt:wall(),chunkSequence,chunkBytes,...(sample?{phase:sample.phase,paddingBytes:sample.padding}:{}),chunkToDecodeMs:round(Math.max(0,receivedMono-chunkMono)),wallDeltaMs:wall()-f.preparedAt,loopLagMs:round(Math.max(0,loopLagMs))};
   if(!first)first={mono:receivedMono,server:f.elapsedMs};
   row.relativeDelayMs=round((receivedMono-first.mono)-(f.elapsedMs-first.server));
   if(last)row.intervalDifferenceMs=round((receivedMono-last.mono)-(f.elapsedMs-last.serverElapsedMs));
   frames.push(row);last={...row,mono:receivedMono};sequence=n;onFrame(n);
 }
 function message(data,meta){if(typeof data!=='string'||data.length>8192)throw Error('Invalid probe message');chunkSequence++;accept(data,{...meta,chunkBytes:new TextEncoder().encode(data).byteLength});}
 function finish(){return {complete:sequence===FRAMES+1&&buffer.trim()==='',frames:frames.slice()};}
 return {push,message,finish};
}
async function runRelayProbe({signal,onFrame,fetcher=fetch,mono=()=>performance.now(),wall=Date.now,balanced=false}={}){
 const start=mono(),controller=new AbortController(),abort=()=>controller.abort();
 signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 const timeout=setTimeout(abort,25000);let reader=null,maxLoopLagMs=0,lagSinceFrame=0,lastTick=mono(),status='error',headerMs=null;
 const loop=setInterval(()=>{const at=mono(),lag=Math.max(0,at-lastTick-50);lastTick=at;maxLoopLagMs=Math.max(maxLoopLagMs,lag);lagSinceFrame=Math.max(lagSinceFrame,lag);},50);
 const decoder=createProbeDecoder({mono,wall,onFrame,balanced});
 const path=balanced?'/api/live/relay-probe-balanced':'/api/live/relay-probe';
 try{
  const response=await fetcher(path,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:'{}',signal:controller.signal});
  headerMs=round(mono()-start);
  if(!response.ok){status=response.status===401||response.status===403?'denied':response.status===429?'busy':'error';}
  else if(response.body&&response.headers.get('content-type')?.includes('text/event-stream')){
   reader=response.body.getReader();
   while(!controller.signal.aborted){
    const {done,value}=await reader.read(),chunkMono=mono(),chunkAt=wall();
    if(done)break;
    const lag=Math.max(lagSinceFrame,chunkMono-lastTick-50,0);maxLoopLagMs=Math.max(maxLoopLagMs,lag);lagSinceFrame=0;
    decoder.push(value,{chunkMono,chunkAt,loopLagMs:lag});
   }
   status=decoder.finish().complete?'complete':'incomplete';
  }
 }catch{status='error';}
 finally{clearTimeout(timeout);clearInterval(loop);signal?.removeEventListener('abort',abort);if(reader){void reader.cancel().catch(()=>{});try{reader.releaseLock();}catch{}}}
 if(controller.signal.aborted)status=signal?.aborted?'cancelled':'timeout';
 const {frames,complete}=decoder.finish(),protocol=typeof performance!=='undefined'?performance.getEntriesByType?.('resource').filter(x=>{try{return new URL(x.name) .pathname===path&&x.startTime>=start-5;}catch{return false;}}).at(-1)?.nextHopProtocol:null;
 const allowedProtocol=['http/1.1','h2','h3','http/1.0'];
 return {schema:'rr-relay-probe-v1',status,complete:status==='complete'&&complete,headerMs,durationMs:round(mono()-start),maxLoopLagMs:round(maxLoopLagMs),protocol:allowedProtocol.includes(protocol)?protocol:null,frames};
}
module.exports={createProbeDecoder,runRelayProbe,FRAMES};
