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
