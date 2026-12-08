// Merge only original native bars for the same exact delivery. Provider
// prices win on overlap. A successful empty response is not proof of a
// market closure or of complete archival coverage.
import type {ArchiveCandle} from '../db/projectx-candle-archive';
export type NativeArchiveRead=(contractId:string,timeframe:string,beforeSeconds:number,limit:number)=>Promise<ArchiveCandle[]>;
export type ArchiveReadStatus='used'|'no-additional-data'|'unavailable'|'not-attempted';
const step:Record<string,number>={'1m':60,'2m':120,'3m':180,'5m':300,'10m':600,'15m':900,'30m':1800,'1h':3600,'1d':60};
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
