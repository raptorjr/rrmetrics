import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readContinuousHistoryPage,continuousHistoryPlan} from './ProjectXContinuousHistory';
import type {MgcLiveMap,ContinuousLiveMap} from '../db/projectx-market-registry';
const q='CON.F.US.MGC.Q26',z='CON.F.US.MGC.Z26',g='CON.F.US.MGC.G27';
const map:MgcLiveMap={contractId:g,version:1,tickSize:.1,firstTradingDate:'2026-06-01',endTradingDateExclusive:'2026-12-01',endHourUtcExclusive:'2026-11-30T23:00:00.000Z',segments:[
 {contractId:q,firstTradingDate:'2026-06-01',firstHourUtc:'2026-05-31T22:00:00.000Z',adjustmentTicks:883},
 {contractId:z,firstTradingDate:'2026-07-29',firstHourUtc:'2026-07-28T22:00:00.000Z',adjustmentTicks:289},
 {contractId:g,firstTradingDate:'2026-11-25',firstHourUtc:'2026-11-24T23:00:00.000Z',adjustmentTicks:0}
]};
const ms=Date.parse,signal=new AbortController().signal,now=()=>ms('2026-12-08T12:00Z');
const bar=(t:string,o=100)=>({t,o,h:o+1,l:o-1,c:o,v:12});
const response=(rows:unknown[])=>new Response(JSON.stringify({success:true,errorCode:0,bars:rows}));
test('daily continuation selects exact delivery, preserves volume and provenance, filters inclusive boundary and prior-day leakage',async()=>{
 const page={timeframe:'1d',before:ms('2026-11-25T00:00Z'),dailyMode:'older' as const};
 const fetcher=(async(_url,opts)=>{
  const body=JSON.parse(String(opts?.body));assert.equal(body.contractId,z);assert.equal(body.startTime,'2026-07-29T00:00:00.000Z');assert.equal(body.endTime,'2026-11-25T00:00:00.000Z');assert.equal(body.includePartialBar,false);
  return response([bar('2026-11-25T00:00Z'),bar('2026-11-24T00:00Z'),bar('2026-07-28T00:00Z')]);
 }) as typeof fetch;
 const r=await readContinuousHistoryPage('fixture',map,page,signal,fetcher,now);
 assert.equal(r.contractId,g);assert.equal(r.sourceContractId,z);assert.equal(r.nextBefore,ms('2026-07-29T00:00Z'));
 assert.deepEqual(r.bars,[{time:ms('2026-11-24T00:00Z')/1000,open:128.9,high:129.9,low:127.9,close:128.9,volume:12,sourceContractId:z,adjustmentTicks:289}]);
});
test('current daily initial/refresh remains exact, first boundary is exclusive and no earlier data is fetched',async()=>{
 const page={timeframe:'1d',before:ms('2026-12-08T10:00Z'),dailyMode:'initial' as const};
 const r=await readContinuousHistoryPage('fixture',map,page,signal,(async(_url,opts)=>{
  const body=JSON.parse(String(opts?.body));assert.equal(body.contractId,g);assert.equal(body.startTime,'2026-11-25T00:00:00.000Z');assert.equal(body.includePartialBar,true);
  return response([bar('2026-12-08T00:00Z')]);
 }) as typeof fetch,now);
 assert.equal(r.bars[0].close,100);assert.equal(r.nextBefore,ms('2026-11-25T00:00Z'));
 const empty=await readContinuousHistoryPage('fixture',map,{...page,before:ms('2026-06-01T00:00Z'),dailyMode:'older'},signal,(async()=>{throw Error('must not fetch');}) as typeof fetch,now);
 assert.equal(empty.bars.length,0);assert.equal(empty.nextBefore,null);
 assert.equal(continuousHistoryPlan(map,{timeframe:'1h',before:ms('2026-11-24T23:00Z')})?.segment.contractId,z);
 assert.equal(continuousHistoryPlan(map,{timeframe:'1h',before:ms('2026-11-25T00:00Z')})?.segment.contractId,g);
 assert.equal(continuousHistoryPlan(map,{timeframe:'1h',before:ms('2026-07-28T22:00Z')})?.segment.contractId,q);
 assert.throws(()=>continuousHistoryPlan(map,{timeframe:'5m',before:page.before}));
});
test('hourly rollover uses exact cutoff and never rounds off-tick provider bars',async()=>{
 const before=ms('2026-07-28T22:00Z'),page={timeframe:'1h',before};
 const fetcher=(async(_url,opts)=>{
  assert.equal(JSON.parse(String(opts?.body)).contractId,q);
  return response([bar('2026-07-28T20:00Z'),bar('2026-07-28T22:00Z')]);
 }) as typeof fetch;
 const r=await readContinuousHistoryPage('fixture',map,page,signal,fetcher,now);
 assert.equal(r.bars.length,1);assert.equal(r.bars[0].open,188.3);assert.equal(r.bars[0].sourceContractId,q);
 await assert.rejects(readContinuousHistoryPage('fixture',map,page,signal,(async()=>response([bar('2026-07-28T20:00Z',100.01)])) as typeof fetch,now));
});

 // Synthetic prices only. The explicit MNQ map represents sample-supported
 // boundaries, not a production registration or an automatic roll policy.
const m26='CON.F.US.MNQ.M26',u26='CON.F.US.MNQ.U26',z26='CON.F.US.MNQ.Z26';
const mnq:ContinuousLiveMap={contractId:z26,version:2,tickSize:.25,firstTradingDate:'2026-06-01',endTradingDateExclusive:'2026-12-08',endHourUtcExclusive:'2026-12-07T23:00:00.000Z',segments:[
 {contractId:m26,firstTradingDate:'2026-06-01',firstHourUtc:'2026-05-31T22:00:00.000Z',adjustmentTicks:2350},
 {contractId:u26,firstTradingDate:'2026-06-15',firstHourUtc:'2026-06-14T22:00:00.000Z',adjustmentTicks:1177},
 {contractId:z26,firstTradingDate:'2026-09-15',firstHourUtc:'2026-09-14T22:00:00.000Z',adjustmentTicks:0}
]};
test('second-root MNQ daily resolver applies quarter-point tick offsets and exclusive delivery boundaries',async()=>{
 const cases=[
  {before:'2026-06-15T00:00Z',day:'2026-06-12T00:00Z',source:m26,offset:587.5,ticks:2350,next:null},
  {before:'2026-09-15T00:00Z',day:'2026-09-14T00:00Z',source:u26,offset:294.25,ticks:1177,next:ms('2026-06-15T00:00Z')},
  {before:'2026-12-08T00:00Z',day:'2026-12-07T00:00Z',source:z26,offset:0,ticks:0,next:ms('2026-09-15T00:00Z')}
 ];
 for(const c of cases){
  const r=await readContinuousHistoryPage('fixture',mnq,{timeframe:'1d',before:ms(c.before),dailyMode:'older'},signal,(async(_url,opts)=>{
   const body=JSON.parse(String(opts?.body));assert.equal(body.contractId,c.source);assert.equal(body.includePartialBar,false);
   return response([bar(c.before,100.25),bar(c.day,100.25)]);
  }) as typeof fetch,now);
  assert.equal(r.continuousVersion,2);assert.equal(r.contractId,z26);assert.equal(r.sourceContractId,c.source);assert.equal(r.nextBefore,c.next);
  assert.deepEqual(r.bars,[{time:ms(c.day)/1000,open:100.25+c.offset,high:101.25+c.offset,low:99.25+c.offset,close:100.25+c.offset,volume:12,sourceContractId:c.source,adjustmentTicks:c.ticks}]);
 }
});
test('MNQ hourly resolver selects old delivery just before and new after each cutover',async()=>{
 const cutovers=[
  {before:'2026-06-14T22:00Z',old:m26,next:u26,previous:'2026-06-12T20:00Z',adjustment:587.5},
  {before:'2026-09-14T22:00Z',old:u26,next:z26,previous:'2026-09-14T20:00Z',adjustment:294.25}
 ];
 for(const c of cutovers){
  const before=ms(c.before);
  assert.equal(continuousHistoryPlan(mnq,{timeframe:'1h',before})?.segment.contractId,c.old);
  assert.equal(continuousHistoryPlan(mnq,{timeframe:'1h',before:before+3600000})?.segment.contractId,c.next);
  const r=await readContinuousHistoryPage('fixture',mnq,{timeframe:'1h',before},signal,(async(_url,opts)=>{
   assert.equal(JSON.parse(String(opts?.body)).contractId,c.old);
   return response([bar(c.previous,100.25),bar(c.before,100.25)]);
  }) as typeof fetch,now);
  assert.equal(r.bars.length,1);assert.equal(r.bars[0].open,100.25+c.adjustment);
 }
});
test('MNQ rejects off-tick input and does not request earlier than the evidence map',async()=>{
 const page={timeframe:'1h',before:ms('2026-06-14T22:00Z')};
 await assert.rejects(readContinuousHistoryPage('fixture',mnq,page,signal,(async()=>response([bar('2026-06-12T20:00Z',100.1)])) as typeof fetch,now));
 const empty=await readContinuousHistoryPage('fixture',mnq,{...page,before:ms('2026-05-31T22:00Z')},signal,(async()=>{throw Error('must not fetch');}) as typeof fetch,now);
 assert.equal(empty.bars.length,0);assert.equal(empty.nextBefore,null);
});
test('resolver applies a negative integer-tick adjustment using the map tick size',async()=>{
 const negative={...mnq,segments:mnq.segments.map((s,i)=>i===0?{...s,adjustmentTicks:-3}:s)};
 const r=await readContinuousHistoryPage('fixture',negative,{timeframe:'1d',before:ms('2026-06-15T00:00Z'),dailyMode:'older'},signal,(async()=>response([bar('2026-06-12T00:00Z',100.25)])) as typeof fetch,now);
 assert.equal(r.bars[0].open,99.5);assert.equal(r.bars[0].volume,12);
});
