const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createReplayPerformance}=require('./replayPerformance');
test('disabled meter does not read the clock or accumulate work',()=>{
 let reads=0;
 const p=createReplayPerformance(()=>{reads++;return 0;});
 assert.equal(p.begin(),null);p.count('frames');p.end(null,'loop');
 assert.equal(p.report(),null);assert.equal(reads,0);
});
test('reports measured throughput, separate stage timings and stops cleanly',()=>{
 let now=0;
 const p=createReplayPerformance(()=>now);p.start({requestedSpeed:1200});
 const loop=p.begin(),stage=p.begin();now=10;p.end(stage,'execution');now=50;
 p.count('frames',2);p.count('marketSeconds',30);p.end(loop,'loop');
 const wait=p.begin();now=100;p.end(wait,'schedulerWait');
 const report=p.stop();
 assert.equal(report.effectiveSpeed,300);assert.equal(report.secondsPerMarketHour,12);
 assert.deepEqual(report.timings.execution,{count:1,totalMs:10,meanMs:10,maxMs:10});
 assert.equal(report.counters.frames,2);assert.equal(p.report(),null);
});
test('discard asynchronous measurements from a stopped or replaced capture',()=>{
 let now=0;
 const p=createReplayPerformance(()=>now);p.start();const stale=p.begin();
 now=100;p.stop();p.start();now=200;p.end(stale,'pageRequest');
 assert.deepEqual(p.report().timings,{});
 const a=p.begin();now=225;p.end(a,'pageRequest');
 const b=p.begin();now=275;p.end(b,'pageRequest');
 assert.deepEqual(p.report().timings.pageRequest,{count:2,totalMs:75,meanMs:37.5,maxMs:50});
});
