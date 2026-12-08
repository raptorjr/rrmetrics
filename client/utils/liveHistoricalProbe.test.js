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

test('MNQ compares observed synchronized daily crossovers in integer ticks without exporting full series',async()=>{
 const {runMnqRollProbe}=require('./liveHistoricalProbe');
 const calls=[];
 const old=[{time:'2026-06-11T00:00:00Z',close:100,volume:500},{time:'2026-06-12T00:00:00Z',close:101,volume:200}];
 const next=[{time:'2026-06-11T00:00:00Z',close:103.25,volume:300},{time:'2026-06-12T00:00:00Z',close:104,volume:800}];
 const report=await runMnqRollProbe(async(action,{probe})=>{
  calls.push(probe);
  if(probe.step==='contract')return {...probe,status:'available',tickSize:.25,symbolId:'F.US.MNQ'};
  return {...probe,status:'returned',bars:probe.contractId.endsWith('.M26')?old:probe.contractId.endsWith('.U26')?next:[]};
 },new AbortController().signal);
 assert.equal(calls.length,8);assert.equal(report.stopped,null);
 assert.equal(report.analysis.pairs[0].candidates[0].previousCloseGapTicks,13);
 assert.equal(report.analysis.pairs[0].candidates[0].crossoverTime,'2026-06-12T00:00:00Z');
 assert.equal(report.analysis.pairs[1].candidateCount,0);
 assert.ok(report.results.every(r=>!Object.hasOwn(r,'bars')));
});
test('MNQ never invents a candidate over missing overlap, incompatible metadata or truncated history',()=>{
 const {analyzeMnqRollCandidates}=require('./liveHistoricalProbe');
 const a='CON.F.US.MNQ.M26',b='CON.F.US.MNQ.U26',row=(time,volume)=>({time,close:100,volume});
 const metadata=[a,b].map(contractId=>({contractId,step:'contract',status:'available',tickSize:.25,symbolId:'F.US.MNQ'}));
 const history=[{contractId:a,step:'mnq-daily',status:'returned',bars:[row('2026-06-11',500),row('2026-06-12',400),row('2026-06-15',200)]},{contractId:b,step:'mnq-daily',status:'returned',bars:[row('2026-06-11',100),row('2026-06-15',500)]}];
 assert.equal(analyzeMnqRollCandidates([...metadata,...history]).pairs[0].candidateCount,0);
 assert.equal(analyzeMnqRollCandidates([...metadata.slice(0,1),...history]).pairs[0].status,'missing-or-incompatible-evidence');
 assert.equal(analyzeMnqRollCandidates([...metadata,history[0],{...history[1],limitReached:true}]).pairs[0].status,'missing-or-incompatible-evidence');
});

test('MNQ prototype makes ten fixed requests, selects correct source at the rollover and does not export full raw series',async()=>{
 const {runMnqContinuousProbe}=require('./liveHistoricalProbe');
 const calls=[];
 const bar=(time,close,volume)=>({time:time+'T00:00:00.000Z',open:close,high:close,low:close,close,volume});
 const daily={
  M26:[bar('2026-06-12',100,500),bar('2026-06-15',101,100)],
  U26:[bar('2026-06-12',393.25,100),bar('2026-06-15',394,500),bar('2026-09-14',400,500),bar('2026-09-15',401,100)],
  Z26:[bar('2026-09-14',694.25,100),bar('2026-09-15',695,500)]
 };
 const hourly=(time,close)=>({time,open:close,high:close,low:close,close,volume:10});
 const report=await runMnqContinuousProbe(async(action,{probe})=>{
  calls.push(probe);const id=probe.contractId.split('.').at(-1);
  if(probe.step==='contract')return {...probe,status:'available',tickSize:.25,symbolId:'F.US.MNQ'};
  const bars=probe.step==='mnq-daily'?daily[id]:probe.step==='mnq-june-hourly'?[hourly('2026-06-12T20:00:00.000Z',100),hourly('2026-06-14T22:00:00.000Z',394)]:[hourly('2026-09-14T20:00:00.000Z',400),hourly('2026-09-14T22:00:00.000Z',695)];
  return {...probe,status:'returned',bars};
 },new AbortController().signal);
 assert.equal(calls.length,10);assert.deepEqual(report.analysis.segments.map(s=>s.adjustmentTicks),[2350,1177,0]);
 assert.equal(report.analysis.samples.find(s=>s.date==='2026-06-12').bar.close,687.5);
 assert.equal(report.analysis.samples.find(s=>s.date==='2026-06-15').bar.close,688.25);
 assert.equal(report.analysis.hourSamples.find(s=>s.time==='2026-09-14T22:00:00.000Z').contractId,'CON.F.US.MNQ.Z26');
 assert.ok(report.results.every(r=>!Object.hasOwn(r,'bars')));
 assert.equal(report.analysis.status,'partial'); // deliberately incomplete fixture
});
test('MNQ prototype never assumes a missing adjustment',()=>{
 const {buildMnqContinuousPrototype}=require('./liveMnqContinuousPrototype');
 const r=buildMnqContinuousPrototype([],null);
 assert.deepEqual(r.segments.map(s=>s.adjustmentTicks),[null,null,0]);
 assert.equal(r.status,'partial');assert.ok(r.samples.every(s=>s.bar===null));
});

test('March holdout uses four bounded requests and leaves missing history unresolved',async()=>{
 const {runMnqHoldoutProbe}=require('./liveHistoricalProbe'),calls=[];
 const r=await runMnqHoldoutProbe(async(action,{probe})=>{calls.push(probe);return {...probe,status:probe.step==='contract'?'available':'empty-history',tickSize:.25,symbolId:'F.US.MNQ'};},new AbortController().signal);
 assert.equal(calls.length,4);assert.deepEqual(calls.map(x=>x.contractId),['CON.F.US.MNQ.H26','CON.F.US.MNQ.H26','CON.F.US.MNQ.M26','CON.F.US.MNQ.M26']);
 assert.equal(r.analysis.offsetsRelativeToM26,null);assert.deepEqual(r.analysis.conditionalZ26Samples,[]);
 assert.ok(r.results.every(x=>!Object.hasOwn(x,'bars')));
});
test('March holdout selects sample dates from observed crossover, not an assumed date',async()=>{
 const {runMnqHoldoutProbe}=require('./liveHistoricalProbe');
 const b=(d,p,v)=>({time:d+'T00:00:00.000Z',open:p,high:p,low:p,close:p,volume:v});
 const r=await runMnqHoldoutProbe(async(action,{probe})=>{
  if(probe.step==='contract')return {...probe,status:'available',tickSize:.25,symbolId:'F.US.MNQ'};
  return {...probe,status:'returned',bars:probe.contractId.endsWith('.H26')?[b('2026-03-12',100,900),b('2026-03-13',101,100)]:[b('2026-03-12',102,100),b('2026-03-13',103,900)]};
 },new AbortController().signal);
 assert.deepEqual(r.analysis.offsetsRelativeToM26.map(x=>x.adjustmentTicks),[8,0]);
 assert.equal(r.analysis.conditionalZ26Samples[0].bar.close,689.5);assert.equal(r.analysis.conditionalZ26Samples[1].bar.close,690.5);
});

test('coverage edge does not fabricate a zero volume or promote a missing delivery to a rollover',async()=>{
 const {runMnqHoldoutCoverage}=require('./liveHistoricalProbe'),calls=[];
 const b=(d,p,v)=>({time:d+'T00:00:00.000Z',open:p,high:p,low:p,close:p,volume:v});
 const r=await runMnqHoldoutCoverage(async(action,{probe})=>{
  calls.push(probe);
  if(probe.step==='contract')return {...probe,status:'available',tickSize:.25,symbolId:'F.US.MNQ'};
  if(probe.step==='mnq-march-edge-hourly')return {...probe,status:'empty-history'};
  return {...probe,status:'returned',bars:probe.contractId.endsWith('.H26')?[b('2026-03-12',100,900),b('2026-03-13',101,800)]:[b('2026-03-12',102,100),b('2026-03-13',103,200),b('2026-03-16',104,900)]};
 },new AbortController().signal);
 assert.equal(calls.length,6);assert.equal(r.analysis.pairs[0].candidateCount,0);assert.equal(r.analysis.offsetsRelativeToM26,null);
 assert.equal(r.analysis.coverageBoundary.lastSharedCloseGapTicks,8);
 assert.equal(r.analysis.dailyEvidence.at(-1).oldVolume,null);
 assert.equal(r.analysis.comparison.hypothesis,'unverified-coverage-boundary');
 assert.equal(r.analysis.comparison.conditionalZ26DailySamples.at(-1).bar.close,691.5);
 assert.equal(r.analysis.comparison.hourCutover,'2026-03-15T22:00:00.000Z');
 assert.ok(r.results.every(x=>!Object.hasOwn(x,'bars')));
});

test('MNQ setup registers only the three supported deliveries, not the March or next-quarter anchor',async()=>{
 const {runMnqRegistrySetup}=require('./liveHistoricalProbe'),calls=[];
 const r=await runMnqRegistrySetup(async(action,body)=>{
  calls.push([action,body]);return action==='market-registry'?{status:'recorded'}:{...body.probe,status:'available',registryStatus:'recorded',tickSize:.25,symbolId:'F.US.MNQ'};
 },new AbortController().signal);
 assert.equal(r.registry.status,'recorded');
 assert.deepEqual(calls.slice(0,3).map(x=>x[1].probe.contractId),['CON.F.US.MNQ.M26','CON.F.US.MNQ.U26','CON.F.US.MNQ.Z26']);
 assert.deepEqual(calls.at(-1),['market-registry',{action:'register-mnq'}]);
});

test('intraday experiment is bounded and strips raw arrays even if the provider has no minute history',async()=>{
 const {runIntradayCoverageProbe}=require('./liveHistoricalProbe'),calls=[];
 const r=await runIntradayCoverageProbe(async(action,{probe})=>{calls.push(probe);return {...probe,status:'empty-history',bars:[]};},new AbortController().signal);
 assert.equal(calls.length,15);assert.equal(r.analysis.windows.length,5);
 assert.ok(r.results.every(x=>!Object.hasOwn(x,'bars')));
 assert.equal(r.analysis.windows[0].native[0].missingCount,120);
 assert.equal(r.analysis.windows[0].comparisons[0].hours[0].status,'insufficient-coverage');
});
test('complete native minute/5m aggregates match hourly or explicitly report differences; missing slots do not become zero bars',()=>{
 const {summarizeIntraday}=require('./liveIntradayCoverage');
 const contractId='CON.F.US.MNQ.Z26',date='2026-12-07',start=Date.parse(date+'T14:00:00Z');
 const plan=['1m','5m','1h'].map(tf=>({contractId,step:'intraday-'+date+'-'+tf}));
 const results=plan.map((p,i)=>{const minutes=[1,5,60][i];return {...p,status:'returned',bars:Array.from({length:120/minutes},(_,j)=>({time:new Date(start+j*minutes*60000).toISOString(),open:100,high:101,low:99,close:100,volume:minutes}))};});
 assert.equal(summarizeIntraday(plan,results).windows[0].comparisons[0].hours[0].status,'exact');
 results[1].bars[0].volume+=1;
 assert.equal(summarizeIntraday(plan,results).windows[0].comparisons[1].hours[0].differences.volume,1);
 results[0].bars.shift();
 const r=summarizeIntraday(plan,results).windows[0];
 assert.equal(r.native[0].complete,false);assert.equal(r.comparisons[0].hours[0].status,'insufficient-coverage');assert.equal(r.comparisons[0].hours[1].status,'exact');
});

test('retention diagnostic uses the same contract, five fixed dates, and all requested intermediate resolutions',async()=>{
 const {runIntradayRetentionProbe}=require('./liveHistoricalProbe'),calls=[];
 const r=await runIntradayRetentionProbe(async(action,{probe})=>{calls.push(probe);return {...probe,status:'empty-history',bars:[]};},new AbortController().signal);
 assert.equal(calls.length,23);assert.ok(calls.every(p=>p.contractId==='CON.F.US.MNQ.Z26'));
 assert.equal(r.analysis.windows.length,5);
 assert.deepEqual(r.analysis.windows[0].native.map(x=>x.expected),[120,24,8,4,2]);
 assert.deepEqual(r.analysis.windows.at(-1).native.map(x=>x.timeframe),['15m','30m','1h']);
 assert.ok(r.results.every(x=>!Object.hasOwn(x,'bars')));
});
test('intermediate-resolution aggregates compare only complete hours with native hourly control',()=>{
 const {summarizeIntraday}=require('./liveIntradayCoverage');
 const contractId='CON.F.US.MNQ.Z26',date='2026-10-08',start=Date.parse(date+'T14:00:00Z');
 const plan=['15m','30m','1h'].map(tf=>({contractId,step:'intraday-'+date+'-'+tf}));
 const results=plan.map((p,i)=>{const minutes=[15,30,60][i];return {...p,status:'returned',bars:Array.from({length:120/minutes},(_,j)=>({time:new Date(start+j*minutes*60000).toISOString(),open:100,high:101,low:99,close:100,volume:minutes}))};});
 assert.ok(summarizeIntraday(plan,results).windows[0].comparisons.every(c=>c.hours.every(h=>h.status==='exact')));
 results[1].bars.pop();
 assert.equal(summarizeIntraday(plan,results).windows[0].comparisons[1].hours[1].status,'insufficient-coverage');
});

test('MGC intraday diagnostic uses ten exact native requests and never exports full arrays',async()=>{
 const {runMgcIntradayRollProbe}=require('./liveHistoricalProbe'),calls=[];
 const r=await runMgcIntradayRollProbe(async(action,{probe})=>{calls.push(probe);return {...probe,status:'empty-history',bars:[]};},new AbortController().signal);
 assert.equal(calls.length,10);assert.equal(r.analysis.samples.length,10);assert.equal(r.analysis.chartActivation,false);
 assert.ok(r.results.every(x=>!Object.hasOwn(x,'bars')));
 assert.ok(r.analysis.samples.every(x=>!x.complete&&x.adjusted===null));
});
test('intraday prototype preserves native volume, exact decimal offsets and maintenance gap',()=>{
 const {plan,analyzeMgcIntradayRoll}=require('./liveMgcIntradayRoll');
 const results=plan.map(p=>{
  const old=p.step.includes('-old-'),start=Date.parse(old?'2026-11-24T21:00Z':'2026-11-24T23:00Z'),tf=p.step.split('-').at(-1),minutes=tf==='1h'?60:parseInt(tf);
  const bars=Array.from({length:60/minutes},(_,i)=>({time:new Date(start+i*minutes*60000).toISOString(),open:100.1,high:101.2,low:99.3,close:100.5,volume:minutes}));
  return {...p,status:'returned',count:bars.length,bars};
 });
 const a=analyzeMgcIntradayRoll(results);
 assert.ok(a.comparisons.every(x=>x.status==='exact'));
 const old=a.samples.find(x=>x.side==='old'&&x.timeframe==='1m'),next=a.samples.find(x=>x.side==='new'&&x.timeframe==='1m');
 assert.equal(old.time,'2026-11-24T21:59:00.000Z');assert.equal(next.time,'2026-11-24T23:00:00.000Z');
 assert.deepEqual(old.adjusted,{open:129,high:130.1,low:128.2,close:129.4,volume:1});
 assert.deepEqual(next.adjusted,next.raw);
 results[0].bars.pop();
 assert.equal(analyzeMgcIntradayRoll(results).samples[0].adjusted,null);
});
