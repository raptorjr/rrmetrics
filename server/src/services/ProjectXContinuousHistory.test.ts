import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readContinuousHistoryPage,continuousHistoryPlan} from './ProjectXContinuousHistory';
import type {MgcLiveMap} from '../db/projectx-market-registry';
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
