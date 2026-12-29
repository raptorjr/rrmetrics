const {test}=require('node:test');
const assert=require('node:assert/strict');
const recovery=require('./recovery');
const {retryDelay,wakeRetryDelay,networkFailure,serverReachable,onServerReachable,scheduleRead,waitForRetry,observeLiveResume}=recovery;
const {recordDrawingReadFailure,releaseDrawingNetworkRetries,drawingReadEligible}=require('./chartReadRecovery');

const loadFailed=()=>new TypeError('Load failed');
const settle=()=>new Promise(resolve=>setTimeout(resolve,5));
function wakeNow(){
 const doc=new EventTarget(),win=new EventTarget();doc.visibilityState='hidden';
 const stop=observeLiveResume(doc,win,()=>{});
 doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));
 stop();
}

test('only failures without any answer count as a network loss',()=>{
 assert.equal(networkFailure(loadFailed()),true);
 assert.equal(networkFailure(new TypeError('Failed to fetch')),true);
 assert.equal(networkFailure({code:'RR_TIMEOUT'}),true);
 assert.equal(networkFailure({code:'RR_NETWORK'}),true);
 assert.equal(networkFailure({status:502}),false);
 assert.equal(networkFailure({status:429,retryAfterMs:5000}),false);
 assert.equal(networkFailure(new TypeError('undefined is not an object')),false);
 assert.equal(networkFailure(Error('Invalid trades response')),false);
 assert.equal(networkFailure({code:'RR_CANCELLED'}),false);
});

test('a network failure retries every second shortly after a wake, other failures keep their backoff',()=>{
 wakeNow();
 const now=Date.now();
 assert.equal(wakeRetryDelay(loadFailed(),now),1000);
 assert.equal(retryDelay(3,loadFailed(),now),1000);
 assert.equal(retryDelay(1,{status:500},now),5000);
 assert.equal(retryDelay(0,{status:429,retryAfterMs:90000},now),90000);
 assert.equal(retryDelay(0,{status:403},now),null);
 // After the wake window the ordinary backoff returns.
 assert.equal(retryDelay(1,loadFailed(),now+31000),5000);
 assert.equal(wakeRetryDelay(loadFailed(),now+31000),null);
 const s={readFailures:0};recordDrawingReadFailure(s,loadFailed(),now);
 assert.equal(s.readRetryAt,now+1000);
});

test('a waiting network retry runs as soon as the server answers again',async()=>{
 let runs=0;
 retryDelay(0,loadFailed());
 const cancel=scheduleRead(()=>runs++,60000,loadFailed());
 serverReachable();await settle();
 assert.equal(runs,1);
 cancel();serverReachable();await settle();
 assert.equal(runs,1);
});

test('HTTP errors and server limits are not released early, and release happens once per loss',async()=>{
 let http=0,limited=0,network=0,heard=0;
 const stopListening=onServerReachable(()=>heard++);
 retryDelay(0,loadFailed());
 const a=scheduleRead(()=>http++,60000,{status:500});
 const b=scheduleRead(()=>limited++,60000,{status:429,retryAfterMs:60000});
 const c=scheduleRead(()=>network++,60000,loadFailed());
 serverReachable();serverReachable();await settle();
 assert.deepEqual([http,limited,network,heard],[0,0,1,1]);
 // Ordinary successful polls without a preceding loss release nothing.
 const d=scheduleRead(()=>network++,60000,loadFailed());
 serverReachable();await settle();
 assert.equal(network,1);
 a();b();c();d();stopListening();
});

test('waitForRetry ends early on reachability and on abort',async()=>{
 retryDelay(0,loadFailed());
 const controller=new AbortController();
 const wait=waitForRetry(controller.signal,60000,loadFailed());
 serverReachable();
 await wait;
 const other=new AbortController(),second=waitForRetry(other.signal,60000,{status:500});
 other.abort();await second;
});

test('drawing reads that failed on the network become eligible when the server answers',()=>{
 const now=Date.now()+60000,net={readFailures:0},denied={readFailures:0},broken={readFailures:0};
 recordDrawingReadFailure(net,loadFailed(),now);
 recordDrawingReadFailure(denied,{status:403},now);
 recordDrawingReadFailure(broken,{status:500},now);
 assert.equal(drawingReadEligible(net,now),false);
 assert.equal(releaseDrawingNetworkRetries([net,denied,broken]),true);
 assert.equal(drawingReadEligible(net,now),true);
 assert.equal(drawingReadEligible(denied,now),false);
 assert.equal(drawingReadEligible(broken,now),false);
 assert.equal(releaseDrawingNetworkRetries([net,denied,broken]),false);
});
