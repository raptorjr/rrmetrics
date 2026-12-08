// Cold tier for the user-owned native archive. Compatible OHLCV columns
// plus observation time. No provider calls or continuous-price adjustments.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {asyncBufferFromFile,parquetMetadataAsync,parquetReadObjects} from 'hyparquet';
import {compressors} from 'hyparquet-compressors';
import {fileWriter,parquetWriteRows} from 'hyparquet-writer';
import type {Db} from '../db/connection';
import {getProjectXArchive,type ArchiveCandle} from '../db/projectx-candle-archive';
import {projectXMarketKey} from '../db/projectx-market-registry';
import {DATA_DIR} from '../config';
const DAY=86400000;
export const PROJECTX_PARQUET_DIR=path.join(DATA_DIR,'projectx-history');
const TF=new Set(['1m','2m','3m','5m','10m','15m','30m','1h','1d']);
type Scope={owner_id:string;connection_id:string;contract_id:string;timeframe:string};
type Row=ArchiveCandle&{observed_ms:number};
type Manifest=Scope&{month_start:number;month_end:number;filename:string;sha256:string;row_count:number};
const fields=['time','open','high','low','close','volume','observed_ms'] as const;
const columns='time,open,high,low,close,volume,observed_ms';
const scopeArgs=(s:Scope)=>[s.owner_id,s.connection_id,s.contract_id,s.timeframe] as const;
const where='owner_id=? AND connection_id=? AND contract_id=? AND timeframe=?';
const monthStart=(seconds:number)=>{const d=new Date(seconds*1000);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)/1000;};
const monthEnd=(seconds:number)=>{const d=new Date(seconds*1000);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)/1000;};
const same=(a:Row,b:Row)=>fields.every(k=>a[k]===b[k]);
const scopeValid=(s:Scope)=>!!s.owner_id&&s.owner_id.length<=128&&!!s.connection_id&&s.connection_id.length<=128&&!!projectXMarketKey(s.contract_id)&&TF.has(s.timeframe);
function validRow(row:Row,start:number,end:number){
 return Number.isSafeInteger(row.time)&&row.time>=start&&row.time<end&&row.time%60===0&&Number.isSafeInteger(row.observed_ms)&&row.observed_ms>=row.time*1000&&[row.open,row.high,row.low,row.close,row.volume].every(Number.isFinite)&&row.volume>=0&&row.high>=Math.max(row.open,row.close,row.low)&&row.low<=Math.min(row.open,row.close,row.high);
}
function filePath(root:string,name:string){
 if(!/^[a-f0-9-]{36}\.parquet$/.test(name))throw Error('Invalid archive partition filename.');
 return path.join(root,name);
}
async function checksum(file:string){return createHash('sha256').update(await fs.readFile(file)).digest('hex');}
async function durable(file:string){const fd=await fs.open(file,'r');try{await fd.sync();}finally{await fd.close();}}
async function readPartition(root:string,m:Manifest):Promise<Row[]>{
 if(!scopeValid(m)||!Number.isSafeInteger(m.row_count)||m.row_count<1||m.row_count>45000||m.month_start!==monthStart(m.month_start)||m.month_end!==monthEnd(m.month_start))throw Error('Invalid archive partition metadata.');
 const file=filePath(root,m.filename);
 if(await checksum(file)!==m.sha256)throw Error('Archive partition checksum mismatch.');
 const buffer=await asyncBufferFromFile(file),metadata=await parquetMetadataAsync(buffer);
 if(Number(metadata.num_rows)!==m.row_count)throw Error('Archive partition row count mismatch.');
 const raw=await parquetReadObjects({file:buffer,metadata,columns:['timestamp','open','high','low','close','volume','observed_ms'],compressors});
 const rows:Row[]=raw.map(r=>({time:r.timestamp instanceof Date?r.timestamp.getTime()/1000:NaN,open:Number(r.open),high:Number(r.high),low:Number(r.low),close:Number(r.close),volume:r.volume==null?NaN:Number(r.volume),observed_ms:r.observed_ms==null?NaN:Number(r.observed_ms)}));
 if(rows.length!==m.row_count||rows.some((r,i)=>!validRow(r,m.month_start,m.month_end)||i>0&&r.time<=rows[i-1].time))throw Error('Invalid archive partition data.');
 return rows;
}
async function writePartition(root:string,scope:Scope,start:number,end:number,rows:Row[]):Promise<Manifest>{
 if(!rows.length||rows.length>45000||rows.some((r,i)=>!validRow(r,start,end)||i>0&&r.time<=rows[i-1].time))throw Error('Invalid native partition rows.');
 await fs.mkdir(root,{recursive:true});
 const name=randomUUID()+'.parquet',file=filePath(root,name),temp=file+'.tmp';
 try{
  async function* encoded(){for(const r of rows)yield {timestamp:new Date(r.time*1000),open:r.open,high:r.high,low:r.low,close:r.close,volume:r.volume,observed_ms:r.observed_ms};}
  await parquetWriteRows({writer:fileWriter(temp),rows:encoded(),columns:[{name:'timestamp',type:'TIMESTAMP',columnIndex:true},{name:'open',type:'DOUBLE'},{name:'high',type:'DOUBLE'},{name:'low',type:'DOUBLE'},{name:'close',type:'DOUBLE'},{name:'volume',type:'DOUBLE'},{name:'observed_ms',type:'DOUBLE'}],rowGroupSize:50000,codec:'SNAPPY',createdBy:'RR Metrics native ProjectX archive'});
  await durable(temp);
  await fs.rename(temp,file);
  await durable(root);
  const manifest:Manifest={...scope,month_start:start,month_end:end,filename:name,sha256:await checksum(file),row_count:rows.length};
  const roundtrip=await readPartition(root,manifest);
  if(roundtrip.length!==rows.length||roundtrip.some((r,i)=>!same(r,rows[i])))throw Error('Archive partition verification failed.');
  return manifest;
 }catch(error){await fs.rm(temp,{force:true}).catch(()=>{});throw error;}
}
function mergeRows(cold:Row[],hot:Row[]){
 const map=new Map(cold.map(r=>[r.time,r]));
 for(const r of hot){const prior=map.get(r.time);if(!prior||r.observed_ms>=prior.observed_ms)map.set(r.time,r);}
 return [...map.values()].sort((a,b)=>a.time-b.time);
}
// Keep at least 30 days hot; only whole UTC months strictly older than
// that cutoff are eligible. Wait a day after observing rows before moving
// them, to avoid rewriting the same partition during initial backfill.
export async function compactNextProjectXPartition(db:Db,root:string,now=Date.now()){
 const cutoff=monthStart((now-30*DAY)/1000),observedBefore=now-DAY;
 const candidate=db.prepare('SELECT owner_id,connection_id,contract_id,timeframe,time FROM native_candles WHERE time<? AND observed_ms<=? ORDER BY time LIMIT 1').get(cutoff,observedBefore) as (Scope&{time:number})|undefined;
 if(!candidate)return null;
 const scope:Scope={owner_id:candidate.owner_id,connection_id:candidate.connection_id,contract_id:candidate.contract_id,timeframe:candidate.timeframe};
 if(!scopeValid(scope))throw Error('Invalid archive partition scope.');
 const start=monthStart(candidate.time),end=monthEnd(start),args=scopeArgs(scope);
 const snapshot=db.transaction(()=>{
  const old=db.prepare('SELECT * FROM parquet_partitions WHERE '+where+' AND month_start=?').get(...args,start) as Manifest|undefined;
  const hot=db.prepare('SELECT '+columns+' FROM native_candles WHERE '+where+' AND time>=? AND time<? AND observed_ms<=? ORDER BY time').all(...args,start,end,observedBefore) as Row[];
  return {old,hot};
 })();
 if(!snapshot.hot.length)return null;
 const prior=snapshot.old?await readPartition(root,snapshot.old):[];
 const merged=mergeRows(prior,snapshot.hot),next=await writePartition(root,scope,start,end,merged);
 // No awaits inside the transaction. The manifest and removal of only
 // verified, unchanged SQLite copies are atomic. A concurrent correction
 // stays in the hot overlay; old immutable files remain for recovery.
 const removed=db.transaction(()=>{
  const current=db.prepare('SELECT filename FROM parquet_partitions WHERE '+where+' AND month_start=?').get(...args,start) as {filename:string}|undefined;
  if(current?.filename!==snapshot.old?.filename)throw Error('Archive partition changed during compaction.');
  db.prepare(`INSERT INTO parquet_partitions(owner_id,connection_id,contract_id,timeframe,month_start,month_end,filename,sha256,row_count)
 VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,connection_id,contract_id,timeframe,month_start) DO UPDATE SET filename=excluded.filename,sha256=excluded.sha256,row_count=excluded.row_count,month_end=excluded.month_end`).run(...args,start,end,next.filename,next.sha256,next.row_count);
  const remove=db.prepare('DELETE FROM native_candles WHERE '+where+' AND time=? AND observed_ms=? AND open=? AND high=? AND low=? AND close=? AND volume=?');
  let count=0;
  for(const r of snapshot.hot)count+=remove.run(...args,r.time,r.observed_ms,r.open,r.high,r.low,r.close,r.volume).changes;
  return count;
 })();
 return {rows:next.row_count,removed,monthStart:start,timeframe:scope.timeframe,contractId:scope.contract_id};
}
// Capture the manifest and SQLite overlay in one synchronous snapshot.
// Older immutable files are retained, so concurrent compaction cannot
// invalidate this read. Missing/corrupt cold files fail explicitly.
export async function readHybridArchivedCandles(db:Db,root:string,owner:string,connection:string,id:string,timeframe:string,before:number,limit=1000):Promise<ArchiveCandle[]>{
 const scope={owner_id:owner,connection_id:connection,contract_id:id,timeframe};
 if(!scopeValid(scope)||!Number.isSafeInteger(before)||before<0||!Number.isSafeInteger(limit)||limit<1||limit>5000)throw Error('Invalid archive read.');
 const args=scopeArgs(scope);
 const snapshot=db.transaction(()=>({
  hot:db.prepare('SELECT '+columns+' FROM native_candles WHERE '+where+' AND time<? ORDER BY time DESC LIMIT ?').all(...args,before,limit) as Row[],
  cold:db.prepare('SELECT * FROM parquet_partitions WHERE '+where+' AND month_start<? ORDER BY month_start DESC').all(...args,before) as Manifest[],
 }))();
 let rows=snapshot.hot.sort((a,b)=>a.time-b.time);
 for(const p of snapshot.cold){
  if(rows.length>=limit&&rows[rows.length-limit].time>=p.month_end)break;
  rows=mergeRows(await readPartition(root,p),rows).filter(r=>r.time<before).slice(-limit);
 }
 return rows.slice(-limit).map(({observed_ms,...bar})=>bar);
}
// Forward native archive pages are independent of provider availability.
// Limit calendar span as well as rows; each request touches at most three
// monthly partitions. The cursor is exclusive of previously emitted rows.
export const ARCHIVE_RANGE_MAX_SECONDS=31*86400;
export const ARCHIVE_RANGE_MAX_ROWS=5000;
export function validArchiveRangeQuery(value:unknown):value is {connectionId:string;contractId:string;timeframe:string;start:number;end:number;after?:number;limit:number}{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const v=value as Record<string,unknown>;
 return typeof v.connectionId==='string'&&v.connectionId.length>0&&v.connectionId.length<=128&&!!projectXMarketKey(v.contractId)&&typeof v.timeframe==='string'&&TF.has(v.timeframe)
 &&typeof v.start==='number'&&Number.isSafeInteger(v.start)&&v.start>=0&&typeof v.end==='number'&&Number.isSafeInteger(v.end)&&v.end>v.start&&v.end-v.start<=ARCHIVE_RANGE_MAX_SECONDS&&v.end<=253402300799
 &&typeof v.limit==='number'&&Number.isSafeInteger(v.limit)&&v.limit>=1&&v.limit<=ARCHIVE_RANGE_MAX_ROWS
 &&(v.after===undefined||typeof v.after==='number'&&Number.isSafeInteger(v.after)&&v.after>=v.start&&v.after<v.end);
}
export async function readHybridArchiveRange(db:Db,root:string,owner:string,query:unknown){
 if(!validArchiveRangeQuery(query))throw Error('Invalid native archive range.');
 const {connectionId,contractId,timeframe,start,end,after,limit}=query;
 const scope={owner_id:owner,connection_id:connectionId,contract_id:contractId,timeframe};
 if(!scopeValid(scope))throw Error('Invalid archive scope.');
 const args=scopeArgs(scope),from=after===undefined?start:after+1;
 const snapshot=db.transaction(()=>({
  hot:db.prepare('SELECT '+columns+' FROM native_candles WHERE '+where+' AND time>=? AND time<? ORDER BY time LIMIT ?').all(...args,from,end,limit+1) as Row[],
  cold:db.prepare('SELECT * FROM parquet_partitions WHERE '+where+' AND month_start<? AND month_end>? ORDER BY month_start').all(...args,end,from) as Manifest[],
 }))();
 // A 31-day range can intersect three months in February. Never trust
 // an unbounded/corrupt manifest to expand the work.
 if(snapshot.cold.length>3)throw Error('Invalid archive partition range.');
 if(snapshot.hot.some(r=>!validRow(r,from,end)))throw Error('Invalid archive hot row.');
 let rows=snapshot.hot;
 for(const p of snapshot.cold){
  if(rows.length>limit&&rows[limit].time<p.month_start)break;
  const cold=(await readPartition(root,p)).filter(r=>r.time>=from&&r.time<end);
  rows=mergeRows(cold,rows).slice(0,limit+1);
 }
 const hasMore=rows.length>limit;
 const bars=rows.slice(0,limit).map(({observed_ms,...bar})=>bar);
 const fingerprint=createHash('sha256').update(JSON.stringify({connectionId,contractId,timeframe,start,end,after:after??null,bars})).digest('hex');
 return {contractId,timeframe,start,end,bars,nextAfter:hasMore?bars[bars.length-1].time:null,fingerprint,
  source:'local-native-archive' as const,completeCoverage:false};
}
let running=false;
export async function runProjectXArchiveCompaction(){
 if(running)return;
 running=true;
 try{
  // Do not create an archive until a market has been selected.
  try{await fs.access(path.join(DATA_DIR,'projectx-history.sqlite'));}catch{return;}
  await compactNextProjectXPartition(getProjectXArchive(),PROJECTX_PARQUET_DIR);
 }finally{running=false;}
}
