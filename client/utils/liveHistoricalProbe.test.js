const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runHistoricalProbe}=require('./liveHistoricalProbe');
test('probe is bounded, sequential and retains successful empty history',async()=>{
 const calls=[],signal=new AbortController().signal;
 const report=await runHistoricalProbe(async(action,body)=>{calls.push(body.probe);return {...body.probe,status:'empty-history'};},signal);
 assert.equal(calls.length,20);assert.equal(report.results.length,20);assert.equal(report.stopped,null);
 assert.deepEqual(calls[0],{contractId:'CON.F.US.MGC.Q26',step:'contract'});
 assert.deepEqual(calls.at(-1),{contractId:'CON.F.US.MGC.G27',step:'1d'});
});
test('probe retries only local throttles and stops on provider rate limit with partial evidence',async()=>{
 let count=0;const signal=new AbortController().signal,waits=[];
 const report=await runHistoricalProbe(async(action,body)=>{
  count++;
  if(count===1)throw Object.assign(Error(),{status:429,code:'mirror_cooldown',retryAfterMs:1000});
  if(count===3)throw Object.assign(Error(),{status:429,code:'provider_rate_limited',retryAfterMs:60000});
  return {...body.probe,status:'available'};
 },signal,()=>{},async ms=>waits.push(ms));
 assert.deepEqual(waits,[1250]);assert.equal(report.results.length,1);assert.equal(report.stopped,'provider-backoff');
});
