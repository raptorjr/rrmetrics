import {readChartHistoryPage,type ChartHistoryPage} from './ProjectXChartMirror';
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
export function continuousHistoryPlan(map:ContinuousLiveMap,page:ChartHistoryPage){
 if(page.timeframe!=='1d'&&page.timeframe!=='1h')throw invalid();
 const daily=page.timeframe==='1d';
 const starts=map.segments.map(s=>Date.parse(daily?s.firstTradingDate+'T00:00:00.000Z':s.firstHourUtc));
 // Only the current zero-offset delivery can extend beyond the independently
 // sampled interval; older deliveries are strictly bounded by stored cutovers.
 let index=starts.length-1;
 while(index>=0&&starts[index]>=page.before)index--;
 if(index<0)return null;
 if(daily&&page.dailyMode==='refresh'&&index!==starts.length-1)throw invalid();
 return {segment:map.segments[index],start:starts[index],previous:index>0,older:index<starts.length-1};
}
export async function readContinuousHistoryPage(token:string,map:ContinuousLiveMap,page:ChartHistoryPage,signal:AbortSignal,fetcher:typeof fetch=fetch,now=Date.now,onProviderTiming?:(ms:number)=>void){
 const {scale,units}=tickUnits(map.tickSize);
 const plan=continuousHistoryPlan(map,page);
 const base={contractId:map.contractId,timeframe:page.timeframe,before:page.before,continuousVersion:map.version};
 if(!plan)return {...base,searchedFrom:page.before,receivedAt:now(),bars:[],nextBefore:null,sourceContractId:null};
 const actualPage=plan.older&&page.timeframe==='1d'?{...page,dailyMode:'older' as const}:page;
 const result=await readChartHistoryPage(token,plan.segment.contractId,actualPage,signal,fetcher,now,onProviderTiming,plan.start);
 const fields=['open','high','low','close'] as const;
 const bars=result.bars.map(b=>{
  // No rounding of off-tick prices or unverified daily date keys.
  if(b.time*1000<plan.start||plan.older&&b.time*1000>=page.before||page.timeframe==='1d'&&plan.older&&b.time%86400!==0)throw invalid();
  const prices=Object.fromEntries(fields.map(k=>{
   const value=b[k]/map.tickSize,ticks=Math.round(value);
   if(!Number.isSafeInteger(ticks)||Math.abs(value-ticks)>1e-6||!Number.isSafeInteger(ticks+plan.segment.adjustmentTicks))throw invalid();
   const adjustedUnits=(ticks+plan.segment.adjustmentTicks)*units;
   if(!Number.isSafeInteger(adjustedUnits))throw invalid();
   // Preserve current exact prices; older segments use their map's tick size.
   return [k,plan.segment.adjustmentTicks?adjustedUnits/scale:b[k]];
  })) as Pick<typeof b,typeof fields[number]>;
  return {...b,...prices,sourceContractId:plan.segment.contractId,adjustmentTicks:plan.segment.adjustmentTicks};
 });
 // One provider request per HTTP request. Only cross when the bounded
 // range reached the cutover and was not potentially limit truncated.
 const nextBefore=plan.previous&&page.dailyMode!=='refresh'&&result.searchedFrom===plan.start&&bars.length<999?plan.start:null;
 return {...result,...base,bars,nextBefore,sourceContractId:plan.segment.contractId};
}
