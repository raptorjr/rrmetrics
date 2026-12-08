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


test('roll probe uses three exact deliveries and reports named and exploratory hypotheses separately',async()=>{
 const {runMgcRollProbe}=require('./liveHistoricalProbe');
 const calls=[],signal=new AbortController().signal;
 const b=(d,close,open=close)=>({time:d+'T00:00:00.000Z',close,open,volume:100});
 const fixture={
  Q26:[b('2026-07-28',100),b('2026-07-29',101)],
  Z26:[b('2026-07-28',160),b('2026-07-29',162),b('2026-11-24',200),b('2026-11-25',201)],
  G27:[b('2026-11-24',228.3),b('2026-11-25',229)]
 };
 const report=await runMgcRollProbe(async(action,body)=>{calls.push(body.probe);return {...body.probe,status:'returned',limitReached:false,overlap:fixture[body.probe.contractId.split('.').at(-1)]};},signal);
 assert.equal(report.totalSteps,3);assert.equal(calls.length,3);assert.ok(calls.every(c=>c.step==='roll-overlap'));
 assert.equal(report.analysis.hypotheses[0].adjustment,88.3);
 assert.equal(report.analysis.hypotheses[0].exact,true);
 assert.equal(report.analysis.hypotheses[1].exact,false);
 assert.equal(report.analysis.closePairsTested,4);
 assert.equal(report.analysis.exploratoryExactClosePairs.length,1);
});
test('missing overlapping prices do not imply zero adjustment',()=>{
 const {analyzeMgcRollOverlap}=require('./liveHistoricalProbe');
 const result=analyzeMgcRollOverlap([]);
 assert.ok(result.hypotheses.every(h=>h.status==='missing-overlap'));
 assert.equal(result.closePairsTested,0);
});


test('continuous prototype runs ten fixed steps and exports a compact report without raw arrays',async()=>{
 const {runMgcContinuousProbe}=require('./liveHistoricalProbe');
 const calls=[];
 const report=await runMgcContinuousProbe(async(action,body)=>{calls.push(body.probe);return {...body.probe,status:'empty-history',bars:[]};},new AbortController().signal);
 assert.equal(report.totalSteps,10);assert.equal(calls.length,10);assert.equal(report.analysis.status,'partial');assert.ok(report.results.every(r=>!Object.hasOwn(r,'bars')));
});


test('registry setup performs four metadata lookups and one local idempotent registration, no candles',async()=>{
 const {runMgcRegistrySetup}=require('./liveHistoricalProbe');
 const calls=[];
 const report=await runMgcRegistrySetup(async(action,body)=>{calls.push([action,body]);return action==='market-registry'?{status:'recorded'}:{...body.probe,status:'available',registryStatus:'recorded'};},new AbortController().signal);
 assert.equal(report.registry.status,'recorded');assert.equal(calls.length,5);
 assert.ok(calls.slice(0,4).every(([action,body])=>action==='market-history-probe'&&body.probe.step==='contract'));
 assert.deepEqual(calls.at(-1),['market-registry',{action:'register-mgc'}]);
});
test('a failed metadata lookup only inspects the local registry',async()=>{
 const {runMgcRegistrySetup}=require('./liveHistoricalProbe');
 const actions=[];
 const report=await runMgcRegistrySetup(async(action,body)=>{
  if(action==='market-registry'){actions.push(body.action);return {status:'inspected'};}
  return {...body.probe,status:'available',registryStatus:'unavailable'};
 },new AbortController().signal);
 assert.deepEqual(actions,['inspect']);assert.equal(report.registry.status,'inspected');
});
