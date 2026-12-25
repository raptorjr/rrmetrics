const {test}=require('node:test');
const assert=require('node:assert/strict');
const {liveRequest}=require('./liveAccess');
test('stored connection request uses same origin, no cache and explicit access key',async()=>{
 const key='a'.repeat(64);
 const result=await liveRequest('session',key,{connectionId:'test'},undefined,async(url,opts)=>{
  assert.equal(url,'/api/live/session');assert.equal(opts.headers['X-RR-Live-Key'],key);
  assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');assert.equal(JSON.parse(opts.body).connectionId,'test');
  return {ok:true,json:async()=>({token:'test-token',expiresAt:123})};
 });
 assert.equal(result.token,'test-token');
});
test('invalid keys and operations never hit the server; provider error bodies are not exposed',async()=>{
 const noFetch=()=>{throw Error('unexpected network')};
 await assert.rejects(liveRequest('session','bad',{},undefined,noFetch),/Enter your RR/);
 await assert.rejects(liveRequest('order','a'.repeat(64),{},undefined,noFetch),/Invalid Live/);
 await assert.rejects(liveRequest('session','a'.repeat(64),{},undefined,async()=>({ok:false,status:502,json:async()=>({error:'secret'})})),/Stored TopstepX authentication failed/);
});

test('mirror uses stored-session read route without returning any token, and expiry is distinguishable',async()=>{
 const key='a'.repeat(64),payload={accounts:[],snapshots:[],accountReceivedAt:123,nextPollMs:10000};
 assert.deepEqual(await liveRequest('mirror',key,{connectionId:'test'},undefined,async(url,opts)=>{
  assert.equal(url,'/api/live/mirror');assert.deepEqual(JSON.parse(opts.body),{connectionId:'test'});
  return {ok:true,json:async()=>payload};
 }),payload);
 await assert.rejects(liveRequest('mirror',key,{connectionId:'test'},undefined,async()=>({ok:false,status:401})),e=>e.status===401&&/without logging in/.test(e.message));
});

test('mirror accepts new bounded REST polling interval but rejects too-fast intervals',async()=>{
 const key='a'.repeat(64),payload={accounts:[],snapshots:[],accountReceivedAt:123,nextPollMs:4000};
 const send=async()=>({ok:true,json:async()=>payload});
 assert.equal((await liveRequest('mirror',key,{connectionId:'test'},undefined,send)).nextPollMs,4000);
 payload.nextPollMs=3999;
 await assert.rejects(liveRequest('mirror',key,{connectionId:'test'},undefined,send),/Invalid mirror response/);
});

test('local mirror cooldown and provider throttling are distinguished; arbitrary errors are not displayed',async()=>{
 const req=body=>liveRequest('mirror','a'.repeat(64),{},undefined,async()=>new Response(JSON.stringify(body),{status:429}));
 await assert.rejects(req({code:'mirror_busy',retryAfterMs:2000,error:'secret'}),e=>e.code==='mirror_busy'&&e.retryAfterMs===2000&&!e.message.includes('secret'));
 await assert.rejects(req({code:'mirror_cooldown',retryAfterMs:4500}),e=>e.code==='mirror_cooldown'&&e.retryAfterMs===4500);
 await assert.rejects(req({code:'provider_rate_limited',endpoint:'Trade/search',retryAfterMs:120000}),e=>e.retryAfterMs===120000&&e.message.includes('Trade/search'));
 await assert.rejects(req({code:'provider_rate_limited',endpoint:'secret',retryAfterMs:5}),e=>e.retryAfterMs===60000&&!e.message.includes('secret'));
 await assert.rejects(req({error:'secret'}),e=>e.code==='unknown'&&e.retryAfterMs===60000&&!e.message.includes('secret'));
});

test('trusted cookie request does not put the unlock key in JavaScript storage or headers',async()=>{
 const result=await liveRequest('connections',null,{},undefined,async(url,options)=>{
  assert.equal(url,'/api/live/connections');assert.equal(options.headers['X-RR-Live-Key'],undefined);
  assert.equal(options.credentials,'same-origin');return {ok:true,json:async()=>({connections:[],selection:null})};
 });
 assert.deepEqual(result.connections,[]);
});

test('shared account snapshot permits the server remaining cooldown, not a new fast polling interval',async()=>{
 const payload={accounts:[],snapshots:[],accountReceivedAt:123,nextPollMs:1000,minPollMs:1000,sharedSnapshot:true};
 const send=async()=>({ok:true,json:async()=>payload});
 assert.equal((await liveRequest('mirror',null,{},undefined,send)).nextPollMs,1000);
 payload.nextPollMs=999;await assert.rejects(liveRequest('mirror',null,{},undefined,send),/Invalid mirror response/);
 payload.nextPollMs=1000;payload.sharedSnapshot=false;await assert.rejects(liveRequest('mirror',null,{},undefined,send),/Invalid mirror response/);
});

test('expired browser passkey session is distinguished from rejected stored provider session',async()=>{
 const req=async headers=>liveRequest('mirror',null,{connectionId:'fixture'},undefined,async()=>new Response('{}',{status:401,headers}));
 await assert.rejects(req({'X-RR-Device-Auth':'required'}),e=>e.deviceAuthRequired===true&&e.status===401);
 await assert.rejects(req({}),e=>e.deviceAuthRequired===false&&e.status===401);
});

test('a suspended connection verification times out without being classified as authentication failure',async()=>{
 const {readLiveConnections}=require('./liveAccess');
 await assert.rejects(readLiveConnections(undefined,(_url,{signal})=>new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});}),10),e=>e.status===undefined&&!e.deviceAuthRequired);
});


test('unchanged managed snapshot is accepted only for the exact requested cache version',async()=>{
 const payload={managedSnapshot:true,managedCurrent:true,managedVersion:'revision',unchanged:true,sharedSnapshot:true,nextPollMs:1000,accountReceivedAt:123};
 const send=async()=>new Response(JSON.stringify(payload));
 assert.equal((await liveRequest('mirror',null,{knownVersion:'revision'},undefined,send)).unchanged,true);
 await assert.rejects(liveRequest('mirror',null,{knownVersion:'other'},undefined,send),/Invalid managed mirror response/);
 payload.sharedSnapshot=false;await assert.rejects(liveRequest('mirror',null,{knownVersion:'revision'},undefined,send),/Invalid managed mirror response/);
});
