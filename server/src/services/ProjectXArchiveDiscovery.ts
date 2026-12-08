// A metadata snapshot is not a historical rollover map. It selects the
// provider-designated active delivery for roots already enrolled by charts.
// No unselected market receives a history request.
import type {Db} from '../db/connection';
import {archiveCollectionEnabled,selectArchiveDelivery,type ArchiveTarget} from '../db/projectx-candle-archive';
import {projectXMarketKey} from '../db/projectx-market-registry';
import type {ChartContract} from './ProjectXChartMirror';
import type {ArchivePermit} from './ProjectXArchiveCollector';
import {ARCHIVE_POLL_INTERVAL_MS} from './ProjectXArchivePolicy';
import {MirrorError} from './ProjectXAccountMirror';
const HOUR=3600000,GRACE=7*24*HOUR;
export const DISCOVERY_INTERVAL=6*HOUR;
type Root={market_key:string;tick_size:number;min_tick:number;max_tick:number};
type Follow={contract_id:string;observed_ms:number};
export function followSelectedArchiveRoots(db:Db,owner:string,connection:string,contracts:readonly ChartContract[],observedAt:number){
 if(!Number.isSafeInteger(observedAt)||observedAt<=0||!Array.isArray(contracts)||contracts.length>1000||!archiveCollectionEnabled(db,owner,connection))return {enrolled:0,changed:0,ambiguous:0};
 const ids=new Set<string>();
 for(const c of contracts){if(!c||typeof c.id!=='string'||ids.has(c.id)||typeof c.activeContract!=='boolean'||!Number.isFinite(c.tickSize)||c.tickSize<=0)throw Error('Invalid archive catalogue.');ids.add(c.id);}
 return db.transaction(()=>{
  const roots=db.prepare('SELECT market_key,min(tick_size) AS tick_size,min(tick_size) AS min_tick,max(tick_size) AS max_tick FROM selected_deliveries WHERE owner_id=? AND connection_id=? GROUP BY market_key').all(owner,connection) as Root[];
  let enrolled=0,changed=0,ambiguous=0;
  for(const root of roots){
   const active=contracts.filter(c=>c.activeContract&&projectXMarketKey(c.id)===root.market_key);
   if(active.length!==1||root.min_tick!==root.max_tick||active[0].tickSize!==root.tick_size){ambiguous++;continue;}
   const current=active[0];
   const prior=db.prepare('SELECT contract_id,observed_ms FROM archive_root_follow WHERE owner_id=? AND connection_id=? AND market_key=?').get(owner,connection,root.market_key) as Follow|undefined;
   if(prior&&observedAt<=prior.observed_ms)continue;
   const exists=db.prepare('SELECT 1 FROM selected_deliveries WHERE owner_id=? AND connection_id=? AND contract_id=?').get(owner,connection,current.id);
   if(!exists){if(!selectArchiveDelivery(db,owner,connection,current,observedAt))throw Error('Invalid active delivery.');enrolled++;}
   // First or changed designation is evidence of a collection transition
   // only. The observation time is NOT a chart/session cutover.
   if(prior?.contract_id!==current.id){
    db.prepare('INSERT INTO archive_root_observations(owner_id,connection_id,market_key,observed_ms,contract_id,previous_contract_id) VALUES(?,?,?,?,?,?)').run(owner,connection,root.market_key,observedAt,current.id,prior?.contract_id??null);
    changed++;
   }
   db.prepare('INSERT INTO archive_root_follow VALUES(?,?,?,?,?) ON CONFLICT(owner_id,connection_id,market_key) DO UPDATE SET contract_id=excluded.contract_id,observed_ms=excluded.observed_ms').run(owner,connection,root.market_key,current.id,observedAt);
   // Keep collecting old deliveries during a conservative overlap period;
   // repeated snapshots do not extend their original deadline. Never
   // delete saved prices or cancel unfinished historical backfill.
   const ceiling=Math.floor((observedAt+GRACE)/60000)*60000;
   db.prepare('DELETE FROM archive_delivery_ceiling WHERE owner_id=? AND connection_id=? AND contract_id=?').run(owner,connection,current.id);
   db.prepare(`INSERT OR IGNORE INTO archive_delivery_ceiling(owner_id,connection_id,contract_id,forward_ceiling_ms)
     SELECT owner_id,connection_id,contract_id,? FROM selected_deliveries WHERE owner_id=? AND connection_id=? AND market_key=? AND contract_id<>?`).run(ceiling,owner,connection,root.market_key,current.id);
  }
  return {enrolled,changed,ambiguous};
 })();
}
export function listDueArchiveDiscovery(db:Db,at:number){
 return db.prepare(`SELECT s.owner_id AS ownerId,s.connection_id AS connectionId,min(s.contract_id) AS contractId
 FROM selected_deliveries s LEFT JOIN archive_collection_settings p USING(owner_id,connection_id)
 LEFT JOIN archive_discovery_schedule a USING(owner_id,connection_id)
 WHERE coalesce(p.enabled,1)=1 AND coalesce(a.next_ms,0)<=?
 GROUP BY s.owner_id,s.connection_id ORDER BY coalesce(a.next_ms,0),s.owner_id,s.connection_id LIMIT 100`).all(at) as ArchiveTarget[];
}
function mark(db:Db,target:ArchiveTarget,next:number){
 db.prepare('INSERT INTO archive_discovery_schedule VALUES(?,?,?) ON CONFLICT(owner_id,connection_id) DO UPDATE SET next_ms=excluded.next_ms').run(target.ownerId,target.connectionId,next);
}
export async function discoverSelectedArchiveRoots(db:Db,acquire:(target:ArchiveTarget)=>Promise<ArchivePermit|null>,read:(token:string,signal:AbortSignal)=>Promise<ChartContract[]>,now=Date.now){
 for(const target of listDueArchiveDiscovery(db,now())){
  let permit:ArchivePermit|null=null;
  try{
   permit=await acquire(target);
   if(!permit||!await permit.authorized()||!archiveCollectionEnabled(db,target.ownerId,target.connectionId)){mark(db,target,now()+(permit?60000:ARCHIVE_POLL_INTERVAL_MS));continue;}
   const signal=AbortSignal.timeout(15000),observedAt=now();
   const contracts=await read(permit.token,signal);
   if(!await permit.authorized()||signal.aborted||!archiveCollectionEnabled(db,target.ownerId,target.connectionId)){mark(db,target,now()+60000);return true;}
   followSelectedArchiveRoots(db,target.ownerId,target.connectionId,contracts,observedAt);
   mark(db,target,now()+DISCOVERY_INTERVAL);return true;
  }catch(error){
   let delay=300000;
   if(error instanceof MirrorError&&error.status===429){delay=Math.max(60000,error.retryAfterMs??60000);permit?.backoff(delay);}
   if(error instanceof MirrorError&&error.status===401)permit?.rejectToken();
   mark(db,target,now()+delay);return !!permit;
  }finally{permit?.release();}
 }
 return false;
}
