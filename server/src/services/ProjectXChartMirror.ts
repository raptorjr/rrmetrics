// Read-only chart data, using the existing journal token. No authentication,
// websocket, order API, or synthetic data is used.
import {foregroundProjectXFetch,backgroundProjectXFetch} from './ProjectXRequestBudget';
import {MirrorError,providerRetryDelay} from './ProjectXAccountMirror';
import {ARCHIVE_MAX_BATCH_BARS} from './ProjectXArchivePolicy';
type Route='Contract/available'|'History/retrieveBars';
type Row=Record<string,unknown>;
import type {NativeArchiveBatch} from '../db/projectx-candle-archive';
import {mergeArchivedNativePage,type NativeArchiveRead} from './ProjectXArchiveChartHistory';
type ProviderTiming=(ms:number)=>void;
export type NativeArchiveCapture=(batch:NativeArchiveBatch)=>void;
const elapsed=(at:number)=>Math.max(0,Math.round(performance.now()-at));
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const object=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const invalid=()=>new MirrorError(502,'Invalid market data response.');
async function read(token:string,route:Route,body:Row,field:string,signal:AbortSignal,fetcher:typeof fetch,onProviderTiming?:ProviderTiming){
 if(!token)throw new MirrorError(401,'Stored journal session unavailable.');
 const started=performance.now();
 const response=await fetcher('https://api.topstepx.com/api/'+route,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',accept:'text/plain'},body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),redirect:'error'});
 if(response.status===401||response.status===403)throw new MirrorError(401,'Stored journal session rejected.',undefined,undefined,response.status);
 if(response.status===429)throw new MirrorError(429,'Provider rate limit reached.',route,providerRetryDelay(response.headers.get('Retry-After')));
 if(!response.ok)throw invalid();
 const data:unknown=await response.json();
 onProviderTiming?.(elapsed(started));
 if(!object(data)||data.success!==true||data.errorCode!==0||!Array.isArray(data[field])||!(data[field] as unknown[]).every(object))throw invalid();
 return data[field] as Row[];
}
export type ChartContract={id:string;name:string;description:string;tickSize:number;tickValue:number;activeContract:boolean;symbolId:string|null};
export async function readChartContracts(token:string,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch,onProviderTiming?:ProviderTiming){
 const rows=await read(token,'Contract/available',{live:false},'contracts',signal,fetcher,onProviderTiming);
 if(rows.length>1000)throw invalid();
 const seen=new Set<string>(),contracts:ChartContract[]=[];
 for(const r of rows){
  if(!text(r.id,128)||!text(r.name,80)||!finite(r.tickSize)||r.tickSize<=0||!finite(r.tickValue)||r.tickValue<=0||typeof r.activeContract!=='boolean'||seen.has(r.id))throw invalid();
  seen.add(r.id);contracts.push({id:r.id,name:r.name,description:text(r.description,300)?r.description:r.name,tickSize:r.tickSize,tickValue:r.tickValue,activeContract:r.activeContract,symbolId:text(r.symbolId,128)?r.symbolId:null});
 }
 return contracts.sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}
// The last traded price as of the newest minute candle. null when the market
// has not traded for ten minutes.
export async function readLatestPrice(token:string,contractId:string,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch,now=Date.now):Promise<number|null>{
 if(!text(contractId,128))throw invalid();
 const end=now(),rows=await read(token,'History/retrieveBars',{contractId,live:false,startTime:new Date(end-600000).toISOString(),endTime:new Date(end).toISOString(),unit:2,unitNumber:1,limit:12,includePartialBar:true},'bars',signal,fetcher);
 let latest:{at:number;price:number}|null=null;
 for(const r of rows){const at=typeof r.t==='string'?Date.parse(r.t):NaN;if(!finite(at)||!finite(r.c)||r.c<=0)throw invalid();if(at>=end-660000&&at<=end+60000&&(!latest||at>latest.at))latest={at,price:r.c};}
 return latest?.price??null;
}
// The newest minute candle with volume, the forming one included. null when
// the market has not traded for ten minutes.
export async function readMinuteTail(token:string,contractId:string,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch,now=Date.now):Promise<{time:number;close:number;volume:number}|null>{
 if(!text(contractId,128))throw invalid();
 const end=now(),rows=await read(token,'History/retrieveBars',{contractId,live:false,startTime:new Date(end-600000).toISOString(),endTime:new Date(end).toISOString(),unit:2,unitNumber:1,limit:12,includePartialBar:true},'bars',signal,fetcher);
 let newest:{time:number;close:number;volume:number}|null=null;
 for(const r of rows){
  const at=typeof r.t==='string'?Date.parse(r.t):NaN;
  if(!finite(at)||at%60000||!finite(r.c)||r.c<=0||!finite(r.v)||r.v<0)throw invalid();
  if(r.v>0&&at>=end-660000&&at<=end+60000&&(!newest||at/1000>newest.time))newest={time:at/1000,close:r.c,volume:r.v};
 }
 return newest;
}
// Bounded exact metadata lookup; a rejected lookup is not proof that
// a delivery never existed. No login or broad search.
export async function readExactChartContract(token:string,contractId:string,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch):Promise<import('./ProjectXInitialHistory').ExactLookup>{
 if(!token||!text(contractId,128))throw invalid();
 const response=await fetcher('https://api.topstepx.com/api/Contract/searchById',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',accept:'text/plain'},body:JSON.stringify({contractId}),signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),redirect:'error'});
 if(response.status===401||response.status===403)throw new MirrorError(401,'Stored journal session rejected.',undefined,undefined,response.status);
 if(response.status===429)throw new MirrorError(429,'Provider rate limit reached.',undefined,providerRetryDelay(response.headers.get('Retry-After')));
 if(response.status===404)return {status:'not-found'};
 if(!response.ok)throw invalid();
 const data:unknown=await response.json();
 if(!object(data)||typeof data.success!=='boolean'||!Number.isSafeInteger(data.errorCode))throw invalid();
 if(data.success!==true||data.errorCode!==0)return {status:'provider-rejected'};
 if(data.contract==null)return {status:'empty'};
 const r=data.contract;
 if(!object(r)||r.id!==contractId||!text(r.name,80)||!finite(r.tickSize)||r.tickSize<=0||!finite(r.tickValue)||r.tickValue<=0||typeof r.activeContract!=='boolean')throw invalid();
 return {status:'available',contract:{id:contractId,name:r.name,description:text(r.description,300)?r.description:r.name,tickSize:r.tickSize,tickValue:r.tickValue,activeContract:r.activeContract,symbolId:text(r.symbolId,128)?r.symbolId:null}};
}
const HISTORY_INTERVALS:Record<string,number>={'1m':60,'2m':120,'3m':180,'5m':300,'10m':600,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400};
export type ChartHistoryPage={timeframe:string;before:number;dailyMode?:'initial'|'refresh'|'older'};
export function validChartHistoryPage(value:unknown,now=Date.now()):value is ChartHistoryPage{
 if(!object(value)||typeof value.timeframe!=='string'||!finite(value.before)||!Number.isSafeInteger(value.before)||value.before<=0||value.before>now)return false;
 if(value.timeframe==='1d')return ['initial','refresh','older'].includes(String(value.dailyMode))&&value.before%60000===0;
 if(value.dailyMode!==undefined||!Object.hasOwn(HISTORY_INTERVALS,value.timeframe))return false;
 const seconds=HISTORY_INTERVALS[value.timeframe];return value.before%(seconds*1000)===0;
}
async function readNativeIntraday(token:string,contractId:string,startAt:number,endAt:number,sourceSeconds:number,limit:number,signal:AbortSignal,fetcher:typeof fetch,onProviderTiming?:ProviderTiming,strict=false){
 const sourceStep=sourceSeconds*1000;
 const unit=sourceSeconds>=3600?3:2,unitNumber=sourceSeconds/(unit===3?3600:60);
 const rows=await read(token,'History/retrieveBars',{contractId,live:false,startTime:new Date(startAt).toISOString(),endTime:new Date(endAt).toISOString(),unit,unitNumber,limit,includePartialBar:false},'bars',signal,fetcher,onProviderTiming);
 if(rows.length>limit)throw invalid();
 const map=new Map<number,{time:number;open:number;high:number;low:number;close:number;volume:number}>();
 for(const r of rows){
  const t=typeof r.t==='string'?Date.parse(r.t):NaN;
  if(!finite(t)||t%sourceStep||t<Math.floor(startAt/sourceStep)*sourceStep||t>endAt||!finite(r.o)||!finite(r.h)||!finite(r.l)||!finite(r.c)||!finite(r.v)||r.v<0||r.h<Math.max(r.o,r.c,r.l)||r.l>Math.min(r.o,r.c,r.h))throw invalid();
  // Request through the boundary so the preceding candle is complete;
  // discard any inclusive-boundary candle without moving the page cursor.
  if(strict&&map.has(t))throw invalid();
  if(strict||t<endAt)map.set(t,{time:t/1000,open:r.o,high:r.h,low:r.l,close:r.c,volume:r.v});
 }
 const bars=[...map.values()].filter(b=>b.time*1000<endAt).sort((a,b)=>a.time-b.time);
 return {bars,sourceLimitReached:rows.length===limit};
}

// One finished candle for a close alert, built from native minute or hour
// bars exactly as the chart builds it. Null when TopstepX has no trades in it.
export async function readClosedCandle(token:string,contractId:string,start:number,end:number,signal:AbortSignal,fetcher:typeof fetch=backgroundProjectXFetch,now=Date.now):Promise<{open:number;close:number}|null>{
 const span=end-start,sourceSeconds=span>=3600000?3600:60,step=sourceSeconds*1000;
 if(!text(contractId,128)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start%step||span<step||span%step||span>86400000||end>now())throw invalid();
 const {bars}=await readNativeIntraday(token,contractId,start,end,sourceSeconds,span/step+2,signal,fetcher);
 const inside=bars.filter(b=>b.time*1000>=start);
 return inside.length?{open:inside[0].open,close:inside[inside.length-1].close}:null;
}

// The collector owns an aligned half-open window. Budget for the inclusive
// end candle and one spare slot so a full valid window never hits the limit.
export async function readArchiveIntradayBatch(token:string,contractId:string,timeframe:'1m'|'1h',start:number,end:number,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch,now=Date.now):Promise<NativeArchiveBatch>{
 const seconds=timeframe==='1h'?3600:60,step=seconds*1000;
 const slots=(end-start)/step;
 if(!text(contractId,128)||!Number.isSafeInteger(start)||start<0||start%step||!validChartHistoryPage({timeframe,before:end},now())||slots<1||slots>ARCHIVE_MAX_BATCH_BARS)throw invalid();
 const {bars,sourceLimitReached}=await readNativeIntraday(token,contractId,start,end,seconds,slots+2,signal,fetcher,undefined,true);
 return {contractId,timeframe,requestedFrom:start,requestedUntil:end,receivedAt:now(),sourceLimitReached,bars};
}

// An exclusive, aligned history cursor; provider requests use native minutes/hours.
// A wide calendar window tolerates weekends/holidays. No invented bars.
export async function readChartHistoryPage(token:string,contractId:string,page:ChartHistoryPage,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch,now=Date.now,onProviderTiming?:ProviderTiming,minimumStart?:number,captureNative?:NativeArchiveCapture,readArchive?:NativeArchiveRead){
 if(!text(contractId,128)||!validChartHistoryPage(page,now())||minimumStart!==undefined&&(!Number.isSafeInteger(minimumStart)||minimumStart<0||minimumStart>=page.before))throw invalid();
 if(page.timeframe==='1d'){
  const partial=page.dailyMode!=='older',day=86400000,limit=1000,startAt=Math.max(minimumStart??0,page.before-(page.dailyMode==='refresh'?7:400)*day);
  const rows=await read(token,'History/retrieveBars',{contractId,live:false,startTime:new Date(startAt).toISOString(),endTime:new Date(page.before).toISOString(),unit:4,unitNumber:1,limit,includePartialBar:partial},'bars',signal,fetcher,onProviderTiming);
  if(rows.length>limit)throw invalid();
  const map=new Map<number,{time:number;open:number;high:number;low:number;close:number;volume:number}>();
  // The session opens the evening before the date it is labelled with, so
  // until midnight UTC its candle carries a time ahead of the clock.
  const latest=partial?Math.ceil(page.before/day)*day:page.before;
  for(const r of rows){
   const t=typeof r.t==='string'?Date.parse(r.t):NaN;
   // Daily timestamps are provider-owned: do not force UTC midnight or
   // assume that the exchange trading session is a fixed 24-hour bucket.
   if(!finite(t)||t%60000||t<Math.max(0,startAt-day)||t>page.before&&t!==latest||!finite(r.o)||!finite(r.h)||!finite(r.l)||!finite(r.c)||!finite(r.v)||r.v<0||r.h<Math.max(r.o,r.c,r.l)||r.l>Math.min(r.o,r.c,r.h))throw invalid();
   if((minimumStart===undefined||t>=minimumStart)&&(partial||t<page.before))map.set(t,{time:t/1000,open:r.o,high:r.h,low:r.l,close:r.c,volume:r.v});
  }
  const bars=[...map.values()].sort((a,b)=>a.time-b.time),receivedAt=now();
  // Daily partial snapshots have provider-owned session labels; never archive them as completed.
  if(!partial)captureNative?.({contractId,timeframe:'1d',requestedFrom:startAt,requestedUntil:page.before,receivedAt,sourceLimitReached:rows.length===limit,bars});
  const merged=await mergeArchivedNativePage(bars,contractId,page.timeframe,page.before,startAt,minimumStart??0,rows.length===limit,partial?undefined:readArchive);
  return {contractId,timeframe:page.timeframe,before:page.before,searchedFrom:startAt,receivedAt,sourceLimitReached:rows.length===limit,...merged};
 }
 const seconds=HISTORY_INTERVALS[page.timeframe],step=seconds*1000,limit=1000,endAt=page.before;
 // Use the verified hourly source for multi-hour intervals. This avoids
 // assuming a provider-specific multi-hour anchor or supported multiplier.
 const sourceSeconds=Math.min(seconds,3600),sourceStep=sourceSeconds*1000;
 const startAt=Math.max(minimumStart??0,page.before-Math.max(10*86400000,sourceStep*limit*2));
 const {bars:source,sourceLimitReached}=await readNativeIntraday(token,contractId,startAt,endAt,sourceSeconds,limit,signal,fetcher,onProviderTiming);
 const receivedAt=now();
 captureNative?.({contractId,timeframe:sourceSeconds===3600?'1h':page.timeframe,requestedFrom:startAt,requestedUntil:endAt,receivedAt,sourceLimitReached,bars:source});
 const buckets=new Map<number,typeof source[number]>();
 // A limit-truncated oldest bucket cannot be certified complete. Leave it
 // for the next exclusive page rather than publish understated OHLCV.
 const oldest=source[0]?.time,skipOldest=sourceSeconds<seconds&&sourceLimitReached&&oldest!==undefined&&oldest%seconds!==0?Math.floor(oldest/seconds)*seconds:null;
 for(const b of source){
  const time=Math.floor(b.time/seconds)*seconds;if(time===skipOldest)continue;
  const prior=buckets.get(time);
  if(!prior)buckets.set(time,{...b,time});
  else{prior.high=Math.max(prior.high,b.high);prior.low=Math.min(prior.low,b.low);prior.close=b.close;prior.volume+=b.volume;}
 }
 const merged=await mergeArchivedNativePage([...buckets.values()],contractId,page.timeframe,page.before,startAt,minimumStart??0,sourceLimitReached,readArchive);
 return {contractId,timeframe:page.timeframe,before:page.before,searchedFrom:startAt,receivedAt,sourceLimitReached,...merged};
}
export async function readChartBars(token:string,contractId:string,initial:boolean,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch,now=Date.now,completedMinute?:number,onProviderTiming?:ProviderTiming,captureNative?:NativeArchiveCapture){
 if(!text(contractId,128)||typeof initial!=='boolean')throw invalid();
 const at=now();
 if(completedMinute!==undefined&&(!Number.isSafeInteger(completedMinute)||completedMinute%60000!==0||completedMinute<at-86400000||completedMinute+60000>at))throw invalid();
 const endAt=completedMinute===undefined?at:completedMinute+60000,startAt=completedMinute??(endAt-(initial?7*86400000:10*60000)),limit=completedMinute===undefined?(initial?5000:12):2;
 const rows=await read(token,'History/retrieveBars',{contractId,live:false,startTime:new Date(startAt).toISOString(),endTime:new Date(endAt).toISOString(),unit:2,unitNumber:1,limit,includePartialBar:completedMinute===undefined},'bars',signal,fetcher,onProviderTiming);
 if(rows.length>limit)throw invalid();
 const map=new Map<number,{time:number;open:number;high:number;low:number;close:number;volume:number}>();
 for(const r of rows){
  const t=typeof r.t==='string'?Date.parse(r.t):NaN;
  if(!finite(t)||t%60000!==0||t>endAt||t<Math.floor(startAt/60000)*60000||!finite(r.o)||!finite(r.h)||!finite(r.l)||!finite(r.c)||!finite(r.v)||r.v<0||r.h<Math.max(r.o,r.c,r.l)||r.l>Math.min(r.o,r.c,r.h))throw invalid();
  map.set(t,{time:t/1000,open:r.o,high:r.h,low:r.l,close:r.c,volume:r.v});
 }
 const bars=[...map.values()].filter(b=>completedMinute===undefined||b.time*1000===completedMinute).sort((a,b)=>a.time-b.time),receivedAt=now();
 captureNative?.({contractId,timeframe:'1m',requestedFrom:startAt,requestedUntil:endAt,receivedAt,sourceLimitReached:rows.length===limit,bars:bars.filter(b=>b.time*1000+60000<=endAt)});
 return {contractId,requestedEndAt:endAt,receivedAt,bars};
}
