const {test}=require('node:test'),assert=require('node:assert/strict');
const {readMarketEvents,resetMarketSocketPreference}=require('./liveMirrorEvents');
const C='CON.F.US.MGC.G27';
const frame=(status,price)=>({status,revoked:false,overflow:false,events:price==null?[]:[{contractId:C,trades:[{ms:1000,price,volume:1}],quote:null}]});
const expectBody=data=>assert.deepEqual(JSON.parse(data),{connectionId:'fixture',contractIds:[C]});
function socket(frames,{close=1000,onSend=expectBody}={}){return class Mock{constructor(url){assert.equal(url,'wss://rr.example/api/live/market-events-ws');queueMicrotask(()=>this.onopen?.());}send(data){onSend(data);queueMicrotask(()=>{for(const f of frames)this.onmessage?.({data:typeof f==='string'?f:JSON.stringify(f)});this.onclose?.({code:close});});}close(){}};}
const sse=frames=>async(url,init)=>{assert.equal(url,'/api/live/market-events');assert.deepEqual(JSON.parse(init.body),{connectionId:'fixture',contractIds:[C],transport:'websocket'});return new Response(frames.map(f=>'data: '+JSON.stringify(f)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}});};
const run=(Socket,fetcher,seen,transports,opts={})=>readMarketEvents(null,'fixture',[C],new AbortController().signal,b=>seen.push(b),fetcher,{preferSocket:true,Socket,origin:'https://rr.example',connectMs:100,onTransport:t=>transports.push(t),...opts});

test('market events arrive over the WebSocket with the same frames and end normally',async()=>{
 resetMarketSocketPreference();
 const seen=[],transports=[],frames=[frame('connected'),frame('connected',2000.1),frame('connected',2000.2)];
 await run(socket(frames),()=>assert.fail('no SSE'),seen,transports);
 assert.deepEqual(seen,frames);assert.deepEqual(transports,['websocket']);
});
test('socket failure before any frame falls back to SSE and SSE is kept for a while',async()=>{
 resetMarketSocketPreference();
 let t=0;const now=()=>t;
 class Broken{constructor(){queueMicrotask(()=>this.onerror?.());}send(){}close(){}}
 const seen=[],transports=[];
 await run(Broken,sse([frame('connected',1)]),seen,transports,{now});
 assert.deepEqual(transports,['websocket','sse']);assert.equal(seen.length,1);
 const again=[];await run(socket([frame('connected')]),sse([frame('connected')]),[],again,{now});
 assert.deepEqual(again,['sse'],'no socket retry within the back-off');
 t=5*60_000+1;const later=[];await run(socket([frame('connected')]),()=>assert.fail(),[],later,{now});
 assert.deepEqual(later,['websocket']);
});
test('a socket that dies after publishing never falls back into a spliced stream',async()=>{
 resetMarketSocketPreference();
 const seen=[];
 await assert.rejects(run(socket([frame('connected',5)],{close:1006}),()=>assert.fail('no SSE'),seen,[]),/Provider stream ended/);
 assert.equal(seen.length,1);
});
test('explicit denial from the relay is reported, not retried on SSE',async()=>{
 resetMarketSocketPreference();
 await assert.rejects(run(socket([{relayError:403}]),()=>assert.fail('no SSE'),[],[]),e=>e.status===403);
});
test('an invalid first socket frame is never published; the reader falls back to SSE',async()=>{
 resetMarketSocketPreference();
 const other={...frame('connected'),events:[{contractId:'CON.F.US.MNQ.H27',trades:[],quote:null}]};
 for(const bad of [other,'not json']){
  resetMarketSocketPreference();
  const seen=[],transports=[];
  await run(socket([bad]),sse([frame('connected',7)]),seen,transports);
  assert.deepEqual(transports,['websocket','sse']);assert.deepEqual(seen,[frame('connected',7)]);
 }
});
test('invalid frames are rejected on SSE too (same validation)',async()=>{
 const other={...frame('connected'),events:[{contractId:'CON.F.US.MNQ.H27',trades:[],quote:null}]};
 await assert.rejects(readMarketEvents(null,'fixture',[C],new AbortController().signal,()=>{},sse([other])),/Invalid event relay batch/);
});
test('continuity options travel in the subscription message unchanged',async()=>{
 resetMarketSocketPreference();
 const view={id:'0f8a1c2e-3b4d-4e5f-8a9b-0c1d2e3f4a5b',chart:'live'};
 let sent=null;
 const Socket=socket([],{onSend:d=>{sent=JSON.parse(d);}});
 await readMarketEvents(null,'fixture',[C],new AbortController().signal,()=>{},()=>assert.fail(),{preferSocket:true,Socket,origin:'https://rr.example',connectMs:100,continuity:true,view,snapshotMinutes:1440}).catch(()=>{});
 assert.deepEqual(sent,{connectionId:'fixture',contractIds:[C],continuity:1,view,snapshotMinutes:1440});
});
test('without preferSocket the SSE path is unchanged',async()=>{
 const transports=[];
 await readMarketEvents(null,'fixture',[C],new AbortController().signal,()=>{},sse([frame('connected')]),{onTransport:t=>transports.push(t)});
 assert.deepEqual(transports,['sse']);
});
