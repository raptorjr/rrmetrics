import {createHash} from 'node:crypto';
import path from 'node:path';
import type {Db} from '../db/connection';
import {replayCoverage} from '../db/replay-practice';
import {coversRange} from '../../../shared/historicalCoverage';
import {MARKET_DATA_NORMALIZED_DIR} from '../config';
import {readOhlcvParquetTimestamps} from './market-data-query';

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
function normalizedPath(dir:string,key:string){
 if(!key.startsWith('normalized/'))throw Error('Invalid normalized historical path.');
 const name=key.slice('normalized/'.length);
 if(!name||path.basename(name)!==name||name.includes('..'))throw Error('Invalid normalized historical path.');
 return path.join(dir,name);
}
// Initial internal server integration: read only the timestamp column and
// prove the absolute cut from both neighboring bars. Do not retain OHLCV or
// read future prices. A bounded reusable index cache is required before
// exposing this on frequent workspace autosaves.
export async function verifyMarketSourceBoundaries(db:Db,owner:string,start:number,end:number,cursor:MarketCursor,dir=MARKET_DATA_NORMALIZED_DIR){
 const coverage=replayCoverage(db,owner);
 for(const source of cursor.sources){
  const datasets=sourceDatasets(db,owner,start,end,source,coverage);
  const timestamps=new Set<number>();
  for(const d of datasets){
   for(const time of await readOhlcvParquetTimestamps(normalizedPath(dir,d.normalized_storage_key),start,end))timestamps.add(time);
  }
  const times=[...timestamps].sort((a,b)=>a-b).map(t=>Math.floor(t/1000));
  if(times.length!==source.barCount||times[0]!==source.firstTime||times.at(-1)!==source.lastTime||
   times.some((t,i)=>i>0&&t<=times[i-1])||times[source.nextIndex-1]!==source.lastTimeRevealed||
   source.lastTimeRevealed+source.intervalSeconds>cursor.clock||
   (source.nextIndex<times.length&&times[source.nextIndex]+source.intervalSeconds<=cursor.clock))throw Error('Historical replay boundary does not match the saved cursor.');
 }
}
