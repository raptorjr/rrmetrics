const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPracticeBrowserAuth}=require('./practiceBrowserAuth');
test('saved credentials authenticate on the device only; token is reused in memory and cleared on lock',async()=>{
 const calls=[],key='a'.repeat(64);let now=100;
 const fetcher=async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>url.startsWith('/')?{username:'fixture',apiKey:'fixture-key'}:{success:true,errorCode:0,token:'fixture-token'}};};
 const auth=createPracticeBrowserAuth('connection',{fetcher,now:()=>now});
 assert.equal(auth.has(),false);await assert.rejects(auth.get({secure:true}),/key required/);
 assert.equal(await auth.get({accessKey:key,secure:true}),'fixture-token');
 assert.deepEqual(calls.map(c=>c.url),['/api/live/device-credentials','https://api.topstepx.com/api/Auth/loginKey']);
 assert.equal(calls[0].options.headers['X-RR-Live-Key'],key);assert.equal(calls[0].options.cache,'no-store');
 assert.deepEqual(JSON.parse(calls[1].options.body),{userName:'fixture',apiKey:'fixture-key'});
 assert.equal(calls[1].options.credentials,'omit');assert.equal(await auth.get({secure:true}),'fixture-token');assert.equal(calls.length,2);
 now+=23*3600000;assert.equal(auth.has(),false);await assert.rejects(auth.get({secure:true}),/key required/);
 auth.clear();assert.equal(auth.has(),false);assert.equal(JSON.stringify(auth),'{}');
});
test('no provider login after rejected credential request or invalidated in-flight scope',async()=>{
 let release,calls=0;const key='a'.repeat(64);
 const auth=createPracticeBrowserAuth('connection',{fetcher:async()=>{calls++;return new Promise(resolve=>{release=resolve;});}});
 const pending=auth.get({accessKey:key,secure:true});auth.clear();
 release({ok:true,json:async()=>({username:'fixture',apiKey:'fixture-key'})});
 await assert.rejects(pending,/unavailable/);assert.equal(calls,1);assert.equal(auth.has(),false);
 const denied=createPracticeBrowserAuth('connection',{fetcher:async()=>{calls++;return {ok:false,json:async()=>({})};}});
 await assert.rejects(denied.get({accessKey:key,secure:true}),/unavailable/);assert.equal(calls,2);
});
