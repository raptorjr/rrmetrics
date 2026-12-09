import {buildInitialDailyCandidate,historicalDeliveryHypotheses} from './ProjectXInitialHistory';
import {mergeArchivedNativePage,readArchiveWithAggregation} from './ProjectXArchiveChartHistory';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRepresentativeDailyPreview,buildRepresentativeHourlyPreview,buildRepresentativeIntradayMap,readRepresentativeIntradayPage,buildRepresentativeIntradayCoverage,readRepresentativeIntradayCoverage} from './ProjectXRepresentativeHistory';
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

test('hourly preview uses actual observations across candidate cutovers, preserves partial sessions and does not invent hours',async()=>{
 const friday=session(t('2026-09-10T22:00Z'),23,100),monday=session(t('2026-09-13T22:00Z'),23,107);
 const last=friday.at(-1)!.time,first=monday[0].time;
 const tuesday=session(t('2026-09-14T22:00Z'),23,108).filter((_,i)=>i!==8);
 const all=new Map([[old,[...friday,bar(first,105)]],[anchor,[bar(last,102),...monday,...tuesday]]]);
 const readHours=async(id:string,from:number,to:number)=>(all.get(id)??[]).filter(b=>b.time>=from&&b.time<to);
 const hourly=await buildRepresentativeHourlyPreview(report,readDaily,readHours,'1h');
 assert.equal(hourly.bars.length,68);
 assert.equal(hourly.bars.find(b=>b.time===last)?.close,102);
 assert.equal(hourly.bars.find(b=>b.time===first)?.sourceContractId,anchor);
 assert.equal(hourly.bars.some(b=>b.time===t('2026-09-15T06:00Z')),false);
 assert.equal(hourly.bars.every(b=>b.observedHours===1),true);
 assert.equal(hourly.chartApproved,false);assert.equal(hourly.intradayBoundariesVerified,false);
 for(const tf of ['2h','4h'] as const){
  const grouped=await buildRepresentativeHourlyPreview(report,readDaily,readHours,tf);
  const size=tf==='2h'?2:4;
  assert.equal(grouped.bars.every(b=>b.time%(size*HOUR)===0),true);
  assert.equal(grouped.bars.reduce((n,b)=>n+b.observedHours,0),68);
  assert.equal(grouped.bars.reduce((n,b)=>n+b.volume,0),68);
  assert.ok(grouped.counts.partialBuckets>0);
 }
 await assert.rejects(buildRepresentativeHourlyPreview(report,readDaily,async(id,from,to)=>(await readHours(id,from,to)).filter(b=>!(id===anchor&&b.time===last)),'1h'),/Missing paired hourly/);
 await assert.rejects(buildRepresentativeHourlyPreview(report,readDaily,async(id,from,to)=>(await readHours(id,from,to)).map(b=>id===anchor&&b.time===last?bar(last,103):b),'1h'),/Hourly rollover close differs/);
});
test('winter UTC four-hour rollover bucket never mixes deliveries',async()=>{
 const prev=t('2026-01-27T00:00Z'),crossDate=t('2026-01-28T00:00Z'),closing=t('2026-01-27T21:00Z'),opening=t('2026-01-27T23:00Z');
 const a='CON.F.US.MGC.G26',b='CON.F.US.MGC.J26';
 const candidate={anchor:b,tickSize:.1,searchStart:'2026-01-27T00:00Z',searchEndExclusive:'2026-01-29T00:00Z',reason:'search-boundary',segments:[{contractId:a,firstTradingDate:'2026-01-27',adjustmentTicks:20},{contractId:b,firstTradingDate:'2026-01-28',adjustmentTicks:0}],transitions:[{from:a,to:b,previousDate:'2026-01-27',crossoverDate:'2026-01-28',gapTicks:20}],checked:[{id:a,status:'daily',count:2},{id:b,status:'daily',count:2}]};
 const native=new Map([[a,[bar(prev,100,20),bar(crossDate,103,5)]],[b,[bar(prev,102,5),bar(crossDate,105,20)]]]);
 const hours=new Map([[a,[bar(closing-HOUR,99),bar(closing,100),bar(opening,103)]],[b,[bar(closing,102),bar(opening,104),bar(opening+HOUR,105)]]]);
 const rd=async(id:string,before:number)=>(native.get(id)??[]).filter(x=>x.time<before);
 const rh=async(id:string,from:number,to:number)=>(hours.get(id)??[]).filter(x=>x.time>=from&&x.time<to);
 const preview=await buildRepresentativeHourlyPreview(candidate,rd,rh,'4h');
 assert.equal(preview.counts.mixedBuckets,1);assert.equal(preview.counts.omittedHours,3);
 assert.equal(preview.bars.length,1);assert.equal(preview.bars[0].close,105);
 assert.equal(preview.bars[0].sourceContractId,b);
});

test('representative intraday map and pages cover every native interval without mixing deliveries',async()=>{
 const friday=session(t('2026-09-10T22:00Z'),23,100),monday=session(t('2026-09-13T22:00Z'),23,107);
 const last=friday.at(-1)!.time,first=monday[0].time;
 const all=new Map([[old,[...friday,bar(first,105)]],[anchor,[bar(last,102),...monday]]]);
 const rh=async(id:string,from:number,to:number)=>(all.get(id)??[]).filter(b=>b.time>=from&&b.time<to);
 const map=await buildRepresentativeIntradayMap(report,readDaily,rh);
 assert.ok(map);assert.equal(map.segments[1].start,first);
 for(const [tf,size] of Object.entries({'1m':60,'2m':120,'3m':180,'5m':300,'10m':600,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400})){
  const before=Math.ceil((first+DAY)/size)*size*1000;
  const calls:{id:string;before:number;start:number}[]=[];
  const read=async(id:string,page:{before:number},start:number)=>{
   calls.push({id,before:page.before,start});
   return {bars:[bar(start/1000,id===anchor?107:100)],searchedFrom:start,receivedAt:before};
  };
  const current=await readRepresentativeIntradayPage(map,{timeframe:tf,before},read,()=>before);
  assert.equal(current.bars[0].adjustmentTicks,0);assert.equal(current.bars[0].sourceContractId,anchor);
  assert.ok(current.nextBefore!==null);
  const older=await readRepresentativeIntradayPage(map,{timeframe:tf,before:current.nextBefore!},read,()=>before);
  assert.equal(older.bars[0].sourceContractId,old);assert.equal(older.bars[0].close,102);
  assert.ok(calls[0].start>=first*1000);assert.ok(calls[1].before<=first*1000);
 }
 assert.equal(await buildRepresentativeIntradayMap(report,readDaily,async()=>[]),null);
});
test('non-hardcoded market can use an observed break rather than assuming Chicago hours',async()=>{
 const a='CON.F.US.CL.U26',b='CON.F.US.CL.Z26';
 const candidate={...report,anchor:b,tickSize:.25,segments:report.segments.map((s,i)=>({...s,contractId:i?b:a})),transitions:[{...report.transitions[0],from:a,to:b}],checked:[{id:a,status:'daily',count:2},{id:b,status:'daily',count:3}]};
 const rd=async(id:string,before:number)=>readDaily(id===a?old:anchor,before);
 const close=t('2026-09-11T15:00Z'),open=t('2026-09-14T08:00Z');
 const hours=new Map([[a,[bar(close,100),bar(open,105)]],[b,[bar(close,102),bar(open,107)]]]);
 const map=await buildRepresentativeIntradayMap(candidate,rd,async(id,from,to)=>(hours.get(id)??[]).filter(x=>x.time>=from&&x.time<to));
 assert.ok(map);assert.equal(map.segments[1].start,open);assert.equal(map.segments[1].boundarySource,'observed-break');
});

test('representative paging drains a bounded archive page before crossing the roll',async()=>{
 const step=1800,start=t('2026-09-13T22:00Z'),before=(start+240*step)*1000;
 const map={anchor,tickSize:.25,version:'fixture',segments:[
  {contractId:old,firstTradingDate:'2026-09-11',adjustmentTicks:8,start:start-4*step,boundarySource:'regular-chicago' as const},
  {contractId:anchor,firstTradingDate:'2026-09-14',adjustmentTicks:0,start,boundarySource:'regular-chicago' as const},
 ]};
 const minutes=Array.from({length:7200},(_,i)=>bar(start+60*i,107));
 const read=async(id:string,page:{timeframe:string;before:number},minimum:number)=>{
  if(id===old)return {bars:[bar(minimum/1000,100)],searchedFrom:minimum,receivedAt:before};
  const merged=await mergeArchivedNativePage([],id,page.timeframe,page.before,minimum,minimum,false,
   (...args)=>readArchiveWithAggregation(async(_,tf,cursor,limit)=>tf==='1m'?minutes.filter(b=>b.time<cursor).slice(-limit):[],...args));
  return {...merged,searchedFrom:minimum,receivedAt:before};
 };
 const first=await readRepresentativeIntradayPage(map,{timeframe:'30m',before},read,()=>before);
 assert.equal(first.bars.length,166);
 assert.equal(first.nextBefore,first.bars[0].time*1000);
 const second=await readRepresentativeIntradayPage(map,{timeframe:'30m',before:first.nextBefore!},read,()=>before);
 assert.equal(second.bars.length,74);
 assert.equal(second.bars.at(-1)!.time+step,first.bars[0].time);
 assert.equal(second.nextBefore,start*1000);
 const third=await readRepresentativeIntradayPage(map,{timeframe:'30m',before:second.nextBefore!},read,()=>before);
 assert.equal(third.bars[0].sourceContractId,old);
});

for (const [market, outgoing, incoming, tickSize, splitSession] of [
 ['CL', 'CON.F.US.CLE.Z26', 'CON.F.US.CLE.F27', .01, false],
 ['ZN', 'CON.F.US.TYA.Z26', 'CON.F.US.TYA.H27', .015625, false],
 ['ZC', 'CON.F.US.ZCE.Z26', 'CON.F.US.ZCE.H27', .25, true],
] as const) {
 test(market+' discovers a roll and pages all representative intervals', async () => {
  const first=t('2026-12-01T00:00Z'), next=t('2026-12-02T00:00Z');
  const offset=3, incomingPrice=Number((100+offset*tickSize).toFixed(6));
  const dailySource=new Map<string,ReturnType<typeof bar>[]>([
   [outgoing,[bar(first,100,20),bar(next,100,5)]],
   [incoming,[bar(first,incomingPrice,5),bar(next,incomingPrice,20)]],
  ]);
  const series=[...dailySource].map(([id,bars])=>({id,bars}));
  const ids=historicalDeliveryHypotheses(incoming);
  assert.ok(ids.includes(outgoing));
  const candidate={...buildInitialDailyCandidate(incoming,tickSize,ids,series),
   searchStart:'2026-12-01T00:00Z',searchEndExclusive:'2026-12-03T00:00Z',
   checked:series.map(({id,bars})=>({id,status:'daily',count:bars.length})),
  };
  assert.deepEqual(candidate.segments.map(s=>s.contractId),[outgoing,incoming]);
  const closing=first+(splitSession?19:21)*HOUR;
  const opening=first+(splitSession?25:23)*HOUR;
  const dailyReader=async(id:string,before:number)=>(dailySource.get(id)??[]).filter(b=>b.time<before);
  const hourlyReader=async(id:string,from:number,before:number)=>[
   bar(closing,id===outgoing?100:incomingPrice),bar(opening,id===outgoing?100:incomingPrice),
  ].filter(b=>b.time>=from&&b.time<before);
  const dailyPreview=await buildRepresentativeDailyPreview(candidate,dailyReader,hourlyReader);
  assert.deepEqual(dailyPreview.bars.map(b=>[b.sourceContractId,b.adjustmentTicks,b.close,b.volume]),[
   [outgoing,offset,incomingPrice,20],[incoming,0,incomingPrice,20],
  ]);
  assert.equal(await buildRepresentativeIntradayMap(candidate,dailyReader,async()=>[]),null);
  const map=await buildRepresentativeIntradayMap(candidate,dailyReader,hourlyReader);
  assert.ok(map);
  assert.equal(map.segments[1].boundarySource,splitSession?'observed-break':'regular-chicago');
  assert.equal(map.segments[1].start,opening);
  for(const [timeframe,step] of Object.entries({'1m':60,'2m':120,'3m':180,'5m':300,'10m':600,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400})){
   const before=(Math.ceil(opening/step)+2)*step*1000;
   const calls:{id:string;before:number;start:number}[]=[];
   const read=async(id:string,page:{before:number},start:number)=>{
    calls.push({id,before:page.before,start});
    return {bars:[bar((page.before/1000)-step,id===outgoing?100:incomingPrice,17)],searchedFrom:start,receivedAt:before};
   };
   const current=await readRepresentativeIntradayPage(map,{timeframe,before},read,()=>before);
   assert.deepEqual(current.bars.map(b=>[b.sourceContractId,b.adjustmentTicks,b.close,b.volume]),[[incoming,0,incomingPrice,17]],timeframe);
   assert.ok(current.nextBefore);
   const prior=await readRepresentativeIntradayPage(map,{timeframe,before:current.nextBefore},read,()=>before);
   assert.deepEqual(prior.bars.map(b=>[b.sourceContractId,b.adjustmentTicks,b.close,b.volume]),[[outgoing,offset,incomingPrice,17]],timeframe);
   assert.ok(calls[0].start>=opening*1000&&calls[1].before<=opening*1000,timeframe);
  }
 });
}
