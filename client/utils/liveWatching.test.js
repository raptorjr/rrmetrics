const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createWatchReporter,pushEndpoint,WATCH_EVERY_MS,WATCH_IDLE_MS}=require('./liveWatching');
const settle=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
function setup(t,{address='https://push.example/a',answer=async()=>({ok:true,json:async()=>({needed:true})})}={}){
 t.mock.timers.enable({apis:['setTimeout']});
 const doc=Object.assign(new EventTarget(),{visibilityState:'visible'}),win=new EventTarget(),sent=[];
 const reporter=createWatchReporter({doc,win,view:'v',endpoint:async()=>address,send:(url,o)=>{sent.push({...JSON.parse(o.body),keepalive:!!o.keepalive,signal:o.signal});return answer(o);}});
 const show=async v=>{doc.visibilityState=v;doc.dispatchEvent(new Event('visibilitychange'));await settle();};
 const tick=async ms=>{t.mock.timers.tick(ms);await settle();};
 return {reporter,sent,show,tick,win,accounts:()=>sent.map(s=>s.accounts.join())};
}
const target={sourceId:'one',accounts:[7]};
test('reports while visible, says so at once when hidden, and stays silent until shown again',async t=>{
 const f=setup(t);f.reporter.set(target);await settle();await f.tick(WATCH_EVERY_MS);assert.deepEqual(f.accounts(),['7','7']);
 await f.show('hidden');assert.deepEqual(f.accounts(),['7','7','']);assert.equal(f.sent[2].keepalive,true);
 await f.tick(60000);assert.equal(f.sent.length,3);await f.show('visible');assert.equal(f.sent.length,4);
 f.reporter.set(null);assert.equal(f.sent[4].accounts.length,0);await f.tick(60000);assert.equal(f.sent.length,5);
 f.reporter.set({...target,accounts:[8]});await settle();f.reporter.stop();assert.deepEqual(f.accounts().slice(5),['8','']);
 await f.show('hidden');await f.show('visible');await f.tick(60000);assert.equal(f.sent.length,7);
});
test('a report still under way is dropped when the page is hidden',async t=>{
 const f=setup(t,{answer:o=>o.keepalive?Promise.resolve({ok:true}):new Promise((_,no)=>o.signal.addEventListener('abort',()=>no(Error('aborted'))))});
 f.reporter.set(target);await settle();await f.show('hidden');assert.equal(f.sent[0].signal.aborted,true);assert.deepEqual(f.accounts(),['7','']);
 await f.tick(60000);assert.equal(f.sent.length,2);f.reporter.stop();
});
test('no answer from the server does not stop the reports',async t=>{
 const f=setup(t,{answer:o=>new Promise((_,no)=>o.signal?.addEventListener('abort',()=>no(Error('aborted'))))});
 f.reporter.set(target);await settle();await f.tick(WATCH_EVERY_MS);await f.tick(WATCH_EVERY_MS);assert.equal(f.sent.length,2);
});
test('asks rarely when there is nothing to hold back, and never without messages on this device',async t=>{
 const f=setup(t,{answer:async()=>({ok:true,json:async()=>({needed:false})})});
 f.reporter.set(target);await settle();await f.tick(WATCH_IDLE_MS-1);assert.equal(f.sent.length,1);await f.tick(1);assert.equal(f.sent.length,2);f.reporter.stop();
 t.mock.timers.reset();const g=setup(t,{address:null});g.reporter.set(target);await settle();await g.tick(120000);await g.show('hidden');assert.equal(g.sent.length,0);g.reporter.stop();
});
test('finds the push address with and without a service worker',async()=>{
 const manager=endpoint=>({getSubscription:async()=>endpoint&&{endpoint}}),nav=m=>({serviceWorker:{getRegistration:async()=>m&&{pushManager:m}}});
 assert.equal(await pushEndpoint({pushManager:manager('a'),navigator:{}}),'a');assert.equal(await pushEndpoint({pushManager:manager(null),navigator:nav(manager('b'))}),'b');
 assert.equal(await pushEndpoint({navigator:nav(null)}),null);assert.equal(await pushEndpoint({navigator:{}}),null);
});
