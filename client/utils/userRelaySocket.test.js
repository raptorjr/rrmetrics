const {test}=require('node:test'),assert=require('node:assert/strict');const {readMirrorEvents}=require('./liveMirrorEvents');
const frame=(sequence,status)=>({status,dirty:false,trades:[],orders:[],positions:[],relayTiming:{version:1,sequence,emittedAt:1000,eventCount:0,firstHubAt:null,lastHubAt:null,observerMaxMs:0,fanoutMaxMs:0}});
function socket(frames){return class Mock{constructor(url){assert.equal(url,'wss://rr.example/api/live/mirror-events-ws');queueMicrotask(()=>this.onopen?.());}send(data){assert.deepEqual(JSON.parse(data),{connectionId:'fixture'});queueMicrotask(()=>{for(const f of frames)this.onmessage?.({data:JSON.stringify(f)});this.onclose?.();});}close(){}};}
const run=(Socket,seen,transports,fetcher,signal=new AbortController().signal)=>readMirrorEvents(null,'fixture',signal,b=>seen.push(b),fetcher,{preferSocket:true,onTransport:t=>transports.push(t),Socket,origin:'https://rr.example',connectMs:100});
test('normal socket consumes one ordered generation and terminal state without fallback',async()=>{const seen=[],transports=[],frames=[frame(1,'connecting'),frame(2,'connected'),frame(3,'disconnected')];await run(socket(frames),seen,transports,()=>assert.fail());assert.deepEqual(seen,frames);assert.deepEqual(transports,['websocket']);});
test('failure before any frame falls back to authenticated SSE; established gap never splices generations',async()=>{
 const seen=[],transports=[];class Blocked{constructor(){queueMicrotask(()=>this.onerror?.());}close(){}}
 await run(Blocked,seen,transports,async()=>new Response('data: '+JSON.stringify(frame(1,'connecting'))+'\n\n',{headers:{'content-type':'text/event-stream'}}));assert.deepEqual(transports,['websocket','sse']);
 await assert.rejects(run(socket([frame(1,'connecting'),frame(3,'connected')]),[],[],()=>assert.fail()),/Invalid event relay batch/);
 await assert.rejects(run(socket([frame(1,'connecting'),frame(2,'connected')]),[],[],()=>assert.fail()),/Provider stream ended/);
});
test('explicit denial and cancellation do not open another stream',async()=>{
 await assert.rejects(run(socket([{relayError:401,deviceAuthRequired:true}]),[],[],()=>assert.fail()),e=>e.status===401&&e.deviceAuthRequired);
 const c=new AbortController();c.abort();await assert.rejects(run(socket([]),[],[],()=>assert.fail(),c.signal),/cancelled/i);
});

test('silent upgrade releases its socket before any fallback',async()=>{let closed=0;class Silent{close(){closed++;}}const seen=[],transports=[];await run(Silent,seen,transports,async()=>new Response('data: '+JSON.stringify(frame(1,'connecting'))+'\n\n',{headers:{'content-type':'text/event-stream'}}));assert.equal(closed,1);assert.deepEqual(transports,['websocket','sse']);});

test('transport trace distinguishes pre-upgrade network, post-upgrade denial, timeout and fallback without sensitive details',async()=>{
 const trace=require('./tradingDiagnostics');
 const start=trace.report().events.at(-1)?.seq??0;
 class Blocked{constructor(){queueMicrotask(()=>this.onerror?.({message:'private fixture'}));}close(){}}
 const fallback=async()=>new Response('data: '+JSON.stringify(frame(1,'connecting'))+'\n\n',{headers:{'content-type':'text/event-stream'}});
 const seen=[];await run(Blocked,seen,[],fallback);assert.deepEqual(seen,[frame(1,'connecting')]);
 await assert.rejects(run(socket([{relayError:401,deviceAuthRequired:true}]),[],[],()=>assert.fail()),e=>e.status===401);
 class Silent{close(){}}
 await run(Silent,[],[],fallback);
 const events=trace.report().events.filter(e=>e.seq>start&&e.event==='relay-transport');
 assert.ok(events.some(e=>e.stage==='socket-upgrade'&&e.reason==='socket-network'));
 assert.ok(events.some(e=>e.stage==='socket-subscribe'&&e.reason==='socket-http'&&e.statusCode===401));
 assert.ok(events.some(e=>e.stage==='socket-upgrade'&&e.reason==='socket-timeout'));
 assert.equal(events.filter(e=>e.stage==='socket-fallback').length,2);
 assert.doesNotMatch(JSON.stringify(events),/private fixture/);
});
