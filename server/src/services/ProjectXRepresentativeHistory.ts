// Read-only representative daily history. This is deliberately separate
// from approved Live history, order/position prices and replay execution.
import type {Db} from '../db/connection';
import type {ArchiveCandle} from '../db/projectx-candle-archive';
import {projectXMarketKey} from '../db/projectx-market-registry';
import {historicalDeliveryHypotheses} from './ProjectXInitialHistory';
import {createContinuousPriceAdjuster} from './ProjectXContinuousHistory';
import {readHybridArchivedCandles,readHybridArchiveRange} from './ProjectXArchiveParquet';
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
export async function readRepresentativeDailyPreview(db:Db,dir:string,owner:string,connectionId:string,anchor:string){
 const row=db.prepare(`SELECT j.report,j.tick_size AS tickSize,s.tick_size AS selectedTick FROM archive_initial_history j
 JOIN archive_root_follow f ON f.owner_id=j.owner_id AND f.connection_id=j.connection_id AND f.market_key=j.market_key AND f.contract_id=j.contract_id
 JOIN selected_deliveries s ON s.owner_id=j.owner_id AND s.connection_id=j.connection_id AND s.contract_id=j.contract_id AND s.market_key=j.market_key
 WHERE j.owner_id=? AND j.connection_id=? AND j.contract_id=? AND j.stage='complete' AND j.report IS NOT NULL`).get(owner,connectionId,anchor) as {report:string;tickSize:number;selectedTick:number}|undefined;
 if(!row)return null;
 const r=JSON.parse(row.report);
 if(r.anchor!==anchor||r.tickSize!==row.tickSize||row.tickSize!==row.selectedTick)throw Error('Candidate scope mismatch.');
 return buildRepresentativeDailyPreview(r,(id,before)=>readHybridArchivedCandles(db,dir,owner,connectionId,id,'1d',before,400),async(id,start,end)=>{
  const bars:ArchiveCandle[]=[];
  for(let from=start;from<end;from+=31*DAY){
   const page=await readHybridArchiveRange(db,dir,owner,{connectionId,contractId:id,timeframe:'1h',start:from,end:Math.min(end,from+31*DAY),limit:800});
   if(page.nextAfter!==null)throw Error('Unexpected hourly archive truncation.');
   bars.push(...page.bars);
  }
  return bars;
 });
}
