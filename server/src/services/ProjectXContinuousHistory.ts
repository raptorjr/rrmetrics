import {readChartHistoryPage,type ChartHistoryPage,type NativeArchiveCapture} from './ProjectXChartMirror';
import type {NativeArchiveRead} from './ProjectXArchiveChartHistory';
import type {ContinuousLiveMap} from '../db/projectx-market-registry';
import {MirrorError} from './ProjectXAccountMirror';
const invalid=()=>new MirrorError(502,'Invalid continuous history response.');
// Use integer decimal units to avoid floating point artifacts (e.g. 0.1
// multiplication) and keep the map's actual tick size rather than assuming MGC.
function tickUnits(tickSize:number){
 if(!Number.isFinite(tickSize)||tickSize<=0)throw invalid();
 for(let scale=1;scale<=1e9;scale*=10){
  const units=Math.round(tickSize*scale);
  if(Number.isSafeInteger(units)&&units>0&&units/scale===tickSize)return {scale,units};
 }
 throw invalid();
}
// Shared price conversion for verified charts and unapproved diagnostic
// samples. Do not change the original native candles.
export function createContinuousPriceAdjuster(tickSize:number,adjustmentTicks:number){
 const {scale,units}=tickUnits(tickSize);
 if(!Number.isSafeInteger(adjustmentTicks))throw invalid();
 return (price:number)=>{
  const value=price/tickSize,ticks=Math.round(value);
  if(!Number.isSafeInteger(ticks)||Math.abs(value-ticks)>1e-6||!Number.isSafeInteger(ticks+adjustmentTicks))throw invalid();
  const adjustedUnits=(ticks+adjustmentTicks)*units;
  if(!Number.isSafeInteger(adjustedUnits))throw invalid();
  return adjustmentTicks?adjustedUnits/scale:price;
 };
}
// A separate, explicit evidence scope is required for native minute history.
// Only advertise an independently sample-supported scope for an already verified map.
const nativeMinutes=['1m','2m','3m','5m','10m','15m','30m'] as const;
type NativeMinuteInterval=typeof nativeMinutes[number];
export type NativeIntradayScope={anchorContractId:string;mapVersion:number;firstHourUtc:string;timeframes:readonly NativeMinuteInterval[]};
// The route must first resolve the owner/connection-scoped approved map.
 // This additional capability is tied to the exact independently checked cutover,
 // not a universal retention rule or a new map registration.
export function verifiedNativeIntradayScope(map:ContinuousLiveMap|null):NativeIntradayScope|undefined{
 if(!map||map.contractId!=='CON.F.US.MGC.G27'||map.tickSize!==.1||!Number.isSafeInteger(map.version)||map.version<1||map.segments.length!==3)return undefined;
 const old=map.segments[1],anchor=map.segments[2];
 if(old.contractId!=='CON.F.US.MGC.Z26'||old.adjustmentTicks!==289||old.firstHourUtc!=='2026-07-28T22:00:00.000Z'||anchor.contractId!==map.contractId||anchor.adjustmentTicks!==0||anchor.firstHourUtc!=='2026-11-24T23:00:00.000Z')return undefined;
 return {anchorContractId:map.contractId,mapVersion:map.version,firstHourUtc:'2026-11-24T21:00:00.000Z',timeframes:['1m','5m','15m','30m']};
}
export function continuousHistoryPlan(map:ContinuousLiveMap,page:ChartHistoryPage,scope?:NativeIntradayScope){
 const native=page.timeframe!=='1d'&&page.timeframe!=='1h';
 let floor=0;
 if(native){
  const tf=page.timeframe as NativeMinuteInterval;
  if(!scope||scope.anchorContractId!==map.contractId||scope.mapVersion!==map.version||!nativeMinutes.includes(tf)||!scope.timeframes.includes(tf))throw invalid();
  floor=Date.parse(scope.firstHourUtc);
  if(!Number.isSafeInteger(floor)||floor<=0||floor%3600000!==0||new Date(floor).toISOString()!==scope.firstHourUtc||floor<Date.parse(map.segments[0].firstHourUtc))throw invalid();
  if(page.before<=floor)return null;
 }
 const daily=page.timeframe==='1d';
 const starts=map.segments.map(s=>Date.parse(daily?s.firstTradingDate+'T00:00:00.000Z':s.firstHourUtc));
 // Only the current zero-offset delivery can extend beyond the independently
 // sampled interval; older deliveries are strictly bounded by stored cutovers.
 let index=starts.length-1;
 while(index>=0&&starts[index]>=page.before)index--;
 if(index<0)return null;
 if(daily&&page.dailyMode==='refresh'&&index!==starts.length-1)throw invalid();
 return {segment:map.segments[index],start:Math.max(floor,starts[index]),previous:index>0&&starts[index]>floor,older:index<starts.length-1};
}
export async function readContinuousHistoryPage(token:string,map:ContinuousLiveMap,page:ChartHistoryPage,signal:AbortSignal,fetcher:typeof fetch=fetch,now=Date.now,onProviderTiming?:(ms:number)=>void,scope?:NativeIntradayScope,captureNative?:NativeArchiveCapture,readArchive?:NativeArchiveRead){
 const {units}=tickUnits(map.tickSize);
 const plan=continuousHistoryPlan(map,page,scope);
 const base={contractId:map.contractId,timeframe:page.timeframe,before:page.before,continuousVersion:map.version};
 if(!plan)return {...base,searchedFrom:page.before,receivedAt:now(),bars:[],nextBefore:null,sourceContractId:null,archiveRows:0,archiveReadStatus:'not-attempted' as const};
 const actualPage=plan.older&&page.timeframe==='1d'?{...page,dailyMode:'older' as const}:page;
 const validatedArchive:NativeArchiveRead|undefined=readArchive?async(...args)=>{
  const rows=await readArchive(...args);
  if(rows.some(b=>(page.timeframe==='1d'&&plan.older&&b.time%86400!==0)||(['open','high','low','close'] as const).some(k=>{const ticks=b[k]/map.tickSize,rounded=Math.round(ticks);return !Number.isSafeInteger(rounded)||Math.abs(ticks-rounded)>1e-6||!Number.isSafeInteger((rounded+plan.segment.adjustmentTicks)*units);})))throw invalid();
  return rows;
 }:undefined;
 const result=await readChartHistoryPage(token,plan.segment.contractId,actualPage,signal,fetcher,now,onProviderTiming,plan.start,captureNative,validatedArchive);
 const fields=['open','high','low','close'] as const;
 const adjust=createContinuousPriceAdjuster(map.tickSize,plan.segment.adjustmentTicks);
 const bars=result.bars.map(b=>{
  // No rounding of off-tick prices or unverified daily date keys.
  if(b.time*1000<plan.start||plan.older&&b.time*1000>=page.before||page.timeframe==='1d'&&plan.older&&b.time%86400!==0)throw invalid();
  const prices=Object.fromEntries(fields.map(k=>[k,adjust(b[k])])) as Pick<typeof b,typeof fields[number]>;
  return {...b,...prices,sourceContractId:plan.segment.contractId,adjustmentTicks:plan.segment.adjustmentTicks};
 });
 // One provider request per HTTP request. Only cross when the bounded
 // range reached the cutover and was not potentially limit truncated.
 const nextBefore=plan.previous&&page.dailyMode!=='refresh'&&result.searchedFrom===plan.start&&!result.sourceLimitReached&&bars.length<999?plan.start:null;
 return {...result,...base,bars,nextBefore,sourceContractId:plan.segment.contractId};
}
