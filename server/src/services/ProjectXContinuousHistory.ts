import {readChartHistoryPage,type ChartHistoryPage} from './ProjectXChartMirror';
import type {MgcLiveMap} from '../db/projectx-market-registry';
import {MirrorError} from './ProjectXAccountMirror';
const invalid=()=>new MirrorError(502,'Invalid continuous history response.');
export function continuousHistoryPlan(map:MgcLiveMap,page:ChartHistoryPage){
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
export async function readContinuousHistoryPage(token:string,map:MgcLiveMap,page:ChartHistoryPage,signal:AbortSignal,fetcher:typeof fetch=fetch,now=Date.now,onProviderTiming?:(ms:number)=>void){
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
   // MGC .1 tick arithmetic; current exact contract prices stay untouched.
   return [k,plan.segment.adjustmentTicks?(ticks+plan.segment.adjustmentTicks)/10:b[k]];
  })) as Pick<typeof b,typeof fields[number]>;
  return {...b,...prices,sourceContractId:plan.segment.contractId,adjustmentTicks:plan.segment.adjustmentTicks};
 });
 // One provider request per HTTP request. Only cross when the bounded
 // range reached the cutover and was not potentially limit truncated.
 const nextBefore=plan.previous&&page.dailyMode!=='refresh'&&result.searchedFrom===plan.start&&bars.length<999?plan.start:null;
 return {...result,...base,bars,nextBefore,sourceContractId:plan.segment.contractId};
}
