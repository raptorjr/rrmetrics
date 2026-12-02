import {createHash} from 'node:crypto';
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
export async function verifyMarketSourceBoundaries(db:Db,owner:string,start:number,end:number,cursor:MarketCursor,dir=MARKET_DATA_NORMALIZED_DIR){
 const coverage=replayCoverage(db,owner);
 for(const source of cursor.sources){
  const datasets=sourceDatasets(db,owner,start,end,source,coverage);
  const index=await replayTimestampCache.get(owner,source.fingerprint,start,end,datasets,dir);
  const seconds=(i:number)=>Math.floor((index.at(i)??NaN)/1000);
  if(index.length!==source.barCount||seconds(0)!==source.firstTime||seconds(index.length-1)!==source.lastTime||
   !index.uniqueSeconds||seconds(source.nextIndex-1)!==source.lastTimeRevealed||
   source.lastTimeRevealed+source.intervalSeconds>cursor.clock||
   (source.nextIndex<index.length&&seconds(source.nextIndex)+source.intervalSeconds<=cursor.clock))throw Error('Historical replay boundary does not match the saved cursor.');
 }
}
