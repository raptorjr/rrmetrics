const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPracticeTrafficReporter}=require('./practiceTrafficReporter');
test('concurrent direct requests report one bounded local delta and no provider details',async()=>{
 const scheduled=[],calls=[],r=createPracticeTrafficReporter('fixture',{schedule:fn=>scheduled.push(fn),fetcher:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({budget:{attempts:4}})};}});
 r.record('Account/search','attempt');r.record('Order/v2/query','attempt');r.record('Order/v2/query','attempt');r.record('unknown','attempt');r.record('Account/search','rate-limit',120000);
 assert.equal(scheduled.length,1);assert.equal(calls.length,0);scheduled.shift()();
 assert.equal(calls.length,1);assert.equal(calls[0].url,'/api/live/provider-traffic');assert.equal(calls[0].options.credentials,'same-origin');
 assert.deepEqual(JSON.parse(calls[0].options.body),{connectionId:'fixture',counts:{'Account/search':1,'Order/v2/query':2},rateLimit:{route:'Account/search',retryAfterMs:120000}});
 assert.deepEqual(await r.readBudget(),{attempts:4});assert.deepEqual(JSON.parse(calls[1].options.body),{connectionId:'fixture',counts:{},rateLimit:null});
});
test('report failures are best effort, never retried',async()=>{
 let calls=0;const tasks=[],r=createPracticeTrafficReporter('fixture',{schedule:fn=>tasks.push(fn),fetcher:async()=>{calls++;throw Error('offline');}});
 r.record('Order/modify','attempt');tasks.shift()();assert.equal(calls,1);assert.equal(await r.readBudget(),null);assert.equal(calls,2);assert.equal(tasks.length,0);
});
