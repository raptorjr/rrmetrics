const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createReplayRateMeter,replayRateEstimate,replayRateLabel}=require('./replayRateMeter');
test('measures completed active-market progress instead of requested speed',()=>{
 const meter=createReplayRateMeter(0,1200);
 let result;
 for(let t=100;t<=3000;t+=100)result=meter.observe(t,1200,30);
 assert.deepEqual(result,{speed:1200,rate:300});
 assert.equal(replayRateLabel(1200,result).text,'1 market hour ≈ 12 s');
});
test('includes processing stalls and smooths successive windows',()=>{
 const meter=createReplayRateMeter(0,1200);
 meter.observe(1000,1200,600);
 assert.deepEqual(meter.observe(3000,1200,600),{speed:1200,rate:400});
 meter.observe(4000,1200,300);
 meter.observe(5000,1200,0);
 assert.deepEqual(meter.observe(6000,1200,300),{speed:1200,rate:330});
});
test('does not count speed changes, hidden time, or single-frame bursts',()=>{
 const meter=createReplayRateMeter(0,1200);
 assert.equal(meter.observe(3000,1200,600),null);
 assert.equal(meter.observe(3100,600,300),null);
 meter.observe(4100,600,150);
 assert.deepEqual(meter.observe(6100,600,150),{speed:600,rate:100});
 meter.reset(100000,600);
 assert.equal(meter.observe(101000,600,300),null);
 assert.equal(meter.observe(130000,600,300),null);
});
test('uses measured rate when paused and labels unmeasured targets and provisional estimates',()=>{
 assert.equal(replayRateLabel(1200,null).text,'1 market hour (target) 3 s');
 const sample={speed:1200,rate:300};
 assert.deepEqual(replayRateEstimate(600,sample),{rate:300,kind:'estimated'});
 assert.deepEqual(replayRateEstimate(100,sample),{rate:100,kind:'target'});
 assert.deepEqual(replayRateEstimate(1200,sample),{rate:300,kind:'measured'});
 assert.equal(replayRateLabel(1,{speed:1,rate:.5}).text,'1 market hour ≈ 120 min');
});
test('does not report a rate faster than the target after a burst',()=>{
 const meter=createReplayRateMeter(0,60);
 meter.observe(1000,60,120);
 assert.deepEqual(meter.observe(3000,60,120),{speed:60,rate:60});
});
