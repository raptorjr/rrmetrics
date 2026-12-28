import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LiveAccountDemand,ACCOUNT_RESUME_GRACE_MS,currentAccountObservation,accountObservationFault,AccountBaselineWaiters} from './live-account-demand';
const scope={owner:'owner',sourceId:'source'};
test('overnight device demand is deduplicated, revocable and bounded by the original authorization',async()=>{
 let now=1000,reads=0,one=true,two=true;
 const d=new LiveAccountDemand(()=>now),refresh=async()=>{reads++;};
 assert.ok(d.retain(scope,'phone',now+48*3600000,()=>one,true,refresh));
 assert.ok(d.retain(scope,'desktop',now+12*3600000,()=>two,true,refresh));
 const generation=d.revision(scope);await d.poll();assert.equal(reads,1);
 now+=8*3600000;await d.poll();assert.equal(reads,2);
 assert.equal(d.revision(scope),generation);
 d.release(scope,'phone');assert.ok(d.active(scope));
 two=false;await d.poll();assert.equal(reads,2);assert.equal(d.active(scope),false);
 assert.ok(d.retain(scope,'phone',now+48*3600000,()=>one,true,refresh));assert.notEqual(d.revision(scope),generation);
 now+=ACCOUNT_RESUME_GRACE_MS;await d.poll();assert.equal(reads,2);assert.equal(d.active(scope),false);
});
test('scoped independent demand and single-flight scheduler do not multiply provider work',async()=>{
 let release!:()=>void,reads=0,other=0;const d=new LiveAccountDemand(()=>1000);
 const held=new Promise<void>(resolve=>{release=resolve;});
 d.retain(scope,'one',2000,()=>true,true,async()=>{reads++;await held;});
 d.retain({...scope,owner:'other'},'one',2000,()=>true,false,async()=>{other++;});
 const first=d.poll();await d.poll();assert.equal(reads,1);
 // Both scheduled reads are already owned by the first poll. A second
 // poll in the same turn must not launch either one again.
 assert.equal(other,1);assert.equal(d.active({...scope,owner:'other'},true),false);
 d.releaseDevice('owner','one');release();await first;await d.poll();assert.equal(reads,1);
 assert.ok(d.active({...scope,owner:'other'}));
});
test('cached observation freshness never renews from a browser read; gaps and failures invalidate it',()=>{
 const s={at:10000,until:20000,revision:2,response:{accountReceivedAt:9500,minPollMs:10000}};
 assert.ok(currentAccountObservation(s,2,10001));assert.ok(currentAccountObservation(s,2,24000));
 assert.equal(currentAccountObservation(s,3,10001),false);
 assert.equal(currentAccountObservation(s,2,26000),false);
 assert.equal(currentAccountObservation(s,2,9000),false);
});
test('independent local baseline wait only accepts a read initiated after its request',async()=>{
 const waiters=new AccountBaselineWaiters(),controller=new AbortController();
 let saved={startedAt:5},settled=false;
 const waiter=waiters.wait(scope,controller.signal,()=>saved.startedAt>10?saved:null,1000).then(v=>{settled=true;return v;});
 waiters.notify(scope);await Promise.resolve();assert.equal(settled,false);
 saved={startedAt:11};waiters.notify({...scope,owner:'other'});await Promise.resolve();assert.equal(settled,false);
 waiters.notify(scope);assert.deepEqual(await waiter,{startedAt:11});
 const second=waiters.wait(scope,controller.signal,()=>null,1000);controller.abort();assert.equal(await second,null);
});

test('managed account diagnostics classify the unchanged freshness predicate without renewing its observation',()=>{
 const s={at:10000,until:20000,revision:2,response:{accountReceivedAt:9500,minPollMs:10000}};
 assert.equal(accountObservationFault(s,2,10001),null);
 assert.equal(accountObservationFault(s,3,10001),'managed-revision');
 assert.equal(accountObservationFault(s,2,9000),'managed-clock');
 assert.equal(accountObservationFault(s,2,25001),'managed-age');
 assert.equal(accountObservationFault({...s,until:10000},2,16000),'managed-expired');
 assert.equal(accountObservationFault({...s,response:{...s.response,minPollMs:-1}},2,10001),'managed-invalid-observation');
 for(const now of [9000,10000,24000,24500,24501,26000,NaN])for(const revision of [2,3]){
  const age=now-9500;
  const prior=revision===2&&s.at<=now&&age>=0&&age<=15000&&now<=s.until+5000;
  assert.equal(currentAccountObservation(s,revision,now),prior);
 }
});
test('a stream-backed read may be as old as its 30 s interval only while the stream is healthy',()=>{
 const s={at:10000,until:40000,revision:2,response:{accountReceivedAt:9500,minPollMs:12000,streamPollMs:30000}};
 // Healthy stream: up to 35 s old.
 assert.equal(accountObservationFault(s,2,44000,30000),null);assert.equal(accountObservationFault(s,2,45000,30000),'managed-age');
 // Stream not healthy: the old limit of 17 s for a 12 s interval.
 assert.equal(accountObservationFault(s,2,26000),null);assert.equal(accountObservationFault(s,2,27000),'managed-age');
 // Revision and clock checks are unchanged.
 assert.equal(accountObservationFault(s,3,20000,30000),'managed-revision');assert.equal(accountObservationFault(s,2,9000,30000),'managed-clock');
 assert.ok(currentAccountObservation(s,2,44000,30000));assert.equal(currentAccountObservation(s,2,44000),false);
});
