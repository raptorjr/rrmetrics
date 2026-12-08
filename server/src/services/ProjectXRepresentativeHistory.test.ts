import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRepresentativeDailyPreview,buildRepresentativeIntradayCoverage,readRepresentativeIntradayCoverage} from './ProjectXRepresentativeHistory';
import Database from 'better-sqlite3';
import {initializeProjectXArchive,selectArchiveDelivery} from '../db/projectx-candle-archive';
import {readRepresentativeDailyPreview} from './ProjectXRepresentativeHistory';
const DAY=86400,HOUR=3600;
const t=(s:string)=>Date.parse(s)/1000;
const anchor='CON.F.US.MES.Z26',old='CON.F.US.MES.U26';
const bar=(time:number,close=100,volume=10,open=close)=>({time,open,high:Math.max(open,close)+2,low:Math.min(open,close)-2,close,volume});
const previous=t('2026-09-11T00:00Z'),cross=t('2026-09-14T00:00Z'),end=t('2026-09-16T00:00Z');
const report={anchor,tickSize:.25,searchStart:'2026-09-11T00:00Z',searchEndExclusive:'2026-09-16T00:00Z',reason:'search-boundary',segments:[{contractId:old,firstTradingDate:'2026-09-11',adjustmentTicks:8},{contractId:anchor,firstTradingDate:'2026-09-14',adjustmentTicks:0}],transitions:[{from:old,to:anchor,previousDate:'2026-09-11',crossoverDate:'2026-09-14',gapTicks:8}],checked:[{id:old,status:'daily',count:2},{id:anchor,status:'daily',count:3}]};
const daily=new Map([[old,[bar(previous,100,20),bar(cross,105,5)]],[anchor,[bar(previous,102,5),bar(cross,107,20),bar(cross+DAY,108,20)]]]);
const readDaily=async(id:string,before:number)=>(daily.get(id)??[]).filter(b=>b.time<before);
function session(start:number,count:number,price:number){return Array.from({length:count},(_,i)=>bar(start+i*HOUR,price,1,i===0?price-1:price));}
test('preview uses complete sessions and falls back to native rather than filling gaps; current leg unadjusted',async()=>{
 const hours=session(t('2026-09-13T22:00Z'),23,107);
 const result=await buildRepresentativeDailyPreview(report,readDaily,async(id,from,to)=>(id===anchor?hours:[]).filter(b=>b.time>=from&&b.time<to));
 assert.deepEqual(result.bars.map(b=>[b.time,b.source,b.close]),[[previous,'native-daily',102],[cross,'complete-hourly-session',107],[cross+DAY,'native-daily',108]]);
 assert.equal(result.bars[1].open,106);assert.equal(result.bars[1].volume,23);
 assert.deepEqual(result.counts,{hourly:1,native:2,holiday:0});
 assert.equal(result.chartApproved,false);assert.equal(result.topstepXEquivalent,false);assert.equal(result.intradayBoundariesVerified,false);
 const partial=await buildRepresentativeDailyPreview(report,readDaily,async(id)=>id===anchor?hours.filter((_,i)=>i!==5):[]);
 assert.equal(partial.bars[1].source,'native-daily');
 const noDate=await buildRepresentativeDailyPreview(report,async(id,before)=>(await readDaily(id,before)).filter(b=>b.time!==cross+DAY),async()=>[]);
 assert.deepEqual(noDate.missingWeekdays,['2026-09-15']);
});
test('candidate scope, offset, and current native overlap must all be valid',async()=>{
 await assert.rejects(buildRepresentativeDailyPreview({...report,segments:[{...report.segments[0],adjustmentTicks:10},report.segments[1]]},readDaily,async()=>[]),/rollover evidence/);
 await assert.rejects(buildRepresentativeDailyPreview(report,async(id,before)=>(await readDaily(id,before)).map(b=>id===anchor&&b.time===previous?bar(previous,103,5):b),async()=>[]),/close changed/);
 await assert.rejects(buildRepresentativeDailyPreview({...report,segments:[{...report.segments[0],contractId:'CON.F.US.MGC.U26'},report.segments[1]]},readDaily,async()=>[]),/candidate segment/);
});
test('exact verified holiday splits only with complete consecutive hourly sessions reconciling to native price and volume',async()=>{
 const id='CON.F.US.MGC.G27',th=t('2026-11-26T00:00Z'),fr=th+DAY;
 const a=session(t('2026-11-25T23:00Z'),21,100),b=session(t('2026-11-26T23:00Z'),21,101);
 const combined={time:fr,open:99,high:103,low:97,close:101,volume:42};
 const candidate={anchor:id,tickSize:.1,searchStart:'2026-11-25T00:00Z',searchEndExclusive:'2026-11-28T00:00Z',reason:'search-boundary',segments:[{contractId:id,firstTradingDate:'2026-11-25',adjustmentTicks:0}],transitions:[],checked:[{id,status:'daily',count:2}]};
 const days=[bar(th-DAY,99),combined];
 const result=await buildRepresentativeDailyPreview(candidate,async()=>days,async()=>[...a,...b]);
 assert.deepEqual(result.bars.map(x=>x.source),['native-daily','verified-holiday-split','verified-holiday-split']);
 assert.equal(result.bars[1].time,th);assert.equal(result.bars[2].volume,21);assert.deepEqual(result.missingWeekdays,[]);
 const incomplete=await buildRepresentativeDailyPreview(candidate,async()=>days,async()=>[...a.slice(1),...b]);
 assert.equal(incomplete.bars.length,2);assert.deepEqual(incomplete.missingWeekdays,['2026-11-26']);assert.equal(incomplete.bars[1].source,'native-daily');
});
test('preview reads only completed current owner and connection scope',async()=>{
 const db=new Database(':memory:');try{
  initializeProjectXArchive(db);selectArchiveDelivery(db,'owner','connection',{id:anchor,name:anchor,tickSize:.25},Date.now());
  assert.equal(await readRepresentativeDailyPreview(db,'unused','owner','connection',anchor),null);
  assert.equal(await readRepresentativeDailyPreview(db,'unused','other','connection',anchor),null);
 }finally{db.close();}
});

test('intraday inventory measures actual session slots and both exact deliveries at a weekend roll without approving it',async()=>{
 const friday=session(t('2026-09-10T22:00Z'),23,100),monday=session(t('2026-09-13T22:00Z'),23,107);
 const last=friday.at(-1)!.time,first=monday[0].time;
 const all=new Map([[old,[...friday,bar(first,105)]],[anchor,[bar(last,102),...monday,...session(t('2026-09-14T22:00Z'),23,108).filter((_,i)=>i!==8)]]]);
 const readHours=async(id:string,from:number,to:number)=>(all.get(id)??[]).filter(b=>b.time>=from&&b.time<to);
 const minuteCalls:string[]=[];
 const readMinutes=async(id:string,from:number,to:number)=>{
  minuteCalls.push(id+':'+from);
  return id===old&&from===last?Array.from({length:60},(_,i)=>bar(from+i*60,100)):id===anchor&&from===first?[bar(first,107)]:[];
 };
 const result=await buildRepresentativeIntradayCoverage(report,readDaily,readHours,readMinutes);
 assert.equal(result.status,'inventory-only');assert.equal(result.chartApproved,false);assert.equal(result.intradayBoundariesVerified,false);
 assert.equal(result.segments[0].completeSessions,1);
 assert.equal(result.segments[1].completeSessions,1);assert.equal(result.segments[1].partialSessions,1);
 assert.equal(result.segments[1].expectedHours,46);assert.equal(result.segments[1].observedExpectedHours,45);
 assert.deepEqual(result.segments[1].exceptions[0].missingUtc,[new Date((t('2026-09-14T22:00Z')+8*HOUR)*1000).toISOString()]);
 const roll=result.boundaries[0];assert.equal(roll.pairedCloseGapTicks,8);assert.equal(roll.pairedCloseMatchesDaily,true);
 assert.equal(roll.candidateOpeningUtc,'2026-09-13T22:00:00.000Z');
 assert.equal(roll.outgoingClosingHourPresent,true);assert.equal(roll.incomingOpeningHourPresent,true);
 assert.equal(roll.sides[0].closingMinutes.observed,60);assert.equal(roll.sides[1].openingMinutes.observed,1);
 assert.equal(minuteCalls.length,4);
 const missing=await buildRepresentativeIntradayCoverage(report,async(id,before)=>(await readDaily(id,before)).filter(b=>b.time!==cross+DAY),readHours,async()=>[]);
 assert.equal(missing.segments[1].unclassifiedWeekdays,1);assert.equal(missing.segments[1].expectedHours,23);
 assert.equal(missing.segments[1].exceptions[0].source,'no-native-daily-label');assert.deepEqual(missing.segments[1].exceptions[0].missingUtc,[]);
});
test('intraday inventory does not interpret absent minute or hourly records as a verified boundary',async()=>{
 const result=await buildRepresentativeIntradayCoverage(report,readDaily,async()=>[],async()=>[]);
 assert.equal(result.boundaries[0].pairedCloseGapTicks,null);assert.equal(result.boundaries[0].pairedCloseMatchesDaily,false);
 assert.equal(result.boundaries[0].incomingOpeningHourPresent,false);assert.equal(result.segments[1].noObservedHoursSessions,2);
 const db=new Database(':memory:');try{
  initializeProjectXArchive(db);selectArchiveDelivery(db,'owner','connection',{id:anchor,name:anchor,tickSize:.25},Date.now());
  assert.deepEqual((await readRepresentativeIntradayCoverage(db,'unused','other','connection')).reports,[]);
 }finally{db.close();}
});
