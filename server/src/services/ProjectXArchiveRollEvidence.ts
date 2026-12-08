// Candidate evidence only. The provider designation is not the roll date.
// Compare completed native daily candles from the two observed deliveries.
import type {Db} from '../db/connection';
import {archiveCollectionEnabled,recordArchiveBatch,type ArchiveCandle,type ArchiveTarget,type NativeArchiveBatch} from '../db/projectx-candle-archive';
import {projectXMarketKey} from '../db/projectx-market-registry';
import type {ArchivePermit} from './ProjectXArchiveCollector';
import {ARCHIVE_POLL_INTERVAL_MS} from './ProjectXArchivePolicy';
import {MirrorError} from './ProjectXAccountMirror';
const DAY=86400000,WAIT=4*DAY;
type Sample=Pick<ArchiveCandle,'time'|'close'|'volume'>;
type Candidate={previousTime:number;crossoverTime:number;previousOldVolume:number;previousNewVolume:number;crossoverOldVolume:number;crossoverNewVolume:number;previousOldClose:number;previousNewClose:number;previousCloseGapTicks:number|null};
function ticks(v:number,size:number){const n=Math.round(v/size);return Number.isSafeInteger(n)&&Math.abs(v/size-n)<1e-6?n:null;}
function adjacent(a:number,b:number){const f=new Date(a*1000).getUTCDay(),t=new Date(b*1000).getUTCDay();return f>=1&&f<=5&&t>=1&&t<=5&&(b-a===86400||f===5&&t===1&&b-a===3*86400);}
function index(rows:Sample[]){
 if(!Array.isArray(rows)||rows.length>45)throw Error('Invalid daily overlap size.');
 const map=new Map<number,Sample>();
 for(const b of rows){if(!b||!Number.isSafeInteger(b.time)||b.time<0||b.time%86400||map.has(b.time)||!Number.isFinite(b.close)||!Number.isFinite(b.volume)||b.volume<0)throw Error('Unverified daily session labels.');map.set(b.time,b);}
 return map;
}
export function analyzeArchiveDailyOverlap(old:Sample[],next:Sample[],tickSize:number){
 if(!Number.isFinite(tickSize)||tickSize<=0)throw Error('Invalid tick size.');
 const a=index(old),b=index(next),times=[...new Set([...a.keys(),...b.keys()])].sort((x,y)=>x-y);
 const candidates:Candidate[]=[];let pairedSessions=0;
 for(let i=0;i<times.length;i++){
  const time=times[i],x=a.get(time),y=b.get(time);
  if(x&&y)pairedSessions++;
  const prev=times[i-1],p=a.get(prev),q=b.get(prev);
  if(!x||!y||!p||!q||!adjacent(prev,time)||[x,y,p,q].some(r=>r.volume<=0))continue;
  if(p.volume>=q.volume&&y.volume>x.volume){
   const u=ticks(p.close,tickSize),v=ticks(q.close,tickSize),gap=u===null||v===null?null:v-u;
   candidates.push({previousTime:prev,crossoverTime:time,previousOldVolume:p.volume,previousNewVolume:q.volume,crossoverOldVolume:x.volume,crossoverNewVolume:y.volume,previousOldClose:p.close,previousNewClose:q.close,previousCloseGapTicks:Number.isSafeInteger(gap)?gap:null});
  }
 }
 const decision=!pairedSessions?'insufficient':!candidates.length?'no-observed-crossover':candidates.length>1?'ambiguous':candidates[0].previousCloseGapTicks===null?'invalid-anchor':'unique-candidate';
 return {decision,pairedSessions,oldSessions:a.size,newSessions:b.size,candidateCount:candidates.length,candidates,method:'adjacent-session volume crossover; previous close gap hypothesis',chartApproved:false};
}
type Job={ownerId:string;connectionId:string;marketKey:string;observedAt:number;oldId:string;newId:string;tickSize:number;stage:'old'|'new'|null;oldSample:string|null};
export function dueArchiveRollEvidence(db:Db,at:number){
 return db.prepare(`SELECT o.owner_id AS ownerId,o.connection_id AS connectionId,o.market_key AS marketKey,o.observed_ms AS observedAt,
 o.previous_contract_id AS oldId,o.contract_id AS newId,a.tick_size AS tickSize,e.stage,e.old_sample AS oldSample
 FROM archive_root_observations o
 JOIN selected_deliveries a ON a.owner_id=o.owner_id AND a.connection_id=o.connection_id AND a.contract_id=o.previous_contract_id
 JOIN selected_deliveries b ON b.owner_id=o.owner_id AND b.connection_id=o.connection_id AND b.contract_id=o.contract_id AND b.tick_size=a.tick_size
 LEFT JOIN archive_collection_settings p ON p.owner_id=o.owner_id AND p.connection_id=o.connection_id
 LEFT JOIN archive_roll_evidence e ON e.owner_id=o.owner_id AND e.connection_id=o.connection_id AND e.market_key=o.market_key AND e.observed_ms=o.observed_ms
 WHERE o.previous_contract_id IS NOT NULL AND o.previous_contract_id<>o.contract_id AND o.observed_ms<=?
 AND coalesce(p.enabled,1)=1 AND coalesce(e.next_ms,0)<=? AND coalesce(e.stage,'old')<>'complete'
 ORDER BY coalesce(e.next_ms,0),o.observed_ms,o.owner_id,o.connection_id,o.market_key LIMIT 20`).all(at-WAIT,at) as Job[];
}
function range(job:Job){const day=Math.floor(job.observedAt/DAY)*DAY;return {start:day-30*DAY,end:day+4*DAY};}
function save(db:Db,j:Job,stage:string,next:number,old:string|null,report:string|null){
 db.prepare(`INSERT INTO archive_roll_evidence(owner_id,connection_id,market_key,observed_ms,stage,next_ms,old_sample,report)
 VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,connection_id,market_key,observed_ms) DO UPDATE SET stage=excluded.stage,next_ms=excluded.next_ms,old_sample=excluded.old_sample,report=excluded.report`).run(j.ownerId,j.connectionId,j.marketKey,j.observedAt,stage,next,old,report);
}
export async function collectArchiveRollEvidence(db:Db,acquire:(target:ArchiveTarget)=>Promise<ArchivePermit|null>,read:(token:string,contractId:string,start:number,end:number,signal:AbortSignal)=>Promise<NativeArchiveBatch>,now=Date.now){
 for(const j of dueArchiveRollEvidence(db,now())){
  const stage=j.stage??'old',id=stage==='old'?j.oldId:j.newId,{start,end}=range(j);
  if(projectXMarketKey(j.oldId)!==j.marketKey||projectXMarketKey(j.newId)!==j.marketKey||start<=0||end>now())continue;
  let permit:ArchivePermit|null=null;
  try{
   permit=await acquire({ownerId:j.ownerId,connectionId:j.connectionId,contractId:id});
   if(!permit||!await permit.authorized()||!archiveCollectionEnabled(db,j.ownerId,j.connectionId)){save(db,j,stage,now()+(permit?60000:ARCHIVE_POLL_INTERVAL_MS),j.oldSample,null);continue;}
   const signal=AbortSignal.timeout(15000),batch=await read(permit.token,id,start,end,signal);
   if(!await permit.authorized()||signal.aborted||!archiveCollectionEnabled(db,j.ownerId,j.connectionId)){save(db,j,stage,now()+60000,j.oldSample,null);return true;}
   if(batch.contractId!==id||batch.timeframe!=='1d'||batch.requestedFrom!==start||batch.requestedUntil!==end||batch.sourceLimitReached||batch.bars.length>45||batch.bars.some(b=>b.time*1000<start||b.time*1000>=end))throw Error('Invalid daily roll evidence response.');
   const sample=batch.bars.map(({time,close,volume})=>({time,close,volume}));
   // Preserve valid raw native daily data even when its session labels
   // cannot support this specific UTC trading-date hypothesis.
   db.transaction(()=>{
    recordArchiveBatch(db,j.ownerId,j.connectionId,id,batch);
    if(stage==='old')save(db,j,'new',now(),JSON.stringify(sample),null);
    else{
     let report:object;
     try{report=analyzeArchiveDailyOverlap(JSON.parse(j.oldSample??'[]'),sample,j.tickSize);}
     catch{report={decision:'unsupported-session-labels-or-invalid-evidence',chartApproved:false};}
     save(db,j,'complete',0,null,JSON.stringify({oldId:j.oldId,newId:j.newId,tickSize:j.tickSize,observedAt:j.observedAt,start,end,...report}));
    }
   })();
   return true;
  }catch(error){
   let delay=3600000;
   if(error instanceof MirrorError&&error.status===429){delay=Math.max(60000,error.retryAfterMs??60000);permit?.backoff(delay);}
   if(error instanceof MirrorError&&error.status===401)permit?.rejectToken();
   save(db,j,stage,now()+delay,j.oldSample,null);return !!permit;
  }finally{permit?.release();}
 }
 return false;
}
