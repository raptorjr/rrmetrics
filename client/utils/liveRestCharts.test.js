const {test}=require('node:test');
const assert=require('node:assert/strict');
const {providerChartMarkets,mergeRestBars}=require('./liveRestCharts');
test('provider catalogue is unrestricted by previous hardcoded roots and preserves exact contract IDs',()=>{
 const c={id:'CON.F.US.EP.Z26',name:'ESZ6',description:'S&P',tickSize:.25,tickValue:12.5,activeContract:true};
 const m=providerChartMarkets([c,{...c,id:'CON.F.US.BP6.Z26',name:'6BZ6',description:'British pound',tickSize:.0001,tickValue:6.25}]);
 assert.equal(m[0].key,c.id);assert.equal(m[1].displaySymbol,'6BZ6');assert.equal(m[1].instrument,'6B');
 assert.throws(()=>providerChartMarkets([c,c]),/Invalid provider contract/);
});
test('partial bar refresh replaces rather than adds volume, preserves earlier history and does not invent gap bars',()=>{
 const b={time:60,open:100,high:101,low:99,close:100,volume:3},p={...b,time:120};
 const prior=[b,p],update={...p,high:102,close:102,volume:7},future={...p,time:240};
 const rows=mergeRestBars(prior,[future,update]);
 assert.equal(rows.length,3);assert.equal(rows[0],b);assert.equal(rows[1].volume,7);assert.equal(rows[2].time,240);
 assert.equal(mergeRestBars(rows,[{...update}]),rows);
 assert.throws(()=>mergeRestBars(rows,[{...update,time:121}]),/Invalid provider candle/);
});

test('provider tick precision supports small FX ticks',()=>{const {liveMarketSpec}=require('./liveMarketCatalogue');assert.equal(liveMarketSpec({tickSize:0.0000005,tickValue:6.25}).decimals,7);assert.equal(liveMarketSpec({tickSize:.25,tickValue:5}).decimals,2);});


test('startup awaits the saved layout and only seeds its selected market; cached catalogue adds no cooldown',async()=>{
 const {createRestChartSource,REST_POLL_MS}=require('./liveRestCharts');
 assert.equal(REST_POLL_MS,2250);
 const controller=new AbortController(),calls=[];
 const contracts=[{id:'mnq',name:'MNQZ6',description:'MNQ',tickSize:.25,tickValue:.5,activeContract:true},{id:'mgc',name:'MGCG7',description:'MGC',tickSize:.1,tickValue:1,activeContract:true}];
 let resolveLayout;
 const saved=new Promise(resolve=>resolveLayout=resolve);
 const source=createRestChartSource({request:async(action,body)=>{calls.push({action,body});if(action==='market-catalogue')return {contracts,timing:{source:'cache'}};return {contractId:body.contractId,receivedAt:Date.now(),bars:[{time:60,open:100,high:101,low:99,close:100,volume:3}]};},signal:controller.signal,onChange:()=>{},onStatus:()=>{},polling:false});
 const started=source.start(saved);
 resolveLayout({cells:[{symbol:'MGCG7'},{symbol:'MGCG7'}]});
 await started;
 assert.deepEqual(calls.map(c=>[c.action,c.body.contractId]),[['market-catalogue',undefined],['market-bars','mgc']]);
 controller.abort();
});


test('successful startup history requests do not introduce an artificial cooldown',async()=>{
 const {createRestChartSource}=require('./liveRestCharts');
 const {createChartLoadDiagnostics}=require('./liveChartLoadDiagnostics');
 const controller=new AbortController(),diagnostics=createChartLoadDiagnostics();
 const contract={id:'mgc',name:'MGCG7',description:'MGC',tickSize:.1,tickValue:1,activeContract:true};
 const bars=[{time:60,open:100,high:101,low:99,close:100,volume:3}];
 const source=createRestChartSource({signal:controller.signal,diagnostics,polling:false,onChange:()=>{},onStatus:()=>{},request:async(action,body)=>action==='market-catalogue'?{contracts:[contract],timing:{source:'provider'}}:{contractId:'mgc',receivedAt:Date.now(),bars,...(body.history?{timeframe:body.history.timeframe,before:body.history.before,searchedFrom:0}:{})}});
 await source.start();
 await source.readHistoricalPage('MGCG7','1d',120,'initial');
 controller.abort();
 const requests=diagnostics.snapshot().events.filter(e=>e.kind==='REST queued request');
 assert.equal(requests.length,3);
 // No fixed sleep: tests use the fake server; actual timer scheduling can vary.
 assert.ok(requests.every(e=>e.attempts===1&&e.rateLimits===0));
});


test('continuous daily pages follow fixed roll continuations while minute seed and other intervals stay exact',async()=>{
 const {createRestChartSource}=require('./liveRestCharts');
 const controller=new AbortController(),calls=[],g='CON.F.US.MGC.G27',z='CON.F.US.MGC.Z26',q='CON.F.US.MGC.Q26';
 const contract={id:g,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true};
 const date=s=>Date.parse(s+'T00:00:00Z'),before=date('2026-12-08')/1000,boundaries=[date('2026-11-25'),date('2026-07-29'),date('2026-06-01')];
 let pages=0;
 const source=createRestChartSource({signal:controller.signal,polling:false,onChange:()=>{},onStatus:()=>{},request:async(action,body)=>{
  calls.push({action,body});
  if(action==='market-catalogue')return {contracts:[contract],continuousHistory:{contractId:g,version:1,firstTradingDate:'2026-06-01',endTradingDateExclusive:'2026-12-01'}};
  if(!body.history)return {contractId:g,receivedAt:Date.now(),bars:[]};
  const p=body.history;
  if(p.timeframe!=='1d')return {contractId:g,timeframe:p.timeframe,before:p.before,searchedFrom:0,receivedAt:Date.now(),bars:[]};
  const i=pages++,id=[g,z,q][i],start=boundaries[i];
  return {contractId:g,timeframe:'1d',before:p.before,searchedFrom:start,receivedAt:Date.now(),continuousVersion:1,sourceContractId:id,nextBefore:i<2?start:null,bars:[{time:start/1000,open:100,high:101,low:99,close:100,volume:12,sourceContractId:id,adjustmentTicks:[0,289,883][i]}]};
 }});
 await source.start();
 const result=await source.readHistoricalPage('MGCG7','1d',before,'initial');
 assert.deepEqual(result.bars.map(b=>b.sourceContractId),[q,z,g]);
 assert.deepEqual(calls.filter(c=>c.body.history).map(c=>[c.body.history.dailyMode,c.body.history.continuousVersion]),[['initial',1],['older',1],['older',1]]);
 await source.readHistoricalPage('MGCG7','5m',before);
 assert.equal(calls.at(-1).body.history.continuousVersion,undefined);
 assert.equal(calls[1].body.history,undefined);
 controller.abort();
});

test('two registered map versions attach only to their matching active delivery',()=>{
 const c=(id,name,tickSize,activeContract=true)=>({id,name,tickSize,tickValue:1,activeContract});
 const g=c('CON.F.US.MGC.G27','MGCG7',.1),z=c('CON.F.US.MNQ.Z26','MNQZ6',.25),h=c('CON.F.US.MNQ.H27','MNQH7',.25,false);
 const m=(contractId,version)=>({contractId,version,firstTradingDate:'2026-06-01',endTradingDateExclusive:'2026-12-08'});
 const markets=providerChartMarkets([g,z,h],[m(g.id,1),m(z.id,2),m(h.id,3)]);
 assert.deepEqual(markets.map(x=>x.continuousHistory?.version),[1,2,undefined]);
 assert.throws(()=>providerChartMarkets([g],[m(g.id,1),m(g.id,2)]),/Invalid continuous map catalogue/);
});
test('MNQ daily and hourly pages request only their own map version; other intervals stay exact',async()=>{
 const {createRestChartSource}=require('./liveRestCharts'),controller=new AbortController(),calls=[];
 const id='CON.F.US.MNQ.Z26',gold='CON.F.US.MGC.G27',contract={id,name:'MNQZ6',tickSize:.25,tickValue:.5,activeContract:true};
 const before=Date.parse('2026-12-08T00:00:00Z')/1000;
 const source=createRestChartSource({signal:controller.signal,polling:false,onChange:()=>{},onStatus:()=>{},request:async(action,body)=>{
  calls.push({action,body});
  if(action==='market-catalogue')return {contracts:[contract],continuousHistories:[{contractId:gold,version:1},{contractId:id,version:2}]};
  const p=body.history;
  return {contractId:id,receivedAt:Date.now(),bars:[],...(p?{timeframe:p.timeframe,before:p.before,searchedFrom:p.before-3600000,continuousVersion:p.continuousVersion,nextBefore:null}:{})};
 }});
 await source.start();
 await source.readHistoricalPage('MNQZ6','1d',before,'initial');
 await source.readHistoricalPage('MNQZ6','1h',before);
 await source.readHistoricalPage('MNQZ6','5m',before);
 assert.deepEqual(calls.filter(x=>x.body.history).map(x=>x.body.history.continuousVersion),[2,2,undefined]);
 controller.abort();
});

test('advertised MGC native intervals use the map and exclusive continuation; quotes and unadvertised intervals remain exact',async()=>{
 const {createRestChartSource}=require('./liveRestCharts'),controller=new AbortController(),calls=[];
 const g='CON.F.US.MGC.G27',z='CON.F.US.MGC.Z26',contract={id:g,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true};
 const boundary=Date.parse('2026-11-24T23:00:00Z'),floor=Date.parse('2026-11-24T21:00:00Z');
 const nativeIntraday={firstHourUtc:new Date(floor).toISOString(),timeframes:['1m','5m','15m','30m']};
 const source=createRestChartSource({signal:controller.signal,polling:false,onChange:()=>{},onStatus:()=>{},request:async(action,body)=>{
  calls.push({action,body});
  if(action==='market-catalogue')return {contracts:[contract],continuousHistories:[{contractId:g,version:4,nativeIntraday}]};
  const p=body.history;if(!p)return {contractId:g,receivedAt:Date.now(),bars:[]};
  if(!p.continuousVersion)return {contractId:g,timeframe:p.timeframe,before:p.before,searchedFrom:0,receivedAt:Date.now(),bars:[]};
  const older=p.before===boundary,id=older?z:g,time=older?boundary-2*3600000:boundary;
  return {contractId:g,timeframe:p.timeframe,before:p.before,searchedFrom:older?floor:boundary,receivedAt:Date.now(),continuousVersion:4,sourceContractId:id,nextBefore:older?null:boundary,bars:[{time:time/1000,open:100,high:101,low:99,close:100,volume:12,sourceContractId:id,adjustmentTicks:older?289:0}]};
 }});
 await source.start();
 for(const tf of nativeIntraday.timeframes){
  const r=await source.readHistoricalPage('MGCG7',tf,(boundary+3600000)/1000);
  assert.deepEqual(r.bars.map(b=>b.sourceContractId),[z,g]);
  assert.deepEqual(calls.slice(-2).map(x=>[x.body.history.continuousVersion,x.body.history.before]),[[4,boundary+3600000],[4,boundary]]);
 }
 for(const tf of ['2m','3m','10m','2h','4h']){
  await source.readHistoricalPage('MGCG7',tf,(boundary+3600000)/1000);
  assert.equal(calls.at(-1).body.history.continuousVersion,undefined);
 }
 assert.equal(calls[1].body.history,undefined);
 controller.abort();
});
test('native capability is opt-in, requires valid floor and allowlisted intervals, and never attaches to inactive contracts',()=>{
 const id='CON.F.US.MGC.G27',c={id,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true},nativeIntraday={firstHourUtc:'2026-11-24T21:00:00.000Z',timeframes:['1m','5m','15m','30m']};
 const m={contractId:id,version:4,nativeIntraday};
 assert.deepEqual(providerChartMarkets([c],[m])[0].continuousHistory.nativeIntraday,nativeIntraday);
 for(const n of [{...nativeIntraday,timeframes:['1m','4h']},{...nativeIntraday,timeframes:['1m','1m']},{...nativeIntraday,firstHourUtc:'2026-11-24T21:01:00.000Z'},null]){
  assert.equal(providerChartMarkets([c],[{...m,nativeIntraday:n}])[0].continuousHistory.nativeIntraday,undefined);
 }
 assert.equal(providerChartMarkets([{...c,activeContract:false}],[m])[0].continuousHistory,undefined);
});

test('archive capability is advertised and selected chart enrollment is exposed without loading other markets',async()=>{
 const {createRestChartSource}=require('./liveRestCharts');
 const controller=new AbortController(),snapshots=[],calls=[];
 const source=createRestChartSource({signal:controller.signal,polling:false,onChange:x=>snapshots.push(x),onStatus:()=>{},request:async(action,body)=>{
  calls.push(action);
  if(action==='market-catalogue')return {archiveSupported:true,contracts:[{id:'CON.F.US.MGC.G27',name:'MGCG27',tickSize:.1,tickValue:1,activeContract:true},{id:'CON.F.US.MNQ.Z26',name:'MNQZ26',tickSize:.25,tickValue:.5,activeContract:true}]};
  return {contractId:body.contractId,receivedAt:Date.now(),bars:[],archiveStatus:'saved'};
 }});
 await source.start({cells:[{symbol:'MGCG27'}]});controller.abort();
 assert.deepEqual(calls,['market-catalogue','market-bars']);
 assert.equal(snapshots.at(-1).series.MGCG27.archiveStatus,'saved');
 assert.equal(snapshots.at(-1).series.MNQZ26,undefined);
});

test('local representative preview remains available during provider history backoff',async()=>{
 const {createRestChartSource}=require('./liveRestCharts'),controller=new AbortController();
 const id='CON.F.US.MGC.G27',contract={id,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true},calls=[];
 const source=createRestChartSource({signal:controller.signal,polling:false,onChange:()=>{},onStatus:()=>{},request:async(action,body)=>{
  calls.push(action);
  if(action==='market-catalogue')return {contracts:[contract]};
  if(action==='market-continuous-preview')return {anchor:id,bars:[],endExclusive:'2026-12-08'};
  if(body.history)throw Object.assign(Error('Provider rate limited'),{status:429,code:'provider_rate_limited',retryAfterMs:60000});
  return {contractId:id,receivedAt:Date.now(),bars:[]};
 }});
 try{
  await source.start();
  await assert.rejects(source.readHistoricalPage('MGCG7','1d',120,'initial'),/rate limited/);
  const preview=await Promise.race([source.readRepresentativeArchive('MGCG7'),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('Preview blocked by provider cooldown')),1000);controller.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});})]);
  assert.equal(preview.anchor,id);assert.equal(calls.at(-1),'market-continuous-preview');
 }finally{controller.abort();}
});

test('chart limiter runs two candle loads together, exclusive actions alone and in order',async()=>{
 const {createChartLimiter}=require('./liveRestCharts');
 const limiter=createChartLimiter(2),log=[];let running=0,peak=0;
 const job=(name,exclusive,ms)=>limiter.run(exclusive,async()=>{
  running++;peak=Math.max(peak,running);log.push('start '+name+' '+running);
  await new Promise(r=>setTimeout(r,ms));running--;log.push('end '+name);
 });
 await Promise.all([job('catalogue',true,5),job('bars1',false,20),job('bars2',false,20),job('bars3',false,5),job('archive',true,5)]);
 assert.equal(peak,2);
 assert.deepEqual(log.slice(0,4),['start catalogue 1','end catalogue','start bars1 1','start bars2 2']);
 assert.ok(log.indexOf('start archive 1')>log.lastIndexOf('end bars3'));
 assert.ok(log.indexOf('start bars3 1')>0||log.indexOf('start bars3 2')>0);
});

test('the first hour of a trading day shows its daily candle, live price and countdown',async()=>{
 const {createRestChartSource}=require('./liveRestCharts');
 const {createLiveNativeHistory}=require('./liveNativeHistory'),{createRepresentativeHistoryReader}=require('./liveRepresentativeHistory'),{liveCountdownTimeframe}=require('./liveChartStatus');
 // Sunday 23:13 UTC. TopstepX dates the candle Monday 00:00 UTC, ahead of the clock.
 const now=Date.parse('2026-12-27T23:13:20Z'),day=Date.parse('2026-12-28T00:00Z')/1000,friday=day-4*86400;
 const row=(time,close)=>({time,open:3641,high:3678,low:3621,close,volume:9});
 const contract={id:'CON.F.US.MGC.G27',name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true},controller=new AbortController(),modes=[];
 const source=createRestChartSource({signal:controller.signal,polling:false,onChange:()=>{},onStatus:()=>{},request:async(action,body)=>{
  if(action==='market-catalogue')return {contracts:[contract]};
  if(!body.history)return {contractId:contract.id,receivedAt:now,bars:[]};
  const h=body.history;modes.push(h.dailyMode);
  return {contractId:contract.id,timeframe:'1d',before:h.before,searchedFrom:0,receivedAt:now,bars:[row(friday,3651.9),row(day,3650)]};
 }});
 await source.start();
 const archive={endExclusive:'2026-12-24T00:00:00.000Z',bars:[{...row(friday-86400,3640),sourceContractId:contract.id,adjustmentTicks:0}]};
 const history=createLiveNativeHistory(createRepresentativeHistoryReader(()=>archive,source.readHistoricalPage),()=>{},()=>now);
 await history.page('MGCG7','1d');
 const status=history.status('MGCG7','1d');
 assert.deepEqual([status.error,status.tailUnavailable,status.tailTime],[null,false,day]);
 const minute={time:Math.floor(now/60000)*60,open:3651,high:3651.5,low:3650.5,close:3651.2,volume:3},market={instrument:'MGC',key:contract.id,contract};
 const shown=history.compose('MGCG7','1d',[minute],{market,contract,baseTimeframe:'1m',receivedAt:now,status:'Connected'});
 assert.deepEqual([shown.at(-1).time,shown.at(-1).close],[day,3651.2]);
 assert.equal(liveCountdownTimeframe({connection:{state:'connected'},market:{state:'open'}},'1d',{market,daily:status,lastTime:shown.at(-1).time,at:now}),'22h');
 assert.deepEqual(modes,['initial']);controller.abort();
});
