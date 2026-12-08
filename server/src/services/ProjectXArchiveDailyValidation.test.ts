import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildArchiveDailyValidation} from './ProjectXArchiveDailyValidation';
import {createContinuousPriceAdjuster} from './ProjectXContinuousHistory';
const root='CON.F.US.MGC.',anchor=root+'G27',old=root+'Z26',previous=root+'V26';
const t=(d:string)=>Date.parse(d+'T00:00:00Z')/1000;
const b=(d:string,close=100)=>({time:t(d),open:close,high:close+1,low:close-1,close,volume:10});
const report={anchor,tickSize:.1,reason:'missing-adjacent-overlap',searchStart:'2026-09-01T00:00:00Z',searchEndExclusive:'2026-12-01T00:00:00Z',segments:[{contractId:old,firstTradingDate:'2026-11-23',adjustmentTicks:289},{contractId:anchor,firstTradingDate:'2026-11-25',adjustmentTicks:0}],checked:[{id:old,status:'daily',count:3},{id:anchor,status:'daily',count:3},{id:previous,status:'daily',count:2}]};
const rows=new Map([[previous,[b('2026-11-20'),b('2026-11-23')]],[old,[b('2026-11-23'),b('2026-11-24'),b('2026-11-25')]],[anchor,[b('2026-11-24',128.9),b('2026-11-25',130),b('2026-11-26',131)]]]);
test('validation uses native segment dates and exact tick adjustment without approving the candidate',async()=>{
 const result=await buildArchiveDailyValidation(report,async(id,before)=>(rows.get(id)??[]).filter(b=>b.time<before));
 assert.equal(result.chartApproved,false);
 assert.deepEqual(result.segments[0].samples.map(s=>[s.date,s.close]),[['2026-11-23',128.9],['2026-11-24',128.9]]);
 assert.deepEqual(result.segments[1].samples.map(s=>[s.date,s.close]),[['2026-11-25',130],['2026-11-26',131]]);
 assert.equal(result.earlierBoundary?.previousDelivery,previous);
 assert.equal(result.earlierBoundary?.observedPairs[0].days[0].date,'2026-11-20');
 assert.equal(createContinuousPriceAdjuster(.25,3)(-2),-1.25);
});
test('missing and incompatible samples are not presented as verified',async()=>{
 const empty=await buildArchiveDailyValidation(report,async()=>[]);
 assert.equal(empty.segments[0].firstCandidateDatePresent,false);assert.deepEqual(empty.segments[0].samples,[]);
 await assert.rejects(buildArchiveDailyValidation({...report,segments:[{...report.segments[0],contractId:'CON.F.US.MES.Z26'},report.segments[1]]},async()=>[]),/Invalid candidate/);
 await assert.rejects(buildArchiveDailyValidation(report,async()=>[b('2026-11-23',100.01)]));
});
