// Native hourly backfill for daily candidate segments only. A candidate
// bounds research, not an approved cutover or a complete coverage promise.
import type {Db} from '../db/connection';
import {projectXMarketKey} from '../db/projectx-market-registry';
import {archiveCollectionEnabled,recordArchiveBatch,type ArchiveTarget,type NativeArchiveBatch} from '../db/projectx-candle-archive';
import type {ArchivePermit} from './ProjectXArchiveCollector';
import {MirrorError} from './ProjectXAccountMirror';
import {ARCHIVE_HOURLY_WINDOW_MS as WINDOW,ARCHIVE_MINUTE_WINDOW_MS as MINUTE_WINDOW,ARCHIVE_POLL_INTERVAL_MS} from './ProjectXArchivePolicy';
const DAY=86400000,HOUR=3600000;
type ReportRow={owner_id:string;connection_id:string;market_key:string;contract_id:string;start_ms:number;end_ms:number;report:string};
type Job={ownerId:string;connectionId:string;anchorId:string;contractId:string;start:number;end:number;cursor:number;next:number};
const date=(s:unknown)=>{
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return NaN;
 const n=Date.parse(s+'T00:00:00Z');
 return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?n:NaN;
};
function windowsFor(row:ReportRow){
 if(!projectXMarketKey(row.contract_id)||projectXMarketKey(row.contract_id)!==row.market_key||!Number.isSafeInteger(row.start_ms)||!Number.isSafeInteger(row.end_ms)||row.start_ms<DAY||row.end_ms<=row.start_ms||row.end_ms-row.start_ms>365*DAY||row.start_ms%DAY||row.end_ms%DAY)return [];
 let report:any;
 try{report=JSON.parse(row.report);}catch{return [];}
 const segments=report?.segments,checked=report?.checked;
 if(!Array.isArray(segments)||!segments.length||segments.length>13||!Array.isArray(checked)||checked.length>13||segments.at(-1)?.contractId!==row.contract_id||report.anchor!==row.contract_id)return [];
 const seen=new Set<string>();
 const starts:number[]=[];
 for(const s of segments){
  const start=date(s?.firstTradingDate),id=s?.contractId;
  if(projectXMarketKey(id)!==row.market_key||seen.has(id)||!Number.isFinite(start)||start<row.start_ms||start>=row.end_ms||starts.length&&start<=starts[starts.length-1]||!checked.some((c:any)=>c?.id===id&&c.status==='daily'&&Number.isSafeInteger(c.count)&&c.count>0))return [];
  seen.add(id);starts.push(start);
 }
 // Include previous/next calendar day for native session overlap; do not
 // decide which hour belongs to a rollover based on these daily labels.
 const windows=segments.map((s:any,i:number)=>({id:s.contractId as string,start:Math.max(row.start_ms,starts[i]-DAY),end:Math.min(row.end_ms,(starts[i+1]??row.end_ms)+DAY)})) as {id:string;start:number;end:number}[];
 // For a Monday crossover the incoming segment's one-day overlap starts
 // Sunday, omitting the prior Friday close. Schedule only the additional
 // previous-date evening diagnostic window, not another year-long backfill.
 const transitions=report?.transitions;
 if(Array.isArray(transitions)&&transitions.length===segments.length-1){
  for(let i=0;i<transitions.length;i++){
   const t=transitions[i],previous=date(t?.previousDate),cross=starts[i+1],incoming=windows[i+1];
   if(!t||t.from!==segments[i].contractId||t.to!==incoming.id||date(t.crossoverDate)!==cross||!Number.isFinite(previous)||previous<starts[i]||cross-previous<DAY||cross-previous>4*DAY||previous<row.start_ms)continue;
   const from=previous+18*HOUR,until=Math.min(previous+DAY,incoming.start);
   if(from<until)windows.push({id:incoming.id,start:from,end:until});
  }
 }
 return windows;
}
export function prepareArchiveHourlyJobs(db:Db){
 const reports=db.prepare(`SELECT j.owner_id,j.connection_id,j.market_key,j.contract_id,j.start_ms,j.end_ms,j.report
 FROM archive_initial_history j
 JOIN selected_deliveries s ON s.owner_id=j.owner_id AND s.connection_id=j.connection_id AND s.contract_id=j.contract_id AND s.market_key=j.market_key
 LEFT JOIN archive_collection_settings p ON p.owner_id=j.owner_id AND p.connection_id=j.connection_id
 WHERE j.stage='complete' AND j.report IS NOT NULL AND coalesce(p.enabled,1)=1
 AND (NOT EXISTS(SELECT 1 FROM archive_hourly_prepared h WHERE h.owner_id=j.owner_id AND h.connection_id=j.connection_id AND h.anchor_id=j.contract_id)
 OR NOT EXISTS(SELECT 1 FROM archive_hourly_overlap_prepared h WHERE h.owner_id=j.owner_id AND h.connection_id=j.connection_id AND h.anchor_id=j.contract_id))
 ORDER BY j.observed_at LIMIT 20`).all() as ReportRow[];
 const add=db.prepare(`INSERT OR IGNORE INTO archive_hourly_jobs(owner_id,connection_id,anchor_id,contract_id,start_ms,end_ms,cursor_ms,next_ms)
 VALUES(?,?,?,?,?,?,?,0)`);
 const done=db.prepare('INSERT OR IGNORE INTO archive_hourly_prepared VALUES(?,?,?)');
 const overlapDone=db.prepare('INSERT OR IGNORE INTO archive_hourly_overlap_prepared VALUES(?,?,?)');
 db.transaction(()=>{
  for(const r of reports){
   for(const w of windowsFor(r))add.run(r.owner_id,r.connection_id,r.contract_id,w.id,w.start,w.end,w.start);
   done.run(r.owner_id,r.connection_id,r.contract_id);
   overlapDone.run(r.owner_id,r.connection_id,r.contract_id);
  }
 })();
}
export function dueArchiveHourlyJobs(db:Db,at:number){
 return db.prepare(`SELECT j.owner_id AS ownerId,j.connection_id AS connectionId,j.anchor_id AS anchorId,j.contract_id AS contractId,
 j.start_ms AS start,j.end_ms AS end,j.cursor_ms AS cursor,j.next_ms AS next
 FROM archive_hourly_jobs j LEFT JOIN archive_collection_settings p USING(owner_id,connection_id)
 JOIN selected_deliveries s ON s.owner_id=j.owner_id AND s.connection_id=j.connection_id AND s.contract_id=j.anchor_id
 WHERE coalesce(p.enabled,1)=1 AND j.cursor_ms<j.end_ms AND j.next_ms<=?
 ORDER BY j.next_ms,j.owner_id,j.connection_id,j.anchor_id,j.contract_id LIMIT 20`).all(at) as Job[];
}
function schedule(db:Db,j:Job,next:number){
 db.prepare('UPDATE archive_hourly_jobs SET next_ms=? WHERE owner_id=? AND connection_id=? AND anchor_id=? AND contract_id=? AND start_ms=? AND end_ms=? AND cursor_ms=?')
 .run(next,j.ownerId,j.connectionId,j.anchorId,j.contractId,j.start,j.end,j.cursor);
}
export async function collectArchiveHourlyHistory(db:Db,acquire:(target:ArchiveTarget)=>Promise<ArchivePermit|null>,read:(token:string,id:string,start:number,end:number,signal:AbortSignal)=>Promise<NativeArchiveBatch>,now=Date.now){
 prepareArchiveHourlyJobs(db);
 for(const j of dueArchiveHourlyJobs(db,now())){
  if(projectXMarketKey(j.anchorId)!==projectXMarketKey(j.contractId)||!projectXMarketKey(j.anchorId)||j.cursor<j.start||j.cursor%HOUR||j.end%HOUR||j.end-j.start>365*DAY||j.end>now()){schedule(db,j,now()+DAY);continue;}
  const end=Math.min(j.end,j.cursor+WINDOW);
  let permit:ArchivePermit|null=null;
  try{
   permit=await acquire({ownerId:j.ownerId,connectionId:j.connectionId,contractId:j.anchorId});
   if(!permit||!await permit.authorized()||!archiveCollectionEnabled(db,j.ownerId,j.connectionId)){schedule(db,j,now()+(permit?60000:ARCHIVE_POLL_INTERVAL_MS));continue;}
   const signal=AbortSignal.timeout(15000),batch=await read(permit.token,j.contractId,j.cursor,end,signal);
   if(!await permit.authorized()||signal.aborted||!archiveCollectionEnabled(db,j.ownerId,j.connectionId)){schedule(db,j,now()+60000);return true;}
   if(batch.contractId!==j.contractId||batch.timeframe!=='1h'||batch.requestedFrom!==j.cursor||batch.requestedUntil!==end||batch.sourceLimitReached||batch.bars.length>(end-j.cursor)/HOUR||batch.bars.some(b=>b.time*1000<j.cursor||b.time*1000>=end))throw Error('Invalid hourly archive window.');
   db.transaction(()=>{
    recordArchiveBatch(db,j.ownerId,j.connectionId,j.anchorId,batch);
    const changed=db.prepare(`UPDATE archive_hourly_jobs SET cursor_ms=?,next_ms=?,attempts=attempts+1,empty_attempts=empty_attempts+?,observed_rows=observed_rows+?
    WHERE owner_id=? AND connection_id=? AND anchor_id=? AND contract_id=? AND start_ms=? AND end_ms=? AND cursor_ms=?`).run(end,now(),batch.bars.length?0:1,batch.bars.length,j.ownerId,j.connectionId,j.anchorId,j.contractId,j.start,j.end,j.cursor);
    if(changed.changes!==1)throw Error('Stale hourly archive cursor.');
   })();
   return true;
  }catch(error){
   let delay=3600000;
   if(error instanceof MirrorError&&error.status===429){delay=Math.max(60000,error.retryAfterMs??60000);permit?.backoff(delay);}
   if(error instanceof MirrorError&&error.status===401)permit?.rejectToken();
   schedule(db,j,now()+delay);return !!permit;
  }finally{permit?.release();}
 }
 return false;
}

 
// Recently expired, previously undiscovered candidate deliveries may still
// expose fine-resolution data. Reuse the ordinary minute retention search
// bounds; never enroll those deliveries or change the followed active root.
const MINUTE_LOOKBACK=90*DAY,MINUTE_EMPTY_STOP=7*DAY;
type MinuteJob=Job&{emptyMs:number};
export function prepareArchiveCandidateMinuteJobs(db:Db,at=Date.now()){
 const reports=db.prepare(`SELECT j.owner_id,j.connection_id,j.market_key,j.contract_id,j.start_ms,j.end_ms,j.report
 FROM archive_initial_history j
 JOIN archive_root_follow f ON f.owner_id=j.owner_id AND f.connection_id=j.connection_id AND f.market_key=j.market_key AND f.contract_id=j.contract_id
 JOIN selected_deliveries s ON s.owner_id=j.owner_id AND s.connection_id=j.connection_id AND s.contract_id=j.contract_id
 LEFT JOIN archive_collection_settings p ON p.owner_id=j.owner_id AND p.connection_id=j.connection_id
 WHERE j.stage='complete' AND j.report IS NOT NULL AND coalesce(p.enabled,1)=1
 AND NOT EXISTS(SELECT 1 FROM archive_candidate_minute_prepared m WHERE m.owner_id=j.owner_id AND m.connection_id=j.connection_id AND m.anchor_id=j.contract_id)
 ORDER BY j.observed_at LIMIT 20`).all() as ReportRow[];
 const add=db.prepare(`INSERT OR IGNORE INTO archive_candidate_minute_jobs(owner_id,connection_id,anchor_id,contract_id,start_ms,end_ms,cursor_ms,next_ms)
 VALUES(?,?,?,?,?,?,?,0)`);
 const prepared=db.prepare('INSERT OR IGNORE INTO archive_candidate_minute_prepared VALUES(?,?,?)');
 const enrolled=db.prepare('SELECT 1 FROM selected_deliveries WHERE owner_id=? AND connection_id=? AND contract_id=?');
 db.transaction(()=>{
  for(const r of reports){
   const windows=new Map<string,{start:number;end:number}>();
   const floor=Math.max(r.start_ms,r.end_ms-MINUTE_LOOKBACK,Math.floor(at/DAY)*DAY-MINUTE_LOOKBACK);
   for(const w of windowsFor(r)){
    if(w.id===r.contract_id||enrolled.get(r.owner_id,r.connection_id,w.id))continue;
    const start=Math.max(floor,w.start),end=Math.min(r.end_ms,w.end);
    if(start>=end)continue;
    const old=windows.get(w.id);
    windows.set(w.id,{start:Math.min(start,old?.start??start),end:Math.max(end,old?.end??end)});
   }
   for(const [id,w] of windows)add.run(r.owner_id,r.connection_id,r.contract_id,id,w.start,w.end,w.end);
   prepared.run(r.owner_id,r.connection_id,r.contract_id);
  }
 })();
}
export function dueArchiveCandidateMinuteJobs(db:Db,at:number){
 return db.prepare(`SELECT j.owner_id AS ownerId,j.connection_id AS connectionId,j.anchor_id AS anchorId,j.contract_id AS contractId,
 j.start_ms AS start,j.end_ms AS end,j.cursor_ms AS cursor,j.next_ms AS next,j.empty_ms AS emptyMs
 FROM archive_candidate_minute_jobs j
 JOIN archive_root_follow f ON f.owner_id=j.owner_id AND f.connection_id=j.connection_id AND f.contract_id=j.anchor_id
 JOIN selected_deliveries s ON s.owner_id=j.owner_id AND s.connection_id=j.connection_id AND s.contract_id=j.anchor_id
 LEFT JOIN archive_collection_settings p ON p.owner_id=j.owner_id AND p.connection_id=j.connection_id
 WHERE coalesce(p.enabled,1)=1 AND j.done=0 AND j.cursor_ms>j.start_ms AND j.next_ms<=?
 ORDER BY j.next_ms,j.end_ms DESC,j.owner_id,j.connection_id,j.contract_id LIMIT 20`).all(at) as MinuteJob[];
}
export async function collectArchiveCandidateMinutes(db:Db,acquire:(target:ArchiveTarget)=>Promise<ArchivePermit|null>,read:(token:string,id:string,start:number,end:number,signal:AbortSignal)=>Promise<NativeArchiveBatch>,now=Date.now){
 prepareArchiveCandidateMinuteJobs(db,now());
 const retry=(j:MinuteJob,next:number)=>db.prepare(`UPDATE archive_candidate_minute_jobs SET next_ms=? WHERE owner_id=? AND connection_id=? AND anchor_id=? AND contract_id=? AND start_ms=? AND end_ms=? AND cursor_ms=?`).run(next,j.ownerId,j.connectionId,j.anchorId,j.contractId,j.start,j.end,j.cursor);
 for(const j of dueArchiveCandidateMinuteJobs(db,now())){
  if(!projectXMarketKey(j.anchorId)||projectXMarketKey(j.anchorId)!==projectXMarketKey(j.contractId)||j.contractId===j.anchorId||j.cursor>j.end||j.cursor%60000||j.start%60000||j.end-j.start>MINUTE_LOOKBACK||j.end>now()){retry(j,now()+DAY);continue;}
  const start=Math.max(j.start,j.cursor-Math.min(MINUTE_WINDOW,MINUTE_EMPTY_STOP-j.emptyMs));
  let permit:ArchivePermit|null=null;
  try{
   permit=await acquire({ownerId:j.ownerId,connectionId:j.connectionId,contractId:j.anchorId});
   if(!permit||!await permit.authorized()||!archiveCollectionEnabled(db,j.ownerId,j.connectionId)){retry(j,now()+(permit?60000:ARCHIVE_POLL_INTERVAL_MS));continue;}
   const signal=AbortSignal.timeout(15000),batch=await read(permit.token,j.contractId,start,j.cursor,signal);
   if(!await permit.authorized()||signal.aborted||!archiveCollectionEnabled(db,j.ownerId,j.connectionId)){retry(j,now()+60000);return true;}
   if(batch.contractId!==j.contractId||batch.timeframe!=='1m'||batch.requestedFrom!==start||batch.requestedUntil!==j.cursor||batch.sourceLimitReached||batch.bars.length>(j.cursor-start)/60000||batch.bars.some(b=>b.time*1000<start||b.time*1000>=j.cursor))throw Error('Invalid candidate minute window.');
   const emptyMs=batch.bars.length?0:j.emptyMs+j.cursor-start,done=start===j.start||emptyMs>=MINUTE_EMPTY_STOP;
   db.transaction(()=>{
    if(!db.prepare('SELECT 1 FROM archive_root_follow WHERE owner_id=? AND connection_id=? AND contract_id=?').get(j.ownerId,j.connectionId,j.anchorId))throw Error('Candidate anchor changed.');
    recordArchiveBatch(db,j.ownerId,j.connectionId,j.anchorId,batch);
    const changed=db.prepare(`UPDATE archive_candidate_minute_jobs SET cursor_ms=?,next_ms=?,empty_ms=?,done=?,attempts=attempts+1,empty_attempts=empty_attempts+?,observed_rows=observed_rows+?
      WHERE owner_id=? AND connection_id=? AND anchor_id=? AND contract_id=? AND start_ms=? AND end_ms=? AND cursor_ms=?`).run(start,now(),emptyMs,done?1:0,batch.bars.length?0:1,batch.bars.length,j.ownerId,j.connectionId,j.anchorId,j.contractId,j.start,j.end,j.cursor);
    if(changed.changes!==1)throw Error('Stale candidate minute cursor.');
   })();
   return true;
  }catch(error){
   let delay=3600000;
   if(error instanceof MirrorError&&error.status===429){delay=Math.max(60000,error.retryAfterMs??60000);permit?.backoff(delay);}
   if(error instanceof MirrorError&&error.status===401)permit?.rejectToken();
   retry(j,now()+delay);return !!permit;
  }finally{permit?.release();}
 }
 return false;
}
