// Merge only original native bars for the same exact delivery. Provider
// prices win on overlap. A successful empty response is not proof of a
// market closure or of complete archival coverage.
import type {ArchiveCandle} from '../db/projectx-candle-archive';
export type NativeArchiveRead=(contractId:string,timeframe:string,beforeSeconds:number,limit:number)=>Promise<ArchiveCandle[]>;
export type ArchiveReadStatus='used'|'no-additional-data'|'unavailable'|'not-attempted';
const step:Record<string,number>={'1m':60,'2m':120,'3m':180,'5m':300,'10m':600,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400,'1d':60};
export async function mergeArchivedNativePage(provider:ArchiveCandle[],contractId:string,timeframe:string,beforeMs:number,searchedFromMs:number,minimumStart:number,providerLimited:boolean,readArchive?:NativeArchiveRead):Promise<{bars:ArchiveCandle[];archiveReadStatus?:ArchiveReadStatus;archiveRows?:number}>{
 if(!readArchive)return {bars:provider};
 if(!Object.hasOwn(step,timeframe)||providerLimited||provider.length>=1000)return {bars:provider,archiveReadStatus:'not-attempted',archiveRows:0};
 try{
  const rows=await readArchive(contractId,timeframe,beforeMs/1000,1000);
  if(!Array.isArray(rows)||rows.length>1000||rows.some((b,i)=>!b||!Number.isSafeInteger(b.time)||b.time<0||b.time%step[timeframe]||b.time*1000>=beforeMs||i>0&&rows[i-1].time>=b.time||Object.hasOwn(b,'adjustmentTicks')||Object.hasOwn(b,'sourceContractId')||![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high)))throw Error('Invalid local archive rows.');
  // If the provider returned any rows, do not jump beyond the range
  // it searched. If it returned none, older locally observed bars can
  // still extend the chart; gaps remain gaps, not synthetic candles.
  const floor=Math.max(minimumStart,provider.length?searchedFromMs:0);
  const combined=new Map(rows.filter(b=>b.time*1000>=floor).map(b=>[b.time,b]));
  for(const b of provider)combined.set(b.time,b);
  const bars=[...combined.values()].sort((a,b)=>a.time-b.time).slice(-1000);
  const known=new Set(provider.map(b=>b.time)),archiveRows=bars.filter(b=>!known.has(b.time)).length;
  return {bars,archiveReadStatus:archiveRows?'used':'no-additional-data',archiveRows};
 }catch{return {bars:provider,archiveReadStatus:'unavailable',archiveRows:0};}
}

// Reconstruct only complete UTC-aligned intraday buckets from observed
// source bars. Do not infer a missing minute, even during a scheduled break.
// Daily sessions require an exchange calendar and are deliberately excluded.
const DERIVED_INTERVALS:Record<string,number>={'2m':120,'3m':180,'5m':300,'10m':600,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400};
const SOURCE_LIMIT=5000;
function validateRows(rows:ArchiveCandle[],seconds:number,before:number,limit:number){
 if(!Array.isArray(rows)||rows.length>limit||rows.some((b,i)=>!b||!Number.isSafeInteger(b.time)||b.time<0||b.time%seconds||b.time>=before||i>0&&rows[i-1].time>=b.time||Object.hasOwn(b,'adjustmentTicks')||Object.hasOwn(b,'sourceContractId')||![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high)))throw Error('Invalid local archive rows.');
}
export function aggregateCompleteArchiveBuckets(rows:ArchiveCandle[],sourceSeconds:number,targetSeconds:number,before:number):ArchiveCandle[]{
 if(!Number.isSafeInteger(sourceSeconds)||sourceSeconds<=0||!Number.isSafeInteger(targetSeconds)||targetSeconds<=sourceSeconds||targetSeconds%sourceSeconds||!Number.isSafeInteger(before)||before%targetSeconds)throw Error('Invalid archive aggregation interval.');
 validateRows(rows,sourceSeconds,before,SOURCE_LIMIT);
 const count=targetSeconds/sourceSeconds,buckets=new Map<number,ArchiveCandle[]>();
 for(const bar of rows){
  const start=Math.floor(bar.time/targetSeconds)*targetSeconds;
  if(start+targetSeconds>before)continue;
  const bucket=buckets.get(start)??[];bucket.push(bar);buckets.set(start,bucket);
 }
 const result:ArchiveCandle[]=[];
 for(const [time,bucket] of buckets){
  if(bucket.length!==count||bucket.some((b,i)=>b.time!==time+i*sourceSeconds))continue;
  const volume=bucket.reduce((sum,b)=>sum+b.volume,0);
  if(!Number.isFinite(volume))throw Error('Invalid archive aggregate volume.');
  result.push({time,open:bucket[0].open,high:Math.max(...bucket.map(b=>b.high)),low:Math.min(...bucket.map(b=>b.low)),close:bucket[bucket.length-1].close,volume});
 }
 return result;
}
// The exact delivery and exclusive cursor are unchanged for all reads.
// Native target bars outrank derived ones. Native hourly bars also outrank
// minutes when constructing complete multi-hour buckets.
export async function readArchiveWithAggregation(readNative:NativeArchiveRead,contractId:string,timeframe:string,before:number,limit:number):Promise<ArchiveCandle[]>{
 if(!Number.isSafeInteger(limit)||limit<1||limit>1000)throw Error('Invalid archive page limit.');
 const target=DERIVED_INTERVALS[timeframe];
 if(!target)return readNative(contractId,timeframe,before,limit);
 if(!Number.isSafeInteger(before)||before%target)throw Error('Invalid archive cursor.');
 const native=timeframe==='2h'||timeframe==='4h'?[]:await readNative(contractId,timeframe,before,limit);
 validateRows(native,target,before,limit);
 if(native.length===limit)return native;
 const combined=new Map<number,ArchiveCandle>();
 const sources=target>3600?[{tf:'1h',seconds:3600},{tf:'1m',seconds:60}]:[{tf:'1m',seconds:60}];
 let floor=0;
 for(const source of sources){
  const rows=await readNative(contractId,source.tf,before,SOURCE_LIMIT);
  const bars=aggregateCompleteArchiveBuckets(rows,source.seconds,target,before);
  // Never jump across a source page that may have more unexamined rows.
  // Restrict to the newest bounded source window when it produced data.
  if(rows.length===SOURCE_LIMIT&&bars.length)floor=Math.max(floor,Math.ceil(rows[0].time/target)*target);
  for(const bar of bars)if(!combined.has(bar.time))combined.set(bar.time,bar);
  if(combined.size>=limit)break;
 }
 for(const bar of native)combined.set(bar.time,bar);
 return [...combined.values()].filter(b=>b.time>=floor).sort((a,b)=>a.time-b.time).slice(-limit);
}
