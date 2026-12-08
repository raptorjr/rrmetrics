// Read-only, bounded comparison samples from the native archive. This
// is evidence preparation, NOT activation of a candidate continuous map.
import type {Db} from '../db/connection';
import type {ArchiveCandle} from '../db/projectx-candle-archive';
import {projectXMarketKey} from '../db/projectx-market-registry';
import {readHybridArchivedCandles} from './ProjectXArchiveParquet';
import {historicalDeliveryHypotheses} from './ProjectXInitialHistory';
import {createContinuousPriceAdjuster} from './ProjectXContinuousHistory';
const DAY=86400;
type Segment={contractId:string;firstTradingDate:string;adjustmentTicks:number};
type ReadDaily=(id:string,before:number)=>Promise<ArchiveCandle[]>;
const date=(v:unknown)=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return NaN;
 const ms=Date.parse(v+'T00:00:00Z');
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v?ms/1000:NaN;
};
const day=(t:number)=>new Date(t*1000).toISOString().slice(0,10);
function validateDaily(rows:ArchiveCandle[],end:number){
 if(!Array.isArray(rows)||rows.length>400||rows.some((b,i)=>!b||!Number.isSafeInteger(b.time)||b.time<0||b.time%DAY||b.time>=end||i>0&&rows[i-1].time>=b.time||![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.volume<0||b.high<Math.max(b.open,b.low,b.close)||b.low>Math.min(b.open,b.high,b.close)))throw Error('Invalid daily archive evidence.');
}
// Examine both deliveries at identical UTC hour starts around the prior
// daily close and candidate trading-day opening. The windows are diagnostic
// hypotheses, not asserted exchange sessions, cutovers or settlement times.
type ReadHourly=(id:string,before:number)=>Promise<ArchiveCandle[]>;
type Transition={from:string;to:string;crossoverDate:string;previousDate:string;gapTicks:number};
async function inspectHourlyBoundary(t:Transition,old:Segment,next:Segment,tickSize:number,read:ReadHourly){
 const previous=date(t.previousDate),crossover=date(t.crossoverDate),HOUR=3600;
 if(t.from!==old.contractId||t.to!==next.contractId||t.crossoverDate!==next.firstTradingDate||!Number.isSafeInteger(t.gapTicks)||old.adjustmentTicks-next.adjustmentTicks!==t.gapTicks||!Number.isFinite(previous)||!Number.isFinite(crossover)||previous<date(old.firstTradingDate)||crossover-previous<DAY||crossover-previous>4*DAY)throw Error('Invalid transition evidence.');
 const windows=[{label:'prior-date evening UTC',start:previous+18*HOUR,end:previous+DAY},{label:'candidate-session opening UTC',start:crossover-DAY+18*HOUR,end:crossover+4*HOUR}];
 const end=Math.max(...windows.map(w=>w.end));
 const indexes:Map<number,ArchiveCandle>[]=[];
 for(const segment of [old,next]){
  const rows=await read(segment.contractId,end);
  if(!Array.isArray(rows)||rows.length>120||rows.some((b,i)=>!b||!Number.isSafeInteger(b.time)||b.time<0||b.time%HOUR||b.time>=end||i>0&&rows[i-1].time>=b.time||![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.volume<0||b.high<Math.max(b.open,b.low,b.close)||b.low>Math.min(b.open,b.high,b.close)))throw Error('Invalid hourly archive evidence.');
  indexes.push(new Map(rows.map(b=>[b.time,b])));
 }
 const adjusters=[old,next].map(s=>createContinuousPriceAdjuster(tickSize,s.adjustmentTicks));
 const describe=(b:ArchiveCandle|undefined,i:number)=>{
  if(!b)return null;
  const adjust=adjusters[i];
  return {raw:[b.open,b.high,b.low,b.close],adjusted:[adjust(b.open),adjust(b.high),adjust(b.low),adjust(b.close)],volume:b.volume};
 };
 const hours=[...new Set(windows.flatMap(w=>Array.from({length:(w.end-w.start)/HOUR},(_,i)=>w.start+i*HOUR)))].sort((a,b)=>a-b).map(time=>{
  const a=indexes[0].get(time),b=indexes[1].get(time);
  const rawGapTicks=a&&b?Math.round(b.close/tickSize)-Math.round(a.close/tickSize):null;
  return {utc:new Date(time*1000).toISOString(),outgoing:describe(a,0),incoming:describe(b,1),rawGapTicks,differenceFromDailyGapTicks:rawGapTicks===null?null:rawGapTicks-t.gapTicks};
 });
 const pairedHours=hours.filter(h=>h.outgoing&&h.incoming).length;
 return {from:t.from,to:t.to,previousDate:t.previousDate,crossoverDate:t.crossoverDate,dailyGapTicks:t.gapTicks,pairedHours,windows:windows.map(w=>({label:w.label,start:new Date(w.start*1000).toISOString(),endExclusive:new Date(w.end*1000).toISOString()})),hours,chartApproved:false,intradayBoundariesVerified:false};
}
export async function buildArchiveDailyValidation(report:unknown,read:ReadDaily,readHourly?:ReadHourly){
 if(!report||typeof report!=='object'||Array.isArray(report))throw Error('Invalid candidate report.');
 const r=report as {anchor:string;tickSize:number;segments:Segment[];transitions?:Transition[];searchStart:string;searchEndExclusive:string;reason:string;checked:{id:string;status:string;count:number}[]};
 const root=projectXMarketKey(r.anchor),hypotheses=historicalDeliveryHypotheses(r.anchor);
 const start=Date.parse(r.searchStart)/1000,end=Date.parse(r.searchEndExclusive)/1000;
 if(!root||!Number.isFinite(r.tickSize)||r.tickSize<=0||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<DAY||start%DAY||end%DAY||end<=start||end-start>365*DAY||!Array.isArray(r.segments)||r.segments.length<1||r.segments.length>13||!Array.isArray(r.checked)||r.checked.length>13||r.segments.at(-1)?.contractId!==r.anchor||r.segments.at(-1)?.adjustmentTicks!==0)throw Error('Invalid daily candidate scope.');
 const seen=new Set<string>(),starts:number[]=[];
 for(const s of r.segments){
  const t=date(s?.firstTradingDate);
  if(!s||!hypotheses.includes(s.contractId)||seen.has(s.contractId)||!Number.isSafeInteger(s.adjustmentTicks)||!Number.isFinite(t)||t<start||t>=end||starts.length&&t<=starts.at(-1)!||!r.checked.some(c=>c?.id===s.contractId&&c.status==='daily'&&c.count>0))throw Error('Invalid candidate segments.');
  seen.add(s.contractId);starts.push(t);
 }
 const segments=[];
 for(let i=0;i<r.segments.length;i++){
  const s=r.segments[i],from=starts[i],until=starts[i+1]??end;
  const rows=await read(s.contractId,until);validateDaily(rows,until);
  const usable=rows.filter(b=>b.time>=from);
  const adjust=createContinuousPriceAdjuster(r.tickSize,s.adjustmentTicks);
  const positions=[...new Set([0,1,Math.floor(usable.length/2),usable.length-2,usable.length-1])].filter(n=>n>=0&&n<usable.length).sort((a,b)=>a-b);
  const samples=positions.map(n=>{
   const b=usable[n];
   return {date:day(b.time),open:adjust(b.open),high:adjust(b.high),low:adjust(b.low),close:adjust(b.close),volume:b.volume};
  });
  segments.push({contractId:s.contractId,from:day(from),endExclusive:day(until),adjustmentTicks:s.adjustmentTicks,observedDays:usable.length,firstCandidateDatePresent:usable[0]?.time===from,samples});
 }
 // Inspect the actual edge without proposing a fallback offset. Only the
 // immediately preceding compatible delivery and current earliest segment
 // are needed to diagnose a missing paired-session crossover.
 let earlierBoundary=null;
 if(r.reason==='missing-adjacent-overlap'){
  const first=r.segments[0],firstDate=starts[0],previous=hypotheses.slice(hypotheses.indexOf(first.contractId)+1).find(id=>r.checked.some(c=>c?.id===id&&c.status==='daily'&&c.count>0));
  if(previous){
   const limit=Math.min(end,firstDate+3*DAY),floor=Math.max(start,firstDate-7*DAY);
   const pairs=[];
   for(const id of [previous,first.contractId]){
    const rows=await read(id,limit);validateDaily(rows,limit);
    pairs.push({contractId:id,days:rows.filter(b=>b.time>=floor).map(b=>({date:day(b.time),close:b.close,volume:b.volume}))});
   }
   earlierBoundary={firstCandidateDate:first.firstTradingDate,previousDelivery:previous,observedPairs:pairs};
  }
 }
 const hourlyBoundaries=[];
 if(readHourly&&Array.isArray(r.transitions)&&r.transitions.length===r.segments.length-1){
  for(let i=0;i<r.transitions.length;i++){
   const t=r.transitions[i];
   try{hourlyBoundaries.push(await inspectHourlyBoundary(t,r.segments[i],r.segments[i+1],r.tickSize,readHourly));}
   catch{hourlyBoundaries.push({from:r.segments[i].contractId,to:r.segments[i+1].contractId,status:'unavailable-or-invalid-local-hourly-evidence',chartApproved:false,intradayBoundariesVerified:false});}
  }
 }
 return {anchor:r.anchor,tickSize:r.tickSize,segments,earlierBoundary,hourlyBoundaries,hourlyInterpretation:'OHLC arrays are open/high/low/close. UTC comparison windows are hypotheses only. Null bars are not evidence of no trading. Identical-hour close gaps do not establish the provider adjustment rule or cutover. No map is approved.',chartApproved:false,independentComparisonPending:true,interpretation:'Expected adjusted native daily prices; actual TopstepX chart samples must be compared independently. Holiday/session differences may remain. Not a complete coverage report.'};
}
export async function readArchiveDailyValidation(db:Db,dir:string,owner:string,connection:string){
 const jobs=db.prepare(`SELECT j.contract_id AS contractId,j.report FROM archive_initial_history j
 JOIN archive_root_follow f ON f.owner_id=j.owner_id AND f.connection_id=j.connection_id AND f.market_key=j.market_key AND f.contract_id=j.contract_id
 WHERE j.owner_id=? AND j.connection_id=? AND j.stage='complete' AND j.report IS NOT NULL ORDER BY j.market_key LIMIT 7`).all(owner,connection) as {contractId:string;report:string}[];
 const reports=[];
 for(const j of jobs.slice(0,6)){
  try{
   const r=JSON.parse(j.report);
   if(r.anchor!==j.contractId)throw Error('Candidate anchor mismatch.');
   reports.push(await buildArchiveDailyValidation(r,(id,before)=>readHybridArchivedCandles(db,dir,owner,connection,id,'1d',before,400),(id,before)=>readHybridArchivedCandles(db,dir,owner,connection,id,'1h',before,120)));
  }catch{reports.push({anchor:j.contractId,status:'unavailable-or-invalid-local-evidence',chartApproved:false});}
 }
 return {reports,truncated:jobs.length>6};
}
