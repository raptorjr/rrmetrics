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
 await assert.rejects(liveRequest('session','a'.repeat(64),{},undefined,async()=>({ok:false,status:502,json:async()=>({error:'secret'})})),/Stored Topstep authentication failed/);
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
