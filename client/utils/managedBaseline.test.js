const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runManagedBaseline}=require('./managedBaseline');
test('baseline acquisition diagnoses scheduled wait, shared and rejected responses without extra requests',async()=>{
 const c=new AbortController(),reports=[],calls=[],responses=[{managedCurrent:true,sharedSnapshot:true,baselineWaitMs:20000,baselineCooldownMs:9000},{managedCurrent:false,sharedSnapshot:true},{managedCurrent:true,sharedSnapshot:false,baselineWaitMs:10,baselineCooldownMs:0},{managedCurrent:true,sharedSnapshot:false,baselineWaitMs:9,baselineCooldownMs:0}];
 let t=0,n=0;
 await runManagedBaseline({signal:c.signal,valid:()=>!c.signal.aborted,capture:()=>n,read:async()=>{calls.push(n);t+=200;return responses[n++];},accept:(data,before)=>before===3,observe:r=>reports.push(r),clock:()=>t,delay:async(_,ms)=>{assert.equal(ms,1000);if(n===4)c.abort();}});
 assert.deepEqual(calls,[0,1,2,3]);assert.deepEqual(reports.map(r=>r.reason),['baseline-shared','baseline-not-current','baseline-rejected','baseline-accepted']);assert.equal(reports[0].baselineWaitMs,20000);assert.equal(reports[0].baselineCooldownMs,9000);assert.equal(reports[0].durationMs,200);
});
test('old generation or abort while waiting never publishes even a successful baseline',async()=>{
 for(const mode of ['generation','abort']){
  const c=new AbortController();let current=true,resolve,accepted=0,reported=0;
  const run=runManagedBaseline({signal:c.signal,valid:()=>current,capture:()=>0,read:signal=>{assert.equal(signal,c.signal);return new Promise(r=>{resolve=r;});},accept:()=>{accepted++;return true;},observe:()=>reported++});
  if(mode==='abort')c.abort();else current=false;
  resolve({managedCurrent:true,sharedSnapshot:false});await run;
  assert.equal(accepted,0);assert.equal(reported,0);
 }
});
test('baseline timeout and denied response are distinct; no raw error escapes',async()=>{
 const c=new AbortController(),reports=[];let n=0;
 await runManagedBaseline({signal:c.signal,valid:()=>!c.signal.aborted,capture:()=>0,read:async()=>{const e=Error('private fixture');if(n++===0)e.code='RR_TIMEOUT';else e.status=403;throw e;},accept:()=>false,observe:r=>reports.push(r),delay:async()=>{if(n===2)c.abort();}});
 assert.deepEqual(reports.map(r=>r.reason),['baseline-timeout','baseline-denied']);assert.doesNotMatch(JSON.stringify(reports),/private fixture/);
});

test('current baseline advances only an existing idle stale managed cache poll, respecting cooldown and no concurrency',()=>{
 const {earlierManagedPoll}=require('./managedBaseline'),now=1000,session={managed:true,managedCurrent:false,running:false,next:1750,limitedUntil:0};
 assert.equal(earlierManagedPoll(session,now),now);
 for(const changes of [{managed:false},{managedCurrent:true},{running:true},{next:now},{next:undefined},{limitedUntil:now+1}])assert.equal(earlierManagedPoll({...session,...changes},now),null);
 assert.equal(session.next,1750);
});
