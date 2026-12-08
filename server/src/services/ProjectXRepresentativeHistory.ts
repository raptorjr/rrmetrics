// Read-only representative daily history. This is deliberately separate
// from approved Live history, order/position prices and replay execution.
import type {Db} from '../db/connection';
import type {ArchiveCandle} from '../db/projectx-candle-archive';
import {projectXMarketKey} from '../db/projectx-market-registry';
import {historicalDeliveryHypotheses} from './ProjectXInitialHistory';
import {createContinuousPriceAdjuster} from './ProjectXContinuousHistory';
import {readHybridArchivedCandles,readHybridArchiveRange} from './ProjectXArchiveParquet';
import {createHash} from 'node:crypto';
import type {ChartHistoryPage} from './ProjectXChartMirror';
const DAY=86400,HOUR=3600;
const policy='dominant-delivery-prior-native-close-daily-preview-v1';
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hourCycle:'h23',hour:'2-digit'});
// Observed session template, not a universal futures exchange calendar.
const supportedSessions=new Set(['CON.F.US.MGC','CON.F.US.MNQ','CON.F.US.MES']);
const day=(t:number)=>new Date(t*1000).toISOString().slice(0,10);
const date=(v:unknown)=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return NaN;
 const t=Date.parse(v+'T00:00:00Z')/1000;
 return Number.isSafeInteger(t)&&day(t)===v?t:NaN;
};
function sessionStart(t:number){
 for(const h of [22,23]){
  const start=t-DAY+h*HOUR;
  if(fmt.format(new Date(start*1000))==='17')return start;
 }
 throw Error('Unknown session boundary.');
}
type Segment={contractId:string;firstTradingDate:string;adjustmentTicks:number};
type Transition={from:string;to:string;crossoverDate:string;previousDate:string;gapTicks:number};
type Candidate={anchor:string;tickSize:number;segments:Segment[];transitions:Transition[];searchStart:string;searchEndExclusive:string;reason:string;checked:{id:string;status:string;count:number}[]};
type PreviewBar=ArchiveCandle&{sourceContractId:string;adjustmentTicks:number;source:'native-daily'|'complete-hourly-session'|'verified-holiday-split'};
type ReadDaily=(id:string,before:number)=>Promise<ArchiveCandle[]>;
type ReadHourly=(id:string,start:number,end:number)=>Promise<ArchiveCandle[]>;
const fields=['open','high','low','close'] as const;
function index(rows:ArchiveCandle[],start:number,end:number,step:number,max:number){
 if(!Array.isArray(rows)||rows.length>max||rows.some((b,i)=>!b||!Number.isSafeInteger(b.time)||b.time<start||b.time>=end||b.time%step||i>0&&rows[i-1].time>=b.time||![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.volume<0||b.high<Math.max(b.open,b.low,b.close)||b.low>Math.min(b.open,b.high,b.close)))throw Error('Invalid native archive rows.');
 return new Map(rows.map(b=>[b.time,b]));
}
function aggregate(rows:ArchiveCandle[],time:number):ArchiveCandle{
 return {time,open:rows[0].open,high:Math.max(...rows.map(b=>b.high)),low:Math.min(...rows.map(b=>b.low)),close:rows.at(-1)!.close,volume:rows.reduce((n,b)=>n+b.volume,0)};
}
function completeSession(hours:Map<number,ArchiveCandle>,t:number,count:number){
 const start=sessionStart(t),rows:ArchiveCandle[]=[];
 for(let i=0;i<count;i++){
  const b=hours.get(start+i*HOUR);if(!b)return null;rows.push(b);
 }
 // Do not call an unexpected extended session complete.
 for(let i=count;i<24;i++)if(hours.has(start+i*HOUR))return null;
 return aggregate(rows,t);
}
function sameCandle(a:ArchiveCandle,b:ArchiveCandle){return fields.every(k=>a[k]===b[k])&&a.volume===b.volume;}
export async function buildRepresentativeDailyPreview(value:unknown,readDaily:ReadDaily,readHourly:ReadHourly){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid candidate report.');
 const r=value as Candidate;
 const root=projectXMarketKey(r.anchor);
 if(!root||typeof r.anchor!=='string'||!Number.isFinite(r.tickSize)||r.tickSize<=0)throw Error('Invalid candidate anchor.');
 const hypotheses=historicalDeliveryHypotheses(r.anchor),start=Date.parse(r.searchStart)/1000,end=Date.parse(r.searchEndExclusive)/1000;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<2*DAY||start%DAY||end%DAY||end<=start||end-start>365*DAY||!Array.isArray(r.segments)||!r.segments.length||r.segments.length>13||!Array.isArray(r.transitions)||r.transitions.length!==r.segments.length-1||!Array.isArray(r.checked)||r.checked.length>13||r.segments.at(-1)?.contractId!==r.anchor||r.segments.at(-1)?.adjustmentTicks!==0)throw Error('Invalid candidate scope.');
 const starts:number[]=[],ids=new Set<string>();
 for(const s of r.segments){
  const t=date(s?.firstTradingDate);
  if(!s||!hypotheses.includes(s.contractId)||ids.has(s.contractId)||!Number.isSafeInteger(s.adjustmentTicks)||!Number.isFinite(t)||t<start||t>=end||starts.length&&t<=starts.at(-1)!||!r.checked.some(c=>c?.id===s.contractId&&c.status==='daily'&&c.count>0))throw Error('Invalid candidate segment.');
  ids.add(s.contractId);starts.push(t);
 }
 const daily=new Map<string,Map<number,ArchiveCandle>>();
 for(const s of r.segments){
  const rows=await readDaily(s.contractId,end);
  daily.set(s.contractId,index(rows,0,end,DAY,400));
 }
 // Revalidate the original recorded close spreads against current local
 // rows. Never silently reuse an offset after source prices have changed.
 for(let i=0;i<r.transitions.length;i++){
  const t=r.transitions[i],old=r.segments[i],next=r.segments[i+1],prev=date(t?.previousDate),cross=date(t?.crossoverDate);
  if(!t||t.from!==old.contractId||t.to!==next.contractId||cross!==starts[i+1]||!Number.isFinite(prev)||prev<starts[i]||cross-prev<DAY||cross-prev>4*DAY||hypotheses.indexOf(old.contractId)<=hypotheses.indexOf(next.contractId)||!Number.isSafeInteger(t.gapTicks)||old.adjustmentTicks-next.adjustmentTicks!==t.gapTicks)throw Error('Invalid rollover evidence.');
  const a=daily.get(old.contractId)!.get(prev),b=daily.get(next.contractId)!.get(prev),aNext=daily.get(old.contractId)!.get(cross),bNext=daily.get(next.contractId)!.get(cross);
  if(!a||!b||!aNext||!bNext||[a,b,aNext,bNext].some(x=>x.volume<=0)||a.volume<b.volume||bNext.volume<=aNext.volume)throw Error('Missing or changed rollover overlap.');
  const adjust=createContinuousPriceAdjuster(r.tickSize,t.gapTicks);
  if(adjust(a.close)!==b.close)throw Error('Native rollover close changed.');
 }
 const bars:PreviewBar[]=[],missingWeekdays:string[]=[];
 for(let i=0;i<r.segments.length;i++){
  const s=r.segments[i],from=starts[i],until=starts[i+1]??end,rows=daily.get(s.contractId)!;
  const hours=supportedSessions.has(root)?index(await readHourly(s.contractId,from-DAY,until),from-DAY,until,HOUR,365*24+24):new Map<number,ArchiveCandle>();
  const adjust=createContinuousPriceAdjuster(r.tickSize,s.adjustmentTicks);
  const emit=(b:ArchiveCandle,source:PreviewBar['source'])=>bars.push({...b,open:adjust(b.open),high:adjust(b.high),low:adjust(b.low),close:adjust(b.close),sourceContractId:s.contractId,adjustmentTicks:s.adjustmentTicks,source});
  // Only the previously verified exact-delivery holiday exception: two
  // complete 21-hour sessions must reconcile to the combined native row.
  const th=date('2026-11-26'),fr=th+DAY;
  let split:ArchiveCandle[]|null=null;
  if(s.contractId==='CON.F.US.MGC.G27'&&from<=th-DAY&&until>fr&&rows.has(th-DAY)&&!rows.has(th)&&rows.has(fr)){
   const a=completeSession(hours,th,21),b=completeSession(hours,fr,21);
   if(a&&b&&sameCandle(aggregate([a,b],fr),rows.get(fr)!))split=[a,b];
  }
  for(let t=from;t<until;t+=DAY){
   if(split&&(t===th||t===fr)){emit(split[t===th?0:1],'verified-holiday-split');continue;}
   const native=rows.get(t),weekday=new Date(t*1000).getUTCDay();
   if(!native){if(weekday!==0&&weekday!==6)missingWeekdays.push(day(t));continue;}
   // A daily label still needs a native observation. No invented dates or
   // generic early-close assumptions; partial hours leave native OHLC intact.
   const hourly=weekday>=1&&weekday<=5&&supportedSessions.has(root)?completeSession(hours,t,23):null;
   emit(hourly??native,hourly?'complete-hourly-session':'native-daily');
  }
 }
 if(!bars.length)throw Error('No local preview candles.');
 return {policy,anchor:r.anchor,tickSize:r.tickSize,marketKey:root,segments:r.segments,transitions:r.transitions,reason:r.reason,
  from:day(starts[0]),endExclusive:day(end),bars,missingWeekdays,
  counts:{hourly:bars.filter(b=>b.source==='complete-hourly-session').length,native:bars.filter(b=>b.source==='native-daily').length,holiday:bars.filter(b=>b.source==='verified-holiday-split').length},
  chartApproved:false,intradayBoundariesVerified:false,topstepXEquivalent:false,completeCoverage:false};
}

export type RepresentativeHourlyTimeframe='1h'|'2h'|'4h';
type HourlyPreviewBar=ArchiveCandle&{sourceContractId:string;adjustmentTicks:number;source:'native-hourly'|'aggregated-hourly';observedHours:number};
// Representative only: candidate session openings select the delivery.
// Independently recheck paired exact native hours before producing a chart.
export async function buildRepresentativeHourlyPreview(value:unknown,readDaily:ReadDaily,readHourly:ReadHourly,timeframe:RepresentativeHourlyTimeframe){
 const size=timeframe==='1h'?1:timeframe==='2h'?2:timeframe==='4h'?4:0;
 if(!size)throw Error('Unsupported hourly preview interval.');
 const cached=new Map<string,ArchiveCandle[]>();
 const daily=await buildRepresentativeDailyPreview(value,readDaily,async(id,from,end)=>{
  const rows=await readHourly(id,from,end);cached.set(id,rows);return rows;
 });
 if(!supportedSessions.has(daily.marketKey))throw Error('Unsupported session template.');
 const days=new Map(daily.bars.map(b=>[b.time,b]));
 for(const transition of daily.transitions){
  const prev=date(transition.previousDate),cross=date(transition.crossoverDate);
  const count=days.get(prev)?.source==='verified-holiday-split'?21:23;
  const closing=sessionStart(prev)+(count-1)*HOUR,opening=sessionStart(cross);
  const pair:ArchiveCandle[]=[];
  for(const id of [transition.from,transition.to]){
   const before=index(await readHourly(id,closing,closing+HOUR),closing,closing+HOUR,HOUR,1).get(closing);
   const after=index(await readHourly(id,opening,opening+HOUR),opening,opening+HOUR,HOUR,1).get(opening);
   if(!before||!after)throw Error('Missing paired hourly rollover evidence.');
   pair.push(before);
  }
  if(createContinuousPriceAdjuster(daily.tickSize,transition.gapTicks)(pair[0].close)!==pair[1].close)throw Error('Hourly rollover close differs from native daily evidence.');
 }
 const buckets=new Map<number,HourlyPreviewBar[]>();
 let observedHours=0;
 for(let i=0;i<daily.segments.length;i++){
  const segment=daily.segments[i],start=sessionStart(date(segment.firstTradingDate)),end=sessionStart(date(daily.segments[i+1]?.firstTradingDate??daily.endExclusive));
  const adjust=createContinuousPriceAdjuster(daily.tickSize,segment.adjustmentTicks);
  for(const b of cached.get(segment.contractId)??[]){
   if(b.time<start||b.time>=end)continue;
   const row:HourlyPreviewBar={...b,open:adjust(b.open),high:adjust(b.high),low:adjust(b.low),close:adjust(b.close),sourceContractId:segment.contractId,adjustmentTicks:segment.adjustmentTicks,source:'native-hourly',observedHours:1};
   const key=Math.floor(b.time/(size*HOUR))*size*HOUR;
   const group=buckets.get(key)??[];group.push(row);buckets.set(key,group);observedHours++;
  }
 }
 const bars:HourlyPreviewBar[]=[];
 let mixedBuckets=0,partialBuckets=0,omittedHours=0;
 for(const [time,rows] of [...buckets].sort((a,b)=>a[0]-b[0])){
  // Never mix deliveries in one UTC bucket, even if both prices have
  // the same adjusted value. Keep actual shortened/partial buckets visible.
  if(rows.some(b=>b.sourceContractId!==rows[0].sourceContractId)){
   mixedBuckets++;omittedHours+=rows.length;continue;
  }
  if(rows.length<size)partialBuckets++;
  bars.push({...aggregate(rows,time),sourceContractId:rows[0].sourceContractId,adjustmentTicks:rows[0].adjustmentTicks,source:size===1?'native-hourly':'aggregated-hourly',observedHours:rows.length});
 }
 if(!bars.length)throw Error('No local hourly preview candles.');
 return {...daily,policy:'dominant-delivery-prior-native-close-hourly-preview-v1',timeframe,bars,
  counts:{observedHours,partialBuckets,mixedBuckets,omittedHours},
  chartApproved:false,intradayBoundariesVerified:false,topstepXEquivalent:false,completeCoverage:false};
}
// Separate from the independently sample-verified maps. Candidate cutovers
// use local observed evidence rather than a market-name allowlist.
const intradaySteps:Record<string,number>={'1m':60,'2m':120,'3m':180,'5m':300,'10m':600,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400};
type IntradaySegment=Segment&{start:number;boundarySource:'regular-chicago'|'observed-break'|'initial-date'};
export type RepresentativeIntradayMap={anchor:string;tickSize:number;segments:IntradaySegment[];version:string};
export async function buildRepresentativeIntradayMap(value:unknown,readDaily:ReadDaily,readHourly:ReadHourly):Promise<RepresentativeIntradayMap|null>{
 const nativeDays=new Map<string,ArchiveCandle[]>();
 const daily=await buildRepresentativeDailyPreview(value,async(id,before)=>{
  const rows=await readDaily(id,before);nativeDays.set(id,rows);return rows;
 },async()=>[]);
 if(daily.segments.length<2)return null;
 const starts:{start:number;boundarySource:IntradaySegment['boundarySource']}[]=[];
 for(const roll of daily.transitions){
  const prev=date(roll.previousDate),cross=date(roll.crossoverDate);
  const closing=sessionStart(prev)+22*HOUR,opening=sessionStart(cross);
  const aDay=nativeDays.get(roll.from)?.find(b=>b.time===prev),bDay=nativeDays.get(roll.to)?.find(b=>b.time===prev);
  if(!aDay||!bDay)return null;
  const from=prev-DAY,to=cross+DAY;
  const a=index(await readHourly(roll.from,from,to),from,to,HOUR,(to-from)/HOUR);
  const b=index(await readHourly(roll.to,from,to),from,to,HOUR,(to-from)/HOUR);
  const adjust=createContinuousPriceAdjuster(daily.tickSize,roll.gapTicks);
  const matches=(t:number)=>!!a.get(t)&&!!b.get(t)&&adjust(a.get(t)!.close)===b.get(t)!.close;
  // Common session hypothesis: check both closing and opening observations.
  if(matches(closing)&&a.has(opening)&&b.has(opening)){
   starts.push({start:opening,boundarySource:'regular-chicago'});continue;
  }
  // Other schedules: exact paired native daily closing prices followed by
  // a common opening after an observed break in the crossover envelope.
  const closes=[...a.keys()].filter(t=>t>=prev&&t<prev+DAY&&b.has(t)&&a.get(t)!.close===aDay.close&&b.get(t)!.close===bDay.close);
  const last=closes.at(-1);
  if(last===undefined)return null;
  const openings=[...a.keys()].filter(t=>t>=Math.max(last+2*HOUR,cross-DAY)&&t<cross+DAY&&b.has(t)&&!a.has(t-HOUR)&&!b.has(t-HOUR));
  const first=openings[0];
  if(first===undefined)return null;
  starts.push({start:first,boundarySource:'observed-break'});
 }
 const regular=starts.every(x=>x.boundarySource==='regular-chicago'),firstDate=date(daily.segments[0].firstTradingDate);
 const segments:IntradaySegment[]=daily.segments.map((s,i)=>({...s,...(i===0?{start:regular?sessionStart(firstDate):firstDate,boundarySource:regular?'regular-chicago' as const:'initial-date' as const}:starts[i-1])}));
 if(segments.some((s,i)=>i>0&&s.start<=segments[i-1].start))return null;
 const version=createHash('sha256').update(JSON.stringify({policy:'representative-intraday-v1',anchor:daily.anchor,tickSize:daily.tickSize,segments})).digest('hex');
 return {anchor:daily.anchor,tickSize:daily.tickSize,segments,version};
}
type NativePageResult={bars:ArchiveCandle[];searchedFrom:number;receivedAt:number;sourceLimitReached?:boolean;archiveRows?:number;archiveReadStatus?:string};
type ReadNativePage=(id:string,page:ChartHistoryPage,minimumStart:number)=>Promise<NativePageResult>;
// Select one exact delivery per request. UTC buckets crossing a candidate
// cutover are conservatively omitted, never mixed.
export async function readRepresentativeIntradayPage(map:RepresentativeIntradayMap,page:ChartHistoryPage,read:ReadNativePage,now=Date.now){
 const step=intradaySteps[page.timeframe]*1000;
 if(!step||!Number.isSafeInteger(page.before)||page.before%step||page.before>now())throw Error('Invalid representative page.');
 const base={contractId:map.anchor,timeframe:page.timeframe,before:page.before,representativeVersion:map.version,representativeStatus:'representative' as const};
 for(let i=map.segments.length-1;i>=0;i--){
  const segment=map.segments[i],start=Math.ceil(segment.start*1000/step)*step;
  const end=Math.min(page.before,i===map.segments.length-1?page.before:Math.floor(map.segments[i+1].start*1000/step)*step);
  if(start>=end)continue;
  const result=await read(segment.contractId,{timeframe:page.timeframe,before:end},start);
  const rows=[...index(result.bars,start/1000,end/1000,step/1000,1000).values()];
  const adjust=createContinuousPriceAdjuster(map.tickSize,segment.adjustmentTicks);
  const bars=rows.map(b=>({...b,open:adjust(b.open),high:adjust(b.high),low:adjust(b.low),close:adjust(b.close),sourceContractId:segment.contractId,adjustmentTicks:segment.adjustmentTicks}));
  const floor=Math.max(start,Math.ceil(result.searchedFrom/step)*step),boundary=Math.floor(segment.start*1000/step)*step;
  let nextBefore:number|null=null;
  if(!result.sourceLimitReached&&bars.length<1000){
   // The provider search floor does not certify that a bounded archive page
   // reached the delivery start. Drain older archive pages before rolling.
   const oldest=bars[0]?.time*1000;
   if(floor===start&&(result.archiveRows??0)>0&&oldest>start)nextBefore=oldest;
   else if(floor===start&&i>0)nextBefore=boundary;
   else if(!bars.length&&floor<end&&floor>start)nextBefore=floor;
  }
  return {...result,...base,bars,sourceContractId:segment.contractId,nextBefore,searchedFrom:result.searchedFrom};
 }
 return {...base,bars:[],sourceContractId:null,nextBefore:null,searchedFrom:page.before,receivedAt:now(),sourceLimitReached:false};
}
type ReadMinutes=(id:string,start:number,end:number)=>Promise<ArchiveCandle[]>;
const iso=(t:number)=>new Date(t*1000).toISOString();
function windowCoverage(rows:ArchiveCandle[],start:number,end:number,step:number){
 const indexed=index(rows,start,end,step,(end-start)/step);
 const missing=[] as string[];
 for(let t=start;t<end;t+=step)if(!indexed.has(t))missing.push(iso(t));
 return {observed:rows.length,expected:(end-start)/step,first:rows.length?iso(rows[0].time):null,last:rows.length?iso(rows.at(-1)!.time):null,missing};
}
// Inventory the actual native slots, not scheduler cursors. The regular
// template is a comparison reference, not an exchange holiday calendar.
export async function buildRepresentativeIntradayCoverage(value:unknown,readDaily:ReadDaily,readHourly:ReadHourly,readMinutes:ReadMinutes){
 const hourlyById=new Map<string,ArchiveCandle[]>();
 const preview=await buildRepresentativeDailyPreview(value,readDaily,async(id,from,end)=>{
  const rows=await readHourly(id,from,end);
  hourlyById.set(id,rows);
  return rows;
 });
 const {anchor,marketKey,tickSize,segments,transitions,reason}=preview;
 const status={anchor,marketKey,tickSize,reason,chartApproved:false,intradayBoundariesVerified:false,completeCoverage:false};
 if(!supportedSessions.has(marketKey))return {...status,status:'unsupported-session-template' as const,segments:[],boundaries:[]};
 const dailyByTime=new Map(preview.bars.map(b=>[b.time,b]));
 const summaries=[];
 for(let i=0;i<segments.length;i++){
  const segment=segments[i],from=date(segment.firstTradingDate),until=date(segments[i+1]?.firstTradingDate??preview.endExclusive);
  const first=sessionStart(from),end=sessionStart(until),rows=(hourlyById.get(segment.contractId)??[]).filter(b=>b.time>=first&&b.time<end);
  const byTime=new Map(rows.map(b=>[b.time,b])),assigned=new Set<number>();
  const exceptions=[] as {date:string;source:string;observed:number;templateHours:number;missingUtc:string[];unexpectedUtc:string[]}[];
  let complete=0,partial=0,absent=0,unclassified=0,holiday=0,expectedHours=0,observedExpectedHours=0;
  for(let t=from;t<until;t+=DAY){
   const weekday=new Date(t*1000).getUTCDay();
   if(weekday===0||weekday===6)continue;
   const start=sessionStart(t),daily=dailyByTime.get(t),source=daily?.source??'no-native-daily-label',count=source==='verified-holiday-split'?21:23;
   const missing=[] as string[],unexpected=[] as string[];
   let observed=0;
   for(let h=0;h<24;h++){
    const at=start+h*HOUR,has=byTime.has(at);
    if(has)assigned.add(at);
    if(h<count){if(has)observed++;else missing.push(iso(at));}
    else if(has)unexpected.push(iso(at));
   }
   if(!daily){
    // A missing daily label may be a holiday. Never call its missing
    // template slots a known coverage gap.
    unclassified++;exceptions.push({date:day(t),source,observed,templateHours:count,missingUtc:[],unexpectedUtc:unexpected});continue;
   }
   expectedHours+=count;observedExpectedHours+=observed;
   if(observed===count&&!unexpected.length){complete++;if(count===21)holiday++;continue;}
   if(observed===0)absent++;else partial++;
   exceptions.push({date:day(t),source,observed,templateHours:count,missingUtc:missing,unexpectedUtc:unexpected});
  }
  summaries.push({contractId:segment.contractId,from:segment.firstTradingDate,endExclusive:day(until),adjustmentTicks:segment.adjustmentTicks,
   candidateStartUtc:iso(first),candidateEndUtcExclusive:iso(end),observedHours:rows.length,firstObservedUtc:rows.length?iso(rows[0].time):null,lastObservedUtc:rows.length?iso(rows.at(-1)!.time):null,
   completeSessions:complete,verifiedShortSessions:holiday,partialSessions:partial,noObservedHoursSessions:absent,unclassifiedWeekdays:unclassified,
   expectedHours,observedExpectedHours,unassignedUtc:rows.filter(b=>!assigned.has(b.time)).map(b=>iso(b.time)),exceptions});
 }
 const boundaries=[];
 for(const transition of transitions){
  const prev=date(transition.previousDate),cross=date(transition.crossoverDate),previousDaily=dailyByTime.get(prev);
  const previousCount=previousDaily?.source==='verified-holiday-split'?21:23;
  const previousLast=sessionStart(prev)+(previousCount-1)*HOUR,nextFirst=sessionStart(cross);
  const sides=[];
  let priorCloseA:number|null=null,priorCloseB:number|null=null;
  for(const [position,id] of [['outgoing',transition.from],['incoming',transition.to]] as const){
   // Both deliveries, same prior closing hour and candidate opening hour.
   // Explicit reads also cover the Friday outside an incoming segment's
   // Sunday-start overlap. No new provider calls or inferred fills.
   const before=await readHourly(id,previousLast,previousLast+HOUR),after=await readHourly(id,nextFirst,nextFirst+HOUR);
   const closing=windowCoverage(before,previousLast,previousLast+HOUR,HOUR),opening=windowCoverage(after,nextFirst,nextFirst+HOUR,HOUR);
   if(position==='outgoing')priorCloseA=before[0]?.close??null;else priorCloseB=before[0]?.close??null;
   const closingMinutes=windowCoverage(await readMinutes(id,previousLast,previousLast+HOUR),previousLast,previousLast+HOUR,60);
   const openingMinutes=windowCoverage(await readMinutes(id,nextFirst,nextFirst+HOUR),nextFirst,nextFirst+HOUR,60);
   sides.push({position,contractId:id,closing,opening,closingMinutes,openingMinutes});
  }
  const gap=priorCloseA!==null&&priorCloseB!==null?Math.round(createContinuousPriceAdjuster(tickSize,0)(priorCloseB)/tickSize)-Math.round(createContinuousPriceAdjuster(tickSize,0)(priorCloseA)/tickSize):null;
  boundaries.push({...transition,candidateOpeningUtc:iso(nextFirst),priorClosingHourUtc:iso(previousLast),pairedCloseGapTicks:gap,pairedCloseMatchesDaily:gap!==null&&gap===transition.gapTicks,
   outgoingClosingHourPresent:sides[0].closing.observed===1,incomingOpeningHourPresent:sides[1].opening.observed===1,sides});
 }
 return {...status,status:'inventory-only' as const,segments:summaries,boundaries,interpretation:'Actual exact-delivery hourly and minute observations. Expected hours compare native daily labels to the regular Chicago session template or the previously verified holiday split. Missing native weekday labels remain unclassified; gaps may be closures, not missing trades. Candidate openings and matching gaps are evidence, not approved intraday cutovers.'};
}

function readRepresentativeCandidate(db:Db,owner:string,connectionId:string,anchor:string){
 const row=db.prepare(`SELECT j.report,j.tick_size AS tickSize,s.tick_size AS selectedTick FROM archive_initial_history j
 JOIN archive_root_follow f ON f.owner_id=j.owner_id AND f.connection_id=j.connection_id AND f.market_key=j.market_key AND f.contract_id=j.contract_id
 JOIN selected_deliveries s ON s.owner_id=j.owner_id AND s.connection_id=j.connection_id AND s.contract_id=j.contract_id AND s.market_key=j.market_key
 WHERE j.owner_id=? AND j.connection_id=? AND j.contract_id=? AND j.stage='complete' AND j.report IS NOT NULL`).get(owner,connectionId,anchor) as {report:string;tickSize:number;selectedTick:number}|undefined;
 if(!row)return null;
 const r=JSON.parse(row.report);
 if(r.anchor!==anchor||r.tickSize!==row.tickSize||row.tickSize!==row.selectedTick)throw Error('Candidate scope mismatch.');
 return r;
}
function representativeReaders(db:Db,dir:string,owner:string,connectionId:string){
 const readDaily:ReadDaily=(id,before)=>readHybridArchivedCandles(db,dir,owner,connectionId,id,'1d',before,400);
 const readHourly:ReadHourly=async(id,start,end)=>{
  const bars:ArchiveCandle[]=[];
  for(let from=start;from<end;from+=31*DAY){
   const page=await readHybridArchiveRange(db,dir,owner,{connectionId,contractId:id,timeframe:'1h',start:from,end:Math.min(end,from+31*DAY),limit:800});
   if(page.nextAfter!==null)throw Error('Unexpected hourly archive truncation.');
   bars.push(...page.bars);
  }
  return bars;
 };
 const readMinutes:ReadMinutes=async(id,start,end)=>{
  const page=await readHybridArchiveRange(db,dir,owner,{connectionId,contractId:id,timeframe:'1m',start,end,limit:60});
  if(page.nextAfter!==null)throw Error('Unexpected minute archive truncation.');
  return page.bars;
 };
 return {readDaily,readHourly,readMinutes};
}
export async function readRepresentativeDailyPreview(db:Db,dir:string,owner:string,connectionId:string,anchor:string){
 const r=readRepresentativeCandidate(db,owner,connectionId,anchor);
 if(!r)return null;
 const {readDaily,readHourly}=representativeReaders(db,dir,owner,connectionId);
 return buildRepresentativeDailyPreview(r,readDaily,readHourly);
}
export async function readRepresentativeHourlyPreview(db:Db,dir:string,owner:string,connectionId:string,anchor:string,timeframe:RepresentativeHourlyTimeframe){
 const r=readRepresentativeCandidate(db,owner,connectionId,anchor);
 if(!r)return null;
 const {readDaily,readHourly}=representativeReaders(db,dir,owner,connectionId);
 return buildRepresentativeHourlyPreview(r,readDaily,readHourly,timeframe);
}
export async function readRepresentativeIntradayMap(db:Db,dir:string,owner:string,connectionId:string,anchor:string){
 const candidate=readRepresentativeCandidate(db,owner,connectionId,anchor);
 if(!candidate)return null;
 const {readDaily,readHourly}=representativeReaders(db,dir,owner,connectionId);
 return buildRepresentativeIntradayMap(candidate,readDaily,readHourly);
}
export async function readRepresentativeIntradayCoverage(db:Db,dir:string,owner:string,connectionId:string){
 const jobs=db.prepare(`SELECT j.contract_id AS anchor FROM archive_initial_history j
 JOIN archive_root_follow f ON f.owner_id=j.owner_id AND f.connection_id=j.connection_id AND f.market_key=j.market_key AND f.contract_id=j.contract_id
 WHERE j.owner_id=? AND j.connection_id=? AND j.stage='complete' AND j.report IS NOT NULL ORDER BY j.market_key LIMIT 7`).all(owner,connectionId) as {anchor:string}[];
 const {readDaily,readHourly,readMinutes}=representativeReaders(db,dir,owner,connectionId);
 const reports=[];
 for(const {anchor} of jobs.slice(0,6)){
  try{
   const r=readRepresentativeCandidate(db,owner,connectionId,anchor);
   if(!r)throw Error('Candidate unavailable.');
   reports.push(await buildRepresentativeIntradayCoverage(r,readDaily,readHourly,readMinutes));
  }catch{reports.push({anchor,status:'unavailable-or-invalid-local-evidence',chartApproved:false,intradayBoundariesVerified:false});}
 }
 return {version:1,reports,truncated:jobs.length>6,chartApproved:false,intradayBoundariesVerified:false};
}
