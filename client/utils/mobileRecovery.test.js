const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readLiveConnections}=require('./liveAccess');
const {observeLiveResume}=require('./liveResume');

for(const phase of ['headers','body'])test('connection deadline releases a wedged '+phase+' even if abort is ignored',async()=>{
 let signal;
 const pending=new Promise(()=>{});
 const read=readLiveConnections(null,(_,options)=>{
  signal=options.signal;
  return phase==='headers'?pending:{ok:true,json:()=>pending};
 },20);
 let timer;
 const outcome=await Promise.race([read.catch(e=>e),new Promise(resolve=>{timer=setTimeout(()=>resolve('stuck'),600);})]);
 clearTimeout(timer);
 assert.equal(outcome?.code,'RR_TIMEOUT');
 assert.equal(signal.aborted,true);
 assert.equal(outcome.status,undefined);
});

test('online immediately after an offline wake is a distinct recovery',()=>{
 const doc=new EventTarget(),win=new EventTarget();doc.visibilityState='hidden';
 let calls=0;
 const stop=observeLiveResume(doc,win,()=>calls++);
 try{
  doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('offline'));win.dispatchEvent(new Event('online'));
  assert.equal(calls,2);
 }finally{stop();}
});

const {boundedRead,record,recoveryTrace,retryDelay}=require('./recovery');
const {resumeMirrorSession}=require('./liveResume');
const {readMirrorEvents}=require('./liveMirrorEvents');
const {loadLiveWorkspaceLayout}=require('./liveWorkspaceLayout');
test('silent User SSE loses health even while HTTP remains usable',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let connected;
 const seen=new Promise(resolve=>{connected=resolve;});
 let cancelled=false;
 const stream=new ReadableStream({
  start(c){c.enqueue(new TextEncoder().encode('data: {"status":"connected","trades":[],"dirty":false}\n\n'));},
  cancel(){cancelled=true;}
 });
 const result=readMirrorEvents(null,'fixture',new AbortController().signal,connected,async()=>new Response(stream,{headers:{'Content-Type':'text/event-stream'}}));
 await seen;t.mock.timers.tick(35001);
 await assert.rejects(result,{code:'RR_TIMEOUT'});assert.equal(cancelled,true);
 assert.deepEqual(await readLiveConnections(null,async()=>({ok:true,json:async()=>({connections:[]})})),{connections:[]});
});

test('scope change releases pending work and discards late results',async()=>{
 const parent=new AbortController();let finish;
 const task=boundedRead('journal-history',parent.signal,5000,()=>new Promise(resolve=>{finish=resolve;}));
 parent.abort();finish({accountId:9});
 await assert.rejects(task,{code:'RR_CANCELLED'});
});
test('layout retries interrupted body, never seeds a blank layout, stops on denial',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let calls=0,retry;
 const retried=new Promise(resolve=>{retry=resolve;});
 const layout={cells:[{symbol:'FIX',timeframe:'5m'}]};
 const request=async()=>({ok:true,json:async()=>{if(!calls++)throw TypeError('Load failed');return {layout};}});
 const signal=new AbortController().signal;
 const task=loadLiveWorkspaceLayout(request,'provider-mobile',signal,retry);
 await retried;t.mock.timers.tick(2001);assert.deepEqual(await task,layout);assert.equal(calls,2);
 await assert.rejects(loadLiveWorkspaceLayout(async()=>({ok:false,status:403}),'provider',signal,assert.fail),{status:403});
});
test('shared wake observer catches timer gaps and removes listeners after last owner',()=>{
 const doc=new EventTarget(),win=new EventTarget();doc.visibilityState='visible';
 let now=0,a=0,b=0;
 const stop=observeLiveResume(doc,win,()=>a++,()=>now);
 const end=observeLiveResume(doc,win,()=>b++,()=>now);
 now+=30000;win.dispatchEvent(new Event('focus'));win.dispatchEvent(new Event('focus'));
 stop();now+=600000;win.dispatchEvent(new Event('focus'));end();
 now+=600000;win.dispatchEvent(new Event('focus'));assert.deepEqual([a,b],[1,2]);
});
test('bounded diagnostics omit untrusted inputs and preserve explicit limits',()=>{
 for(let i=0;i<90;i++)record('mirror',i%2?'ok':'unavailable',10);
 record('secret','ok');record('mirror','secret');record('alerts','ok','secret');
 const trace=recoveryTrace();assert.equal(trace.length,64);assert.ok(!JSON.stringify(trace).includes('secret'));
 assert.equal(retryDelay(0,{status:429,retryAfterMs:90000}),90000);
 const s={managed:true,limitedUntil:90000,orderProjection:{reset(){}},positionProjection:{reset(){}}};
 assert.equal(resumeMirrorSession(s,100),90000);assert.equal(s.fastStale,true);
});

test('a half-open market websocket closes independently of the local HTTP path',{timeout:8000},async t=>{
 const WS=require('ws'),{once}=require('node:events');
 const {openHub}=require('./liveDiagnostics');
 const server=new WS.WebSocketServer({host:'127.0.0.1',port:0,autoPong:false});
 await once(server,'listening');
 const endpoint='ws://127.0.0.1:'+server.address().port;
 class Loopback extends WS{constructor(){super(endpoint);}}
 let peer,hub;
 server.on('connection',socket=>{
  peer=socket;
  socket.once('message',()=>socket.send('{}\x1e'));
 });
 try{
  t.mock.timers.enable({apis:['Date','setInterval'],now:1000});
  hub=await openHub('market','synthetic',new AbortController().signal,()=>assert.fail('No prices expected'),Loopback);
  const ping=once(peer,'ping');
  for(let i=0;i<3;i++)t.mock.timers.tick(15000);
  await ping;
  assert.equal(hub.isOpen(),true);
  const response=await readLiveConnections(null,async()=>({ok:true,json:async()=>({connections:[]})}));
  assert.deepEqual(response.connections,[]);
  t.mock.timers.tick(15000);
  assert.equal(hub.isOpen(),false);assert.equal(hub.terminal(),null);
  assert.equal(hub.failureReason(),'Market stream heartbeat timed out');
 }finally{
  hub?.close();peer?.terminate();await new Promise(resolve=>server.close(resolve));
 }
});

test('market and account changes across wake cannot inherit an old exact-contract price or execution scope',()=>{
 const {accountGroups,resolveLiveSelection}=require('./liveProviderConnections');
 const {practiceMarketReadiness}=require('./practiceMarketReadiness');
 const accounts=[{id:7},{id:8}];
 const groups=accountGroups([{id:'one'},{id:'two'}],{one:{snapshot:{accounts}},two:{snapshot:{accounts}}});
 const now=Date.parse('2026-12-09T16:00:00Z');
 const session={managed:true,fast:{baselineReady:true},orderProjection:{reset(){}},positionProjection:{reset(){}}};
 let prior=null;
 for(const [connectionId,accountId,root] of [['one',7,'MGC'],['two',7,'MNQ'],['two',8,'MGC']]){
  const remembered={connectionId,accountId};
  const old=resolveLiveSelection(groups,remembered);
  resumeMirrorSession(session,now);
  const current=resolveLiveSelection([...groups].reverse(),remembered);
  assert.equal(current.selectionKey,old.selectionKey);
  const id=root+'-fixture',series={price:100,contract:{id},livePriceObservation:{price:100,contractId:id,observedAt:now,receivedAt:now}};
  assert.equal(practiceMarketReadiness(!session.fastStale,series,root,id,now).ready,false);
  if(prior)assert.equal(practiceMarketReadiness(true,prior,root,id,now).ready,false);
  assert.equal(practiceMarketReadiness(true,series,root,id,now).ready,true);
  assert.equal(session.fast,null);
  prior=series;
 }
});
