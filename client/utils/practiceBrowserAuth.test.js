const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPracticeBrowserAuth}=require('./practiceBrowserAuth');
test('one browser unlock enables cookie-authorized direct device authentication and memory-only reuse',async()=>{
 const calls=[];let now=100;
 const fetcher=async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>url.startsWith('/')?{username:'fixture',apiKey:'fixture-key',tradingExpiresAt:now+3600000}:{success:true,errorCode:0,token:'fixture-token'}};};
 const auth=createPracticeBrowserAuth('connection',{fetcher,now:()=>now});
 assert.equal(auth.has(),false);await assert.rejects(auth.get({secure:false}),/unavailable/);
 assert.equal(await auth.get({secure:true}),'fixture-token');
 assert.deepEqual(calls.map(c=>c.url),['/api/live/device-credentials','https://api.topstepx.com/api/Auth/loginKey']);
 assert.equal(calls[0].options.headers['X-RR-Live-Key'],undefined);assert.equal(calls[0].options.credentials,'same-origin');assert.equal(calls[0].options.cache,'no-store');
 assert.deepEqual(JSON.parse(calls[1].options.body),{userName:'fixture',apiKey:'fixture-key'});
 assert.equal(calls[1].options.credentials,'omit');assert.equal(await auth.get({secure:true}),'fixture-token');assert.equal(calls.length,2);
 now+=3600000;assert.equal(auth.has(),false);
 auth.clear();assert.equal(auth.has(),false);assert.equal(JSON.stringify(auth),'{}');
});
test('no provider login after rejected credential request, expired grant or invalidated scope',async()=>{
 let release,calls=0;
 const auth=createPracticeBrowserAuth('connection',{fetcher:async()=>{calls++;return new Promise(resolve=>{release=resolve;});}});
 const pending=auth.get({secure:true});auth.clear();
 release({ok:true,json:async()=>({username:'fixture',apiKey:'fixture-key',tradingExpiresAt:Date.now()+1000})});
 await assert.rejects(pending,/unavailable/);assert.equal(calls,1);assert.equal(auth.has(),false);
 const denied=createPracticeBrowserAuth('connection',{fetcher:async()=>{calls++;return {ok:false,json:async()=>({})};}});
 await assert.rejects(denied.get({secure:true}),/unavailable/);assert.equal(calls,2);
 const expired=createPracticeBrowserAuth('connection',{fetcher:async()=>{calls++;return {ok:true,json:async()=>({username:'fixture',apiKey:'fixture-key',tradingExpiresAt:Date.now()-1})};}});
 await assert.rejects(expired.get({secure:true}),/unavailable/);assert.equal(calls,3);
});

test('a current browser grant is checked without sending credentials and revoked grants clear memory',async()=>{
 let now=100,denied=false;const calls=[];
 const fetcher=async(url,options)=>{calls.push({url,options});if(url.endsWith('trading-authorization'))return denied?{ok:false,status:403}:{ok:true,json:async()=>({tradingExpiresAt:now+60000})};
 return {ok:true,json:async()=>url.startsWith('/')?{username:'fixture',apiKey:'fixture-key',tradingExpiresAt:now+3600000}:{success:true,errorCode:0,token:'fixture-token'}};};
 const auth=createPracticeBrowserAuth('connection',{fetcher,now:()=>now});
 assert.equal(await auth.authorize(),false);
 await auth.get({secure:true});
 assert.equal(await auth.authorize(),true);
 assert.equal(calls[2].url,'/api/live/trading-authorization');
 assert.equal(calls[2].options.body,'{}');
 assert.equal(calls[2].options.headers.Authorization,undefined);
 assert.equal(calls[2].options.credentials,'same-origin');
 denied=true;
 assert.equal(await auth.authorize(),false);assert.equal(auth.has(),false);
 assert.equal(await auth.authorize(),false);assert.equal(calls.length,4);
});
