const {runRelayProbe,createProbeDecoder}=require('./relayProbe');
const {FRAMES,ECHOES}=require('./relayProbePlan');
const round=x=>Math.round(x*1000)/1000;
const stats=values=>{const v=values.filter(Number.isFinite).sort((a,b)=>a-b);return v.length?{count:v.length,p50:v[Math.ceil(v.length*.5)-1],p95:v[Math.ceil(v.length*.95)-1],max:v.at(-1)}:null;};
function summarize(report){
 const rows=report.frames.filter(f=>f.sequence<=FRAMES);
 return {samples:rows.length,wallDeltaMs:stats(rows.map(f=>f.wallDeltaMs)),relativeDelayMs:stats(rows.map(f=>f.relativeDelayMs)),intervalAbsMs:stats(rows.map(f=>Math.abs(f.intervalDifferenceMs))),over200Relative:rows.filter(f=>f.relativeDelayMs>200).length,byPhase:['burst-first','burst-second','isolated'].map(phase=>({phase,small:stats(rows.filter(f=>f.phase===phase&&f.paddingBytes===0).map(f=>f.wallDeltaMs)),large:stats(rows.filter(f=>f.phase===phase&&f.paddingBytes===2048).map(f=>f.wallDeltaMs))})),echoRttMs:stats((report.echoes??[]).map(e=>e.rttMs))};
}
function runSocketProbe({signal,onFrame,mono=()=>performance.now(),wall=Date.now,Socket=globalThis.WebSocket,origin=globalThis.location?.origin}={}){
 return new Promise(resolve=>{
  const start=mono(),echoes=[];let ws,headerMs=null,done=false,maxLoopLagMs=0,lastTick=mono(),lagSince=0,pending=null,settled=false;
  const d=createProbeDecoder({mono,wall,onFrame,balanced:true});
  const loop=setInterval(()=>{const at=mono(),lag=Math.max(0,at-lastTick-50);lastTick=at;lagSince=Math.max(lagSince,lag);maxLoopLagMs=Math.max(maxLoopLagMs,lag);},50);
  const timeout=setTimeout(()=>finish('timeout'),25000);
  function finish(status){
   if(settled)return;settled=true;clearTimeout(timeout);clearInterval(loop);signal?.removeEventListener('abort',cancel);
   if(ws){ws.onopen=ws.onmessage=ws.onerror=ws.onclose=null;try{ws.close();}catch{}}
   const result=d.finish();resolve({status,complete:status==='complete'&&result.complete&&echoes.length===ECHOES,headerMs,durationMs:round(mono()-start),maxLoopLagMs:round(maxLoopLagMs),protocol:null,frames:result.frames,echoes});
  }
  const cancel=()=>finish('cancelled');
  function ping(){pending={sequence:echoes.length+1,at:mono()};ws.send(JSON.stringify({ping:pending.sequence}));}
  signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted){cancel();return;}
  try{
   const url=new URL('/api/live/relay-probe-ws',origin);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw Error('Secure origin required');
   url.protocol=url.protocol==='https:'?'wss:':'ws:';ws=new Socket(url.href);
   ws.onopen=()=>{headerMs=round(mono()-start);};
   ws.onmessage=e=>{
    try{
     const chunkMono=mono(),chunkAt=wall(),lag=Math.max(lagSince,chunkMono-lastTick-50,0);lagSince=0;maxLoopLagMs=Math.max(maxLoopLagMs,lag);
     if(typeof e.data!=='string'||e.data.length>8192)throw Error('Invalid probe');
     if(!done){d.message(e.data,{chunkMono,chunkAt,loopLagMs:lag});done=d.finish().complete;if(done)ping();return;}
     const p=JSON.parse(e.data);if(!pending||p.pong!==pending.sequence||!Number.isFinite(p.serverMs)||p.serverMs<0||p.serverMs>20000)throw Error('Invalid echo');
     echoes.push({sequence:p.pong,rttMs:round(chunkMono-pending.at),serverMs:round(p.serverMs)});pending=null;
     if(echoes.length===ECHOES)finish('complete');else ping();
    }catch{finish('error');}
   };
   ws.onerror=()=>finish('error');ws.onclose=()=>finish('incomplete');
  }catch{finish('unavailable');}
 });
}
async function httpEchoes(signal,fetcher,mono){
 const echoes=[];
 for(let i=1;i<=ECHOES&&!signal?.aborted;i++){
  const c=new AbortController(),abort=()=>c.abort(),timer=setTimeout(abort,3000);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  try{const start=mono(),r=await fetcher('/api/live/relay-probe-echo',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:'{}',signal:c.signal});if(!r.ok||(await r.json())?.ok!==true)break;echoes.push({sequence:i,rttMs:round(mono()-start)});}
  catch{break;}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 }
 return echoes;
}
async function runRelayComparison({signal,onFrame=()=>{},fetcher=fetch,mono=()=>performance.now(),wall=Date.now,Socket,origin}={}){
 const sse=await runRelayProbe({signal,balanced:true,fetcher,mono,wall,onFrame:n=>onFrame('SSE',n)});
 sse.echoes=sse.complete?await httpEchoes(signal,fetcher,mono):[];
 const websocket=await runSocketProbe({signal,mono,wall,Socket,origin,onFrame:n=>onFrame('WebSocket',n)});
 return {schema:'rr-relay-comparison-v1',status:signal?.aborted?'cancelled':sse.complete&&websocket.complete&&sse.echoes.length===ECHOES?'complete':'incomplete',complete:sse.complete&&websocket.complete&&sse.echoes.length===ECHOES,sse,websocket,summary:{sse:summarize(sse),websocket:summarize(websocket)}};
}
module.exports={runRelayComparison,runSocketProbe,summarize};
