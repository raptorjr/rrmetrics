import {createHash} from 'node:crypto';
import path from 'node:path';
import {readOhlcvParquetRange} from './market-data-query';
import type {Db} from '../db/connection';
import {replayCoverage} from '../db/replay-practice';
import {coversRange} from '../../../shared/historicalCoverage';
import {MARKET_DATA_NORMALIZED_DIR} from '../config';
import {replayTimestampCache} from './replay-timestamp-cache';

type Dataset={id:string;file_id:string;instrument:string;source_symbol:string|null;timeframe:string;row_count:number;start_time:string;end_time:string;normalized_storage_key:string;original_filename:string;provider_id:string;imported_at:string|null;content_sha256:string};
type Source={key:string;instrument:string;intervalSeconds:number;fingerprint:string;barCount:number;firstTime:number;lastTime:number;nextIndex:number;lastTimeRevealed:number};
export type MarketCursor={clock:number;sources:Source[]};

// The index route and the save validator must use exactly the same ordered
// source identities. A source change invalidates every page and checkpoint.
export function selectPagedReplayDatasets(db:Db,owner:string,instrument:string,timeframe:string,sourceSymbol:string|null,start:number,end:number):Dataset[]{
 return db.prepare(`SELECT d.id,d.file_id,d.instrument,d.source_symbol,d.timeframe,d.row_count,d.start_time,d.end_time,d.normalized_storage_key,
 f.original_filename,f.provider_id,f.imported_at,f.content_sha256
 FROM market_data_file_datasets d JOIN market_data_files f ON f.id=d.file_id AND f.user_id=d.user_id
 WHERE d.user_id=? AND f.import_status='ready' AND d.instrument=? AND d.timeframe=?
 AND d.start_time<=? AND d.end_time>=? AND d.source_symbol IS ?`).all(owner,instrument,timeframe,new Date(end).toISOString(),new Date(start).toISOString(),sourceSymbol) as Dataset[];
}
export function orderedPagedDatasets<T extends {id:string;imported_at:string|null}>(datasets:T[]):T[]{
 return [...datasets].sort((a,b)=>new Date(b.imported_at||0).getTime()-new Date(a.imported_at||0).getTime()||String(a.id).localeCompare(String(b.id)));
}
export function pagedReplayFingerprint(start:number,end:number,datasets:Dataset[]){
 return createHash('sha256').update(JSON.stringify({version:1,scopeStart:start,scopeEnd:end,datasets:orderedPagedDatasets(datasets).map(d=>[d.id,d.file_id,d.content_sha256,d.normalized_storage_key,d.row_count,d.start_time,d.end_time,d.imported_at])})).digest('hex');
}
function sourceDatasets(db:Db,owner:string,start:number,end:number,s:Source,coverage:ReturnType<typeof replayCoverage>){
 const market=coverage.find(m=>m.instrument===s.instrument&&m.instrument+'::'+m.sourceSymbol===s.key&&m.seconds===s.intervalSeconds&&m.ranges.some(r=>coversRange(r,start,end)));
 if(!market)throw Error('Historical source unavailable for the saved period.');
 const datasets=selectPagedReplayDatasets(db,owner,market.instrument,market.timeframe,market.sourceSymbol||null,start,end);
 if(!datasets.length||pagedReplayFingerprint(start,end,datasets)!==s.fingerprint)throw Error('Historical source identity or fingerprint changed.');
 return datasets;
}
export function assertMarketSourceIdentities(db:Db,owner:string,start:number,end:number,cursor:MarketCursor){
 const coverage=replayCoverage(db,owner);
 for(const source of cursor.sources)sourceDatasets(db,owner,start,end,source,coverage);
}
// Verify the exact absolute cut using a shared timestamp-only index.
export async function verifyMarketSourceBoundaries(db:Db,owner:string,start:number,end:number,cursor:MarketCursor,dir=MARKET_DATA_NORMALIZED_DIR,settlements:{marketKey:string;time:number;price:number;failureClock?:number}[]=[],offset:(instrument:string)=>number=()=>0){
 const coverage=replayCoverage(db,owner),ended=new Set<string>();
 const finalClock=Math.min(...cursor.sources.map(s=>s.lastTime+s.intervalSeconds));
 for(const item of settlements)if(!cursor.sources.some(s=>s.key===item.marketKey))throw Error('Settlement market unavailable.');
 for(const source of cursor.sources){
  const datasets=sourceDatasets(db,owner,start,end,source,coverage);
  const index=await replayTimestampCache.get(owner,source.fingerprint,start,end,datasets,dir);
  const seconds=(i:number)=>Math.floor((index.at(i)??NaN)/1000);
  if(index.length!==source.barCount||seconds(0)!==source.firstTime||seconds(index.length-1)!==source.lastTime||
   !index.uniqueSeconds||seconds(source.nextIndex-1)!==source.lastTimeRevealed||
   source.lastTimeRevealed+source.intervalSeconds>cursor.clock||
   (source.nextIndex<index.length&&seconds(source.nextIndex)+source.intervalSeconds<=cursor.clock))throw Error('Historical replay boundary does not match the saved cursor.');
  if(source.nextIndex===index.length||seconds(source.nextIndex)+source.intervalSeconds>finalClock)ended.add(source.key);
  for(const item of settlements.filter(s=>s.marketKey===source.key)){
   let at=source.nextIndex-1;
   if(item.failureClock!==undefined){
    // Find the first completed source bar at or after the failure cut,
    // including the current mark of any market present at that cut.
    let lo=0,hi=source.nextIndex;
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(seconds(mid)+source.intervalSeconds<item.failureClock)lo=mid+1;else hi=mid;}
    at=lo;
    if(at>=source.nextIndex||seconds(at)!==item.time)throw Error('Liquidation must use the first eligible source candle.');
   }else if(!ended.has(source.key)||item.time!==source.lastTimeRevealed)throw Error('Settlement is not at the last eligible source candle.');
   // Use the identical source precedence as the paged OHLCV query.
   const stamp=index.at(at)!;
   let close:number|undefined;
   for(const d of orderedPagedDatasets(datasets)){
    if(Date.parse(d.start_time)>stamp||Date.parse(d.end_time)<stamp)continue;
    const key=d.normalized_storage_key;
    const name=key.slice('normalized/'.length);
    if(!key.startsWith('normalized/')||!name||path.basename(name)!==name||name.includes('..'))throw Error('Invalid normalized historical path.');
    const bar=(await readOhlcvParquetRange(path.join(dir,name),stamp,stamp))[0];
    if(bar){close=bar.close;break;}
   }
   if(close===undefined||Math.abs(Number((close+offset(source.instrument)).toPrecision(15))-item.price)>1e-6)throw Error('Settlement price differs from the original historical close.');
  }
 }
 return ended;
}


// V1 paged replay stores an absolute candle index and its START time.
// Derive the new completed-bar cut from the server's original timestamp
// index; never accept a replacement source or converted cursor from a client.
export async function verifiedLegacyPagedCursor(db:Db,owner:string,start:number,end:number,legacy:{marketKey:string;timeframe:string;fingerprint:string;barCount:number;index:number;time:number},fillTimes:number[],dir=MARKET_DATA_NORMALIZED_DIR){
 const coverage=replayCoverage(db,owner);
 const market=coverage.find(m=>m.instrument+'::'+m.sourceSymbol===legacy.marketKey&&m.timeframe===legacy.timeframe&&m.ranges.some(r=>coversRange(r,start,end)));
 if(!market||!Number.isSafeInteger(legacy.index)||legacy.index<0||legacy.index>=legacy.barCount)throw Error('Legacy historical source is unavailable.');
 const source:Source={key:legacy.marketKey,instrument:market.instrument,intervalSeconds:market.seconds,fingerprint:legacy.fingerprint,barCount:legacy.barCount,firstTime:0,lastTime:0,nextIndex:legacy.index+1,lastTimeRevealed:legacy.time};
 const datasets=sourceDatasets(db,owner,start,end,source,coverage);
 const index=await replayTimestampCache.get(owner,source.fingerprint,start,end,datasets,dir);
 const seconds=(i:number)=>Math.floor((index.at(i)??NaN)/1000);
 if(!index.uniqueSeconds||index.length!==legacy.barCount||index.length<2||seconds(legacy.index)!==legacy.time)throw Error('Legacy replay cursor no longer matches the original index.');
 source.firstTime=seconds(0);source.lastTime=seconds(index.length-1);
 // Every original execution fill must refer to an actually revealed source
 // candle. Binary search the bounded timestamp index, not a second OHLCV copy.
 for(const time of new Set(fillTimes)){
  let lo=0,hi=source.nextIndex;
  while(lo<hi){const mid=(lo+hi)>>1;if(seconds(mid)<time)lo=mid+1;else hi=mid;}
  if(lo>=source.nextIndex||seconds(lo)!==time)throw Error('Legacy fill does not belong to a revealed source candle.');
 }
 return {version:1,clock:legacy.time+source.intervalSeconds,sources:[source]};
}
