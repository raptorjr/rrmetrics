// User-owned local market history. No credentials, account data or adjusted
// candles; intentionally independent of broker connection deletion.
import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import {DATA_DIR,ensureDataDirs} from '../config';
import type {Db} from './connection';
import {projectXMarketKey,compareDailyCandidateToReference} from './projectx-market-registry';
export type ArchiveCandle={time:number;open:number;high:number;low:number;close:number;volume:number};
export type NativeArchiveBatch={contractId:string;timeframe:string;requestedFrom:number;requestedUntil:number;receivedAt:number;sourceLimitReached:boolean;bars:readonly ArchiveCandle[]};
import {ARCHIVE_MAX_BATCH_BARS,ARCHIVE_MINUTE_WINDOW_MS as WINDOW} from '../services/ProjectXArchivePolicy';
const MINUTE=60000,DAY=86400000,MAX_LOOKBACK=90*DAY,EMPTY_STOP=7*DAY;
const STEPS:Record<string,number>={'1m':60,'2m':120,'3m':180,'5m':300,'10m':600,'15m':900,'30m':1800,'1h':3600,'1d':0};
const safeTime=(t:number)=>Number.isSafeInteger(t)&&t>=0;
const aligned=(t:number)=>safeTime(t)&&t%MINUTE===0;
const floorMinute=(t:number)=>Math.floor(t/MINUTE)*MINUTE;
const finite=(v:number)=>typeof v==='number'&&Number.isFinite(v);
const scopeValid=(owner:string,connection:string)=>typeof owner==='string'&&owner.length>0&&owner.length<=128&&typeof connection==='string'&&connection.length>0&&connection.length<=128;
export function initializeProjectXArchive(db:Db){
 db.exec(`
 CREATE TABLE IF NOT EXISTS selected_deliveries (
   owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, contract_id TEXT NOT NULL, market_key TEXT NOT NULL,
   name TEXT NOT NULL, tick_size REAL NOT NULL CHECK(tick_size>0), first_selected_ms INTEGER NOT NULL,
   last_selected_ms INTEGER NOT NULL, backfill_before_ms INTEGER NOT NULL, backfill_floor_ms INTEGER NOT NULL,
   backfill_empty_ms INTEGER NOT NULL DEFAULT 0, backfill_done INTEGER NOT NULL DEFAULT 0 CHECK(backfill_done IN (0,1)),
   forward_until_ms INTEGER NOT NULL, PRIMARY KEY(owner_id,connection_id,contract_id)
 );
 CREATE TABLE IF NOT EXISTS archive_root_follow (
   owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, market_key TEXT NOT NULL, contract_id TEXT NOT NULL,
   observed_ms INTEGER NOT NULL, PRIMARY KEY(owner_id,connection_id,market_key)
 );
 CREATE TABLE IF NOT EXISTS archive_root_observations (
   owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, market_key TEXT NOT NULL, observed_ms INTEGER NOT NULL,
   contract_id TEXT NOT NULL, previous_contract_id TEXT, PRIMARY KEY(owner_id,connection_id,market_key,observed_ms)
 );
 CREATE TABLE IF NOT EXISTS archive_initial_history (
 owner_id TEXT NOT NULL,connection_id TEXT NOT NULL,market_key TEXT NOT NULL,contract_id TEXT NOT NULL,tick_size REAL NOT NULL,
 observed_at INTEGER NOT NULL,start_ms INTEGER NOT NULL,end_ms INTEGER NOT NULL,ordinal INTEGER NOT NULL,
 stage TEXT NOT NULL CHECK(stage IN ('metadata','daily','complete')),next_ms INTEGER NOT NULL,
 anchor_meta TEXT,candidate_meta TEXT,results TEXT NOT NULL,report TEXT,
 PRIMARY KEY(owner_id,connection_id,market_key,contract_id)
 );
 CREATE TABLE IF NOT EXISTS archive_hourly_prepared (
 owner_id TEXT NOT NULL,connection_id TEXT NOT NULL,anchor_id TEXT NOT NULL,
 PRIMARY KEY(owner_id,connection_id,anchor_id)
 );
 CREATE TABLE IF NOT EXISTS archive_hourly_overlap_prepared (
 owner_id TEXT NOT NULL,connection_id TEXT NOT NULL,anchor_id TEXT NOT NULL,
 PRIMARY KEY(owner_id,connection_id,anchor_id)
 );
 CREATE TABLE IF NOT EXISTS archive_hourly_jobs (
 owner_id TEXT NOT NULL,connection_id TEXT NOT NULL,anchor_id TEXT NOT NULL,contract_id TEXT NOT NULL,
 start_ms INTEGER NOT NULL,end_ms INTEGER NOT NULL,cursor_ms INTEGER NOT NULL,next_ms INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,empty_attempts INTEGER NOT NULL DEFAULT 0,observed_rows INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(owner_id,connection_id,anchor_id,contract_id,start_ms,end_ms)
 );
 CREATE TABLE IF NOT EXISTS archive_candidate_minute_prepared (
 owner_id TEXT NOT NULL,connection_id TEXT NOT NULL,anchor_id TEXT NOT NULL,
 PRIMARY KEY(owner_id,connection_id,anchor_id)
 );
 CREATE TABLE IF NOT EXISTS archive_candidate_minute_jobs (
 owner_id TEXT NOT NULL,connection_id TEXT NOT NULL,anchor_id TEXT NOT NULL,contract_id TEXT NOT NULL,
 start_ms INTEGER NOT NULL,end_ms INTEGER NOT NULL,cursor_ms INTEGER NOT NULL,next_ms INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,empty_attempts INTEGER NOT NULL DEFAULT 0,observed_rows INTEGER NOT NULL DEFAULT 0,
 empty_ms INTEGER NOT NULL DEFAULT 0,done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0,1)),
 PRIMARY KEY(owner_id,connection_id,anchor_id,contract_id,start_ms,end_ms)
 );
 CREATE TABLE IF NOT EXISTS archive_roll_evidence (
  owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, market_key TEXT NOT NULL, observed_ms INTEGER NOT NULL,
  stage TEXT NOT NULL CHECK(stage IN ('old','new','complete')), next_ms INTEGER NOT NULL, old_sample TEXT, report TEXT,
  PRIMARY KEY(owner_id,connection_id,market_key,observed_ms)
 );
 CREATE TABLE IF NOT EXISTS archive_delivery_ceiling (
   owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, contract_id TEXT NOT NULL,
   forward_ceiling_ms INTEGER NOT NULL, PRIMARY KEY(owner_id,connection_id,contract_id)
 );
 CREATE TABLE IF NOT EXISTS archive_discovery_schedule (
   owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, next_ms INTEGER NOT NULL,
   PRIMARY KEY(owner_id,connection_id)
 );
 CREATE TABLE IF NOT EXISTS archive_collection_settings (
   owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
   PRIMARY KEY(owner_id,connection_id)
 );
 CREATE TABLE IF NOT EXISTS archive_collection_attempts (
   owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, contract_id TEXT NOT NULL,
   status TEXT NOT NULL, next_ms INTEGER NOT NULL, PRIMARY KEY(owner_id,connection_id,contract_id)
 );
 CREATE TABLE IF NOT EXISTS native_candles (
   owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, contract_id TEXT NOT NULL, timeframe TEXT NOT NULL,
   time INTEGER NOT NULL, open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL,
   volume REAL NOT NULL CHECK(volume>=0), observed_ms INTEGER NOT NULL,
   PRIMARY KEY(owner_id,connection_id,contract_id,timeframe,time)
 ) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS native_candles_time ON native_candles(time,observed_ms);
 CREATE TABLE IF NOT EXISTS parquet_partitions (
  owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, contract_id TEXT NOT NULL, timeframe TEXT NOT NULL,
  month_start INTEGER NOT NULL, month_end INTEGER NOT NULL, filename TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL,
  row_count INTEGER NOT NULL CHECK(row_count>0), PRIMARY KEY(owner_id,connection_id,contract_id,timeframe,month_start)
 ) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS collection_windows (
   owner_id TEXT NOT NULL, connection_id TEXT NOT NULL, contract_id TEXT NOT NULL,
   start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, observed_ms INTEGER NOT NULL,
   row_count INTEGER NOT NULL CHECK(row_count>=0),
   PRIMARY KEY(owner_id,connection_id,contract_id,start_ms,end_ms)
 ) WITHOUT ROWID;
 `);
}
let instance:Db|null=null;
export function getProjectXArchive(){
 if(instance)return instance;
 ensureDataDirs();
 const db=new Database(path.join(DATA_DIR,'projectx-history.sqlite'));
 try{db.pragma('journal_mode = WAL');db.pragma('synchronous = FULL');db.pragma('busy_timeout = 1000');initializeProjectXArchive(db);instance=db;return db;}
 catch(error){db.close();throw error;}
}
export function existingProjectXArchive(){return instance??(fs.existsSync(path.join(DATA_DIR,'projectx-history.sqlite'))?getProjectXArchive():null);}
export type ArchiveTarget={ownerId:string;connectionId:string;contractId:string};
export function archiveCollectionEnabled(db:Db,owner:string,connection:string){
 if(!scopeValid(owner,connection))return false;
 const r=db.prepare('SELECT enabled FROM archive_collection_settings WHERE owner_id=? AND connection_id=?').get(owner,connection) as {enabled:number}|undefined;
 return r?.enabled!==0;
}
export function setArchiveCollectionEnabled(db:Db,owner:string,connection:string,enabled:boolean){
 if(!scopeValid(owner,connection)||typeof enabled!=='boolean')throw Error('Invalid archive setting.');
 db.transaction(()=>{
  db.prepare('INSERT INTO archive_collection_settings VALUES(?,?,?) ON CONFLICT(owner_id,connection_id) DO UPDATE SET enabled=excluded.enabled').run(owner,connection,enabled?1:0);
  if(enabled){db.prepare('DELETE FROM archive_collection_attempts WHERE owner_id=? AND connection_id=?').run(owner,connection);db.prepare('DELETE FROM archive_discovery_schedule WHERE owner_id=? AND connection_id=?').run(owner,connection);}
 })();
}
export function listDueArchiveDeliveries(db:Db,now:number,limit=100){
 if(!safeTime(now)||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid archive schedule.');
 return db.prepare(`SELECT s.owner_id AS ownerId,s.connection_id AS connectionId,s.contract_id AS contractId
 FROM selected_deliveries s LEFT JOIN archive_collection_attempts a USING(owner_id,connection_id,contract_id)
 LEFT JOIN archive_collection_settings p USING(owner_id,connection_id)
 LEFT JOIN archive_delivery_ceiling r USING(owner_id,connection_id,contract_id)
 WHERE coalesce(p.enabled,1)=1 AND coalesce(a.next_ms,0)<=? AND (r.forward_ceiling_ms IS NULL OR s.backfill_done=0 OR s.forward_until_ms<r.forward_ceiling_ms)
 ORDER BY coalesce(a.next_ms,0),s.first_selected_ms,s.owner_id,s.connection_id,s.contract_id LIMIT ?`).all(now,limit) as ArchiveTarget[];
}
export function markArchiveAttempt(db:Db,target:ArchiveTarget,status:string,next:number){
 if(!scopeValid(target.ownerId,target.connectionId)||!projectXMarketKey(target.contractId)||!safeTime(next)||!['waiting','idle','backfill','forward','rate-limited','session-unavailable','unavailable'].includes(status)||!selected(db,target.ownerId,target.connectionId,target.contractId))throw Error('Invalid archive attempt.');
 db.prepare('INSERT INTO archive_collection_attempts VALUES(?,?,?,?,?) ON CONFLICT(owner_id,connection_id,contract_id) DO UPDATE SET status=excluded.status,next_ms=excluded.next_ms').run(target.ownerId,target.connectionId,target.contractId,status,next);
}
// Explicit diagnostics only; avoid scanning candle rows during normal
// per-contract status polling. Hot overlays can duplicate cold timestamps,
// so report physical counts separately, never a misleading unique total.
export function readArchiveCoverage(db:Db,owner:string,connection:string){
 if(!scopeValid(owner,connection))throw Error('Invalid archive scope.');
 return db.transaction(()=>{
  const series=db.prepare(`WITH hot AS (
   SELECT contract_id,timeframe,count(*) AS hotRows,min(time) AS firstHotSecond,max(time) AS lastHotSecond,max(observed_ms) AS lastHotObservationMs
   FROM native_candles WHERE owner_id=? AND connection_id=? GROUP BY contract_id,timeframe
  ), cold AS (
   SELECT contract_id,timeframe,sum(row_count) AS coldRows,count(*) AS partitions,min(month_start) AS firstColdMonthSecond,max(month_end) AS lastColdMonthEndSecond
   FROM parquet_partitions WHERE owner_id=? AND connection_id=? GROUP BY contract_id,timeframe
  ), keys AS (
   SELECT contract_id,timeframe FROM hot UNION SELECT contract_id,timeframe FROM cold
  )
  SELECT keys.contract_id AS contractId,keys.timeframe,coalesce(hotRows,0) AS hotRows,firstHotSecond,lastHotSecond,lastHotObservationMs,
   coalesce(coldRows,0) AS coldRows,coalesce(partitions,0) AS partitions,firstColdMonthSecond,lastColdMonthEndSecond
  FROM keys LEFT JOIN hot USING(contract_id,timeframe) LEFT JOIN cold USING(contract_id,timeframe)
  ORDER BY keys.contract_id,keys.timeframe LIMIT 201`).all(owner,connection,owner,connection);
  const windows=db.prepare(`SELECT contract_id AS contractId,count(*) AS attempts,
   sum(CASE WHEN row_count=0 THEN 1 ELSE 0 END) AS emptyAttempts,
   min(start_ms) AS firstAttemptStartMs,max(end_ms) AS lastAttemptEndMs,max(observed_ms) AS lastAttemptObservationMs
   FROM collection_windows WHERE owner_id=? AND connection_id=? GROUP BY contract_id ORDER BY contract_id LIMIT 101`).all(owner,connection);
  const rollEvidence=(db.prepare(`SELECT market_key,observed_ms,report FROM archive_roll_evidence
   WHERE owner_id=? AND connection_id=? AND stage='complete' ORDER BY observed_ms DESC LIMIT 51`).all(owner,connection) as {market_key:string;observed_ms:number;report:string|null}[])
   .map(r=>({marketKey:r.market_key,observedAt:r.observed_ms,report:r.report?JSON.parse(r.report):null}));
  const hourlyHistory=db.prepare(`SELECT anchor_id AS anchorId,contract_id AS contractId,start_ms AS start,end_ms AS end,cursor_ms AS cursor,next_ms AS nextAttempt,attempts,empty_attempts AS emptyAttempts,observed_rows AS observedRows FROM archive_hourly_jobs WHERE owner_id=? AND connection_id=? ORDER BY anchor_id,contract_id,start_ms LIMIT 101`).all(owner,connection);
  const previousMinuteHistory=db.prepare(`SELECT anchor_id AS anchorId,contract_id AS contractId,start_ms AS start,end_ms AS end,cursor_ms AS cursor,next_ms AS nextAttempt,attempts,empty_attempts AS emptyAttempts,observed_rows AS observedRows,done FROM archive_candidate_minute_jobs WHERE owner_id=? AND connection_id=? ORDER BY anchor_id,contract_id,start_ms LIMIT 101`).all(owner,connection);
  return {series:series.slice(0,200),windows:windows.slice(0,100),rollEvidence:rollEvidence.slice(0,50),hourlyHistory:hourlyHistory.slice(0,100),previousMinuteHistory:previousMinuteHistory.slice(0,100),
   truncated:series.length>200||windows.length>100||rollEvidence.length>50||hourlyHistory.length>100||previousMinuteHistory.length>100,
   interpretation:'Physical SQLite and manifest row counts may overlap. Cold ranges are calendar partition bounds, not actual candle bounds. Collection windows are attempts, not proof of complete coverage. Cold files are not reverified by this report.'};
 })();
}
// Lightweight progress only: read durable scheduler metadata, not candle
// rows, raw research samples, Parquet files or provider APIs.
export function readArchiveProgressSummary(db:Db,owner:string,connection:string,now=Date.now()){
 if(!scopeValid(owner,connection)||!safeTime(now))throw Error('Invalid archive progress scope.');
 const enabled=archiveCollectionEnabled(db,owner,connection);
 type Row={marketKey:string;contractId:string;name:string;firstSelected:number;before:number;floor:number;done:number;forward:number;collector:string|null;nextCollection:number|null;ceiling:number|null;stage:string|null;checked:number|null;nextDiscovery:number|null;report:string|null;hourlyPrepared:number;hourlyJobs:number;hourlyDone:number;hourlyTotal:number;hourlySearched:number};
 const rows=db.prepare(`WITH ranked AS (
 SELECT s.*,row_number() OVER(PARTITION BY s.market_key ORDER BY CASE WHEN f.contract_id=s.contract_id THEN 0 ELSE 1 END,s.last_selected_ms DESC,s.contract_id) AS rn
 FROM selected_deliveries s LEFT JOIN archive_root_follow f USING(owner_id,connection_id,market_key)
 WHERE s.owner_id=? AND s.connection_id=?
 ), hourly AS (
 SELECT anchor_id,count(*) AS jobs,sum(CASE WHEN cursor_ms>=end_ms THEN 1 ELSE 0 END) AS done,
 sum(end_ms-start_ms) AS total,sum(max(0,min(cursor_ms,end_ms)-start_ms)) AS searched
 FROM archive_hourly_jobs WHERE owner_id=? AND connection_id=? GROUP BY anchor_id
 )
 SELECT s.market_key AS marketKey,s.contract_id AS contractId,s.name,s.first_selected_ms AS firstSelected,
 s.backfill_before_ms AS before,s.backfill_floor_ms AS floor,s.backfill_done AS done,s.forward_until_ms AS forward,
 a.status AS collector,a.next_ms AS nextCollection,r.forward_ceiling_ms AS ceiling,
 j.stage,j.ordinal AS checked,j.next_ms AS nextDiscovery,j.report,
 CASE WHEN p.anchor_id IS NULL THEN 0 ELSE 1 END AS hourlyPrepared,
 coalesce(h.jobs,0) AS hourlyJobs,coalesce(h.done,0) AS hourlyDone,coalesce(h.total,0) AS hourlyTotal,coalesce(h.searched,0) AS hourlySearched
 FROM ranked s
 LEFT JOIN archive_collection_attempts a USING(owner_id,connection_id,contract_id)
 LEFT JOIN archive_delivery_ceiling r USING(owner_id,connection_id,contract_id)
 LEFT JOIN archive_initial_history j USING(owner_id,connection_id,market_key,contract_id)
 LEFT JOIN archive_hourly_prepared p ON p.owner_id=s.owner_id AND p.connection_id=s.connection_id AND p.anchor_id=s.contract_id
 LEFT JOIN hourly h ON h.anchor_id=s.contract_id
 WHERE s.rn=1 ORDER BY s.market_key LIMIT 101`).all(owner,connection,owner,connection) as Row[];
 const count=(db.prepare('SELECT count(DISTINCT market_key) AS n FROM selected_deliveries WHERE owner_id=? AND connection_id=?').get(owner,connection) as {n:number}).n;
 const markets=rows.slice(0,100).map(r=>{
  let candidateSegments=0;
  if(r.stage==='complete'&&r.report){try{const report=JSON.parse(r.report);candidateSegments=Array.isArray(report?.segments)?report.segments.length:0;}catch{}}
  // The initial search checks the anchor plus 12 prior delivery-month
  // hypotheses. Its completion is not validation of a continuous map.
  const total=13,checked=Math.max(0,Math.min(total,r.checked??0));
  const previous=db.prepare(`SELECT count(*) AS jobs,coalesce(sum(done),0) AS finished,coalesce(sum(end_ms-start_ms),0) AS budget,coalesce(sum(end_ms-cursor_ms),0) AS searched
    FROM archive_candidate_minute_jobs WHERE owner_id=? AND connection_id=? AND anchor_id=?`).get(owner,connection,r.contractId) as {jobs:number;finished:number;budget:number;searched:number};
  const prepared=!!db.prepare('SELECT 1 FROM archive_candidate_minute_prepared WHERE owner_id=? AND connection_id=? AND anchor_id=?').get(owner,connection,r.contractId);
  return {marketKey:r.marketKey,contractId:r.contractId,name:r.name,
   previousMinutes:{stage:previous.jobs?previous.jobs===previous.finished?'complete':'searching':prepared?'not-available':'queued',jobs:previous.jobs,finished:previous.finished,searchedMs:previous.searched,searchBudgetMs:previous.budget},
   discovery:{stage:r.stage??'queued',checked,total,nextAttempt:r.nextDiscovery,candidateSegments},
   minute:{done:!!r.done,searchedMs:Math.max(0,floorMinute(r.firstSelected)-r.before),searchBudgetMs:Math.max(0,floorMinute(r.firstSelected)-r.floor),before:r.before},
   hourly:{stage:r.hourlyJobs?r.hourlyJobs===r.hourlyDone?'complete':'searching':r.hourlyPrepared?'not-available':'queued',jobs:r.hourlyJobs,finished:r.hourlyDone,searchedMs:r.hourlySearched,searchBudgetMs:r.hourlyTotal},
   collection:{status:enabled?(r.collector??'waiting'):'paused',forwardUntil:r.forward,nextAttempt:r.nextCollection,retired:r.ceiling!==null&&r.forward>=r.ceiling&&!!r.done}};
 });
 return {asOf:now,collectionEnabled:enabled,marketCount:count,markets,truncated:count>markets.length};
}
export function archiveCollectionStatus(db:Db,owner:string,connection:string,id?:string,includeCoverage=false){
 const enabled=archiveCollectionEnabled(db,owner,connection);
 const count=db.prepare('SELECT count(*) AS count FROM selected_deliveries WHERE owner_id=? AND connection_id=?').get(owner,connection) as {count:number};
 const progress=id?archiveProgress(db,owner,connection,id):null;
 const attempt=id?db.prepare('SELECT status,next_ms FROM archive_collection_attempts WHERE owner_id=? AND connection_id=? AND contract_id=?').get(owner,connection,id) as {status:string;next_ms:number}|undefined:undefined;
 const initialHistory=id?undefined:(db.prepare(`SELECT market_key,contract_id,stage,ordinal,next_ms,report
  FROM archive_initial_history WHERE owner_id=? AND connection_id=? ORDER BY observed_at DESC,market_key LIMIT 50`).all(owner,connection) as {market_key:string;contract_id:string;stage:string;ordinal:number;next_ms:number;report:string|null}[]).map(r=>({marketKey:r.market_key,contractId:r.contract_id,stage:r.stage,checked:r.ordinal,nextAttempt:r.next_ms,report:r.report?JSON.parse(r.report):null})).map(r=>({...r,referenceComparison:compareDailyCandidateToReference(r.report)}));
 return {collectionEnabled:enabled,enrolled:count.count,...(includeCoverage&&!id?{coverage:readArchiveCoverage(db,owner,connection)}:{}),...(initialHistory?{initialHistory}:{}),...(id?{contractId:id,status:progress?'idle':'not-selected',...progress,collectionStatus:enabled?(attempt?.status??'waiting'):'paused',nextAttempt:enabled?attempt?.next_ms??null:null}:{})};
}
type Selected={contract_id:string;market_key:string;backfill_before_ms:number;backfill_floor_ms:number;backfill_empty_ms:number;backfill_done:number;forward_until_ms:number};
function selected(db:Db,owner:string,connection:string,id:string){
 return db.prepare('SELECT * FROM selected_deliveries WHERE owner_id=? AND connection_id=? AND contract_id=?').get(owner,connection,id) as Selected|undefined;
}
// Called only after an authenticated, successful chart request for an
// actual selected delivery. Merely listing the catalogue never enrolls it.
export function selectArchiveDelivery(db:Db,owner:string,connection:string,contract:{id:string;name:string;tickSize:number},now=Date.now()){
 const root=projectXMarketKey(contract.id);
 if(!scopeValid(owner,connection)||!root||typeof contract.name!=='string'||!contract.name.length||contract.name.length>80||!finite(contract.tickSize)||contract.tickSize<=0||!safeTime(now))return false;
 const at=floorMinute(now);
 return db.transaction(()=>{
 const alreadySelected=db.prepare('SELECT 1 FROM selected_deliveries WHERE owner_id=? AND connection_id=? AND market_key=? LIMIT 1').get(owner,connection,root);
 db.prepare(`INSERT INTO selected_deliveries(owner_id,connection_id,contract_id,market_key,name,tick_size,first_selected_ms,last_selected_ms,backfill_before_ms,backfill_floor_ms,forward_until_ms)
 VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,connection_id,contract_id) DO UPDATE SET name=excluded.name,tick_size=excluded.tick_size,last_selected_ms=excluded.last_selected_ms
 WHERE excluded.last_selected_ms>=last_selected_ms+60000 OR name<>excluded.name OR tick_size<>excluded.tick_size`)
 .run(owner,connection,contract.id,root,contract.name,contract.tickSize,now,now,at,Math.max(0,at-MAX_LOOKBACK),at);
 // A newly enrolled root must not wait for the previous catalogue's
 // six-hour refresh. Repeated chart requests never reset the schedule.
 if(!alreadySelected)db.prepare('DELETE FROM archive_discovery_schedule WHERE owner_id=? AND connection_id=?').run(owner,connection);
 return true;
 })();
}
function validateBatch(batch:NativeArchiveBatch){
 const step=STEPS[batch.timeframe];
 if(!projectXMarketKey(batch.contractId)||!Object.hasOwn(STEPS,batch.timeframe)||!safeTime(batch.requestedFrom)||!safeTime(batch.requestedUntil)||batch.requestedUntil<=batch.requestedFrom||!safeTime(batch.receivedAt)||batch.receivedAt<batch.requestedUntil||typeof batch.sourceLimitReached!=='boolean'||!Array.isArray(batch.bars)||batch.bars.length>ARCHIVE_MAX_BATCH_BARS)throw Error('Invalid native archive batch.');
 const seen=new Set<number>();
 for(const b of batch.bars){
  if(!b||Object.hasOwn(b,'adjustmentTicks')||Object.hasOwn(b,'sourceContractId')||!Number.isSafeInteger(b.time)||b.time<0||b.time%(step||60)||seen.has(b.time)||b.time*1000<Math.max(0,batch.requestedFrom-(step?step*1000:DAY))||b.time*1000+(step||0)*1000>batch.requestedUntil||!step&&b.time*1000>=batch.requestedUntil||![b.open,b.high,b.low,b.close,b.volume].every(finite)||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high))throw Error('Invalid native archive candle.');
  seen.add(b.time);
 }
}
export function recordArchiveBatch(db:Db,owner:string,connection:string,selectedId:string,batch:NativeArchiveBatch){
 const row=selected(db,owner,connection,selectedId);
 if(!row||projectXMarketKey(batch.contractId)!==row.market_key)throw Error('Archive market not selected.');
 validateBatch(batch);
 const write=db.prepare(`INSERT INTO native_candles(owner_id,connection_id,contract_id,timeframe,time,open,high,low,close,volume,observed_ms)
 VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,connection_id,contract_id,timeframe,time) DO UPDATE SET open=excluded.open,high=excluded.high,low=excluded.low,close=excluded.close,volume=excluded.volume,observed_ms=excluded.observed_ms
 WHERE excluded.observed_ms>observed_ms OR excluded.observed_ms=observed_ms AND (open<>excluded.open OR high<>excluded.high OR low<>excluded.low OR close<>excluded.close OR volume<>excluded.volume)`);
 return db.transaction(()=>{
  let changed=0;
  for(const b of batch.bars)changed+=write.run(owner,connection,batch.contractId,batch.timeframe,b.time,b.open,b.high,b.low,b.close,b.volume,batch.receivedAt).changes;
  return {observed:batch.bars.length,changed};
 })();
}
export type ArchiveWindow={direction:'backfill'|'forward';start:number;end:number;cursor:number};
export function planArchiveWindow(db:Db,owner:string,connection:string,id:string,now=Date.now()):ArchiveWindow|null{
 const row=selected(db,owner,connection,id);
 if(!row||!safeTime(now))return null;
 const ceiling=(db.prepare('SELECT forward_ceiling_ms FROM archive_delivery_ceiling WHERE owner_id=? AND connection_id=? AND contract_id=?').get(owner,connection,id) as {forward_ceiling_ms:number}|undefined)?.forward_ceiling_ms;
 const at=Math.min(floorMinute(now),ceiling??Infinity);
 // Prioritize catch-up after absence, then walk backwards through bounded
 // windows. The 90-day bound is a search budget, not a retention promise.
 if(row.forward_until_ms<=at-30*MINUTE||row.backfill_done&&row.forward_until_ms<=at-5*MINUTE||ceiling!==undefined&&at===ceiling&&row.forward_until_ms<at){
  const start=Math.max(row.forward_until_ms,at-MAX_LOOKBACK),end=Math.min(at,start+WINDOW);
  return start<end?{direction:'forward',start,end,cursor:row.forward_until_ms}:null;
 }
 if(row.backfill_done||row.backfill_before_ms<=row.backfill_floor_ms)return null;
 const end=row.backfill_before_ms;
 const start=Math.max(row.backfill_floor_ms,end-Math.min(WINDOW,EMPTY_STOP-row.backfill_empty_ms));
 return {direction:'backfill',start,end,cursor:end};
}
export function commitArchiveWindow(db:Db,owner:string,connection:string,id:string,window:ArchiveWindow,batch:NativeArchiveBatch){
 if(batch.contractId!==id||batch.timeframe!=='1m'||batch.requestedFrom!==window.start||batch.requestedUntil!==window.end||!aligned(window.start)||!aligned(window.end)||window.end<=window.start||window.end-window.start>WINDOW||batch.sourceLimitReached||batch.bars.some(b=>b.time*1000<window.start||b.time*1000>=window.end))throw Error('Incomplete or invalid collection window.');
 return db.transaction(()=>{
  const row=selected(db,owner,connection,id);
  const ceiling=(db.prepare('SELECT forward_ceiling_ms FROM archive_delivery_ceiling WHERE owner_id=? AND connection_id=? AND contract_id=?').get(owner,connection,id) as {forward_ceiling_ms:number}|undefined)?.forward_ceiling_ms;
  if(window.direction==='forward'&&ceiling!==undefined&&window.end>ceiling)throw Error('Archive delivery collection ceiling changed.');
  if(!row||window.direction==='backfill'&&(row.backfill_done||row.backfill_before_ms!==window.cursor||window.end!==window.cursor||window.start<row.backfill_floor_ms)||window.direction==='forward'&&(row.forward_until_ms!==window.cursor||window.start<window.cursor)||!['backfill','forward'].includes(window.direction))throw Error('Stale archive cursor.');
  const result=recordArchiveBatch(db,owner,connection,id,batch);
  db.prepare(`INSERT INTO collection_windows VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner_id,connection_id,contract_id,start_ms,end_ms) DO UPDATE SET observed_ms=excluded.observed_ms,row_count=excluded.row_count`).run(owner,connection,id,window.start,window.end,batch.receivedAt,batch.bars.length);
  if(window.direction==='backfill'){
   const empty=batch.bars.length?0:row.backfill_empty_ms+window.end-window.start;
   db.prepare('UPDATE selected_deliveries SET backfill_before_ms=?,backfill_empty_ms=?,backfill_done=? WHERE owner_id=? AND connection_id=? AND contract_id=?').run(window.start,empty,empty>=EMPTY_STOP||window.start<=row.backfill_floor_ms?1:0,owner,connection,id);
  }else db.prepare('UPDATE selected_deliveries SET forward_until_ms=? WHERE owner_id=? AND connection_id=? AND contract_id=?').run(window.end,owner,connection,id);
  return result;
 })();
}
export function archiveProgress(db:Db,owner:string,connection:string,id:string){
 const r=selected(db,owner,connection,id);
 return r?{contractId:id,backfillBefore:r.backfill_before_ms,backfillDone:!!r.backfill_done,forwardUntil:r.forward_until_ms}:null;
}
// SQLite hot tier only; production historical readers must use readHybridArchivedCandles.
// Observed rows only. Counts and min/max must never imply gap-free coverage.
export function readArchivedCandles(db:Db,owner:string,connection:string,id:string,timeframe:string,before:number,limit=1000){
 if(!scopeValid(owner,connection)||!projectXMarketKey(id)||!Object.hasOwn(STEPS,timeframe)||!safeTime(before)||!Number.isSafeInteger(limit)||limit<1||limit>5000)throw Error('Invalid archive read.');
 return (db.prepare('SELECT time,open,high,low,close,volume FROM native_candles WHERE owner_id=? AND connection_id=? AND contract_id=? AND timeframe=? AND time<? ORDER BY time DESC LIMIT ?').all(owner,connection,id,timeframe,before,limit) as ArchiveCandle[]).reverse();
}
