const {test}=require('node:test');
const assert=require('node:assert/strict');
const {secureOrigin,reportText,parseFrames,post,openHub,runDiagnostics}=require('./liveDiagnostics');
test('credential diagnostics require secure HTTPS or localhost context',()=>{
 assert.equal(secureOrigin({protocol:'http:',hostname:'rrmetrics.example'},false),false);
 assert.equal(secureOrigin({protocol:'http:',hostname:'localhost'},true),true);
 assert.equal(secureOrigin({protocol:'https:',hostname:'rrmetrics.example'},true),true);
});
test('SignalR frames are parsed only when correctly terminated',()=>{
 assert.deepEqual(parseFrames('{}\x1e{"type":6}\x1e'),[{}, {type:6}]);
 assert.throws(()=>parseFrames('{}'),/Invalid SignalR/);
 assert.throws(()=>parseFrames('secret\x1e'),/Invalid SignalR JSON/);
});
test('diagnostic REST calls omit cookies and cannot place orders or leak error messages',async()=>{
 const fetcher=async(url,options)=>{
  assert.equal(url,'https://api.topstepx.com/api/Auth/loginKey');
  assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
  return {ok:true,json:async()=>({success:false,errorCode:7,errorMessage:'SECRET'})};
 };
 await assert.rejects(post('Auth/loginKey',{},null,null,fetcher),e=>e.message==='Provider rejected request (code 7)');
 await assert.rejects(post('Order/place',{},null,null,fetcher),/Endpoint not permitted/);
});
test('insecure probe never transmits provided credentials',async()=>{
 let count=0;const rows=await runDiagnostics({username:'SECRET',apiKey:'SECRET',secure:false,signal:new AbortController().signal,onUpdate:()=>{},fetcher:async(url,opts)=>{count++;assert.equal(opts.body,'{}');return {status:400};},WebSocketImpl:class {}});
 assert.equal(count,1);assert.equal(rows[1].status,'Not run');
 assert.ok(!reportText(rows,{secure:false,mobile:false,symbol:'MNQ',live:false}).includes('SECRET'));
});
test('native diagnostic hub performs handshake and only allowed subscription invocations',async()=>{
 let socket;
 class FakeSocket{
  constructor(url){socket=this;this.readyState=1;queueMicrotask(()=>this.onopen());}
  send(raw){const msg=parseFrames(raw)[0];if(msg.protocol)queueMicrotask(()=>this.onmessage({data:'{}\x1e'}));else if(msg.type===1){assert.equal(msg.target,'SubscribeAccounts');queueMicrotask(()=>this.onmessage({data:JSON.stringify({type:3,invocationId:msg.invocationId})+'\x1e'}));}}
  close(){this.readyState=3;}
 }
 const hub=await openHub('user','secret',new AbortController().signal,()=>{},FakeSocket);
 try{await hub.invoke('SubscribeAccounts');await assert.rejects(hub.invoke('PlaceOrder'),/Subscription unavailable/);}
 finally{hub.close();}
 assert.equal(socket.readyState,3);
});

test('closed hub exposes only sanitized failure, not provider error payload',async()=>{
 let socket;
 class FakeSocket{constructor(){socket=this;this.readyState=1;queueMicrotask(()=>this.onopen());}send(raw){if(parseFrames(raw)[0].protocol)queueMicrotask(()=>this.onmessage({data:'{}\x1e'}));}close(){this.readyState=3;}}
 const hub=await openHub('market','secret',new AbortController().signal,()=>{},FakeSocket);
 socket.onmessage({data:JSON.stringify({type:7,error:'secret'})+'\x1e'});
 assert.equal(hub.isOpen(),false);assert.equal(hub.failureReason(),'Provider closed SignalR connection');
});

test('market replacement event and subscription result 4 both terminate the old connection',async()=>{
 let socket;
 class FakeSocket{
  constructor(){socket=this;this.readyState=1;queueMicrotask(()=>this.onopen());}
  send(raw){const msg=parseFrames(raw)[0];if(msg.protocol)queueMicrotask(()=>this.onmessage({data:'{}\x1e'}));else if(msg.type===1)queueMicrotask(()=>this.onmessage({data:JSON.stringify({type:3,invocationId:msg.invocationId,result:4})+'\x1e'}));}
  close(){this.readyState=3;}
 }
 const received=[];
 let hub=await openHub('market','secret',new AbortController().signal,(...args)=>received.push(args),FakeSocket);
 await assert.rejects(hub.invoke('SubscribeContractQuotes',['A']),/Market data replaced/);
 assert.deepEqual(hub.terminal(),{code:'market-replaced'});assert.equal(socket.readyState,3);
 hub=await openHub('market','secret',new AbortController().signal,(...args)=>received.push(args),FakeSocket);
 socket.onmessage({data:JSON.stringify({type:1,target:'GatewayMarketDataReplaced',arguments:[]})+'\x1e'});
 assert.deepEqual(received,[['GatewayMarketDataReplaced',[]]]);assert.equal(hub.isOpen(),false);
 assert.deepEqual(hub.terminal(),{code:'market-replaced'});
});
test('server websocket failed upgrade preserves only structured HTTP 429 and retry delay',async()=>{
 const {safeHubFailure,hubRetryAfter}=require('./liveDiagnostics');let destroyed=false,closed=false;
 class FakeSocket{
  constructor(){this.readyState=0;}
  on(event,fn){assert.equal(event,'unexpected-response');queueMicrotask(()=>fn({}, {statusCode:429,headers:{'retry-after':'120'},destroy(){destroyed=true;}}));}
  close(){this.readyState=3;closed=true;}
 }
 await assert.rejects(openHub('market','secret',new AbortController().signal,()=>{},FakeSocket),e=>{
  assert.deepEqual(safeHubFailure(e),{code:'rate-limited',retryAfterMs:120000});assert.ok(!e.message.includes('secret'));return true;
 });
 assert.ok(destroyed&&closed);assert.equal(hubRetryAfter(null),60000);assert.equal(hubRetryAfter('5'),60000);
});
test('logout immediately stops either hub and rejects pending operations',async()=>{
 let socket;
 class FakeSocket{
  constructor(){socket=this;this.readyState=1;queueMicrotask(()=>this.onopen());}
  send(raw){if(parseFrames(raw)[0].protocol)queueMicrotask(()=>this.onmessage({data:'{}\x1e'}));}
  close(){this.readyState=3;}
 }
 for(const kind of ['market','user']){
  const hub=await openHub(kind,'secret',new AbortController().signal,()=>{},FakeSocket);
  const pending=hub.invoke(kind==='market'?'SubscribeContractQuotes':'SubscribeAccounts');
  socket.onmessage({data:JSON.stringify({type:1,target:'GatewayLogout',arguments:[]})+'\x1e'});
  await assert.rejects(pending,/Provider session revoked/);
  assert.deepEqual(hub.terminal(),{code:'session-revoked'});assert.equal(hub.isOpen(),false);
 }
});

test('silent market transport needs inbound evidence while a quiet market with pong stays connected',async t=>{
 t.mock.timers.enable({apis:['Date','setInterval'],now:1000});
 let socket,respond=true,probes=0,events=0;
 class QuietSocket{
  constructor(){socket=this;this.readyState=1;queueMicrotask(()=>this.onopen());}
  on(name,fn){if(name==='pong')this.pong=fn;}
  send(data){if(data.includes('protocol'))queueMicrotask(()=>this.onmessage({data:'{}\x1e'}));}
  ping(){probes++;if(respond)this.pong();}
  terminate(){this.readyState=3;}
 }
 const hub=await openHub('market','fixture',new AbortController().signal,()=>events++,QuietSocket);
 try{
  for(let i=0;i<8;i++)t.mock.timers.tick(15000);
  assert.equal(hub.isOpen(),true);assert.ok(probes>0);assert.equal(events,0);
  respond=false;
  for(let i=0;i<6;i++)t.mock.timers.tick(15000);
  assert.equal(hub.isOpen(),false);assert.equal(socket.readyState,3);
  assert.equal(hub.failureReason(),'Market stream heartbeat timed out');assert.equal(hub.terminal(),null);
 }finally{hub.close();}
});

test('a line that has answered a ping is given up 10 s after it stops answering',async t=>{
 t.mock.timers.enable({apis:['Date','setInterval'],now:1000});
 let respond=true;
 class Line{
  constructor(){this.readyState=1;queueMicrotask(()=>this.onopen());}
  on(name,fn){if(name==='pong')this.pong=fn;}
  send(data){if(data.includes('protocol'))queueMicrotask(()=>this.onmessage({data:'{}\x1e'}));}
  ping(){if(respond)this.pong();}
  terminate(){this.readyState=3;}
 }
 const hub=await openHub('market','fixture',new AbortController().signal,()=>{},Line);
 try{
  assert.equal(hub.health().answers,false);
  for(let i=0;i<4;i++)t.mock.timers.tick(5000);
  assert.deepEqual([hub.health().answers,hub.health().pingMs,hub.isOpen()],[true,0,true]);
  respond=false;
  for(let i=0;i<2;i++)t.mock.timers.tick(5000);
  assert.equal(hub.isOpen(),true);
  for(let i=0;i<2;i++)t.mock.timers.tick(5000);
  assert.equal(hub.isOpen(),false);assert.equal(hub.failureReason(),'Market stream heartbeat timed out');
 }finally{hub.close();}
});
