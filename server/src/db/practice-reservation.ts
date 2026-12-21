import type {Db} from './connection';
export type PracticeReservation={owner:string;identity:string;sourceId:string;accountId:number;contractId:string;nonce:string};
type Row=PracticeReservation & {createdAt:number};
function init(db:Db){
 // No cascade on provider connection deletion: an unresolved send remains
 // unresolved even if its connection is disabled, removed or reconfigured.
 db.exec(`CREATE TABLE IF NOT EXISTS rr_practice_reservations(
  owner TEXT PRIMARY KEY, identity TEXT NOT NULL UNIQUE, sourceId TEXT NOT NULL,
  accountId INTEGER NOT NULL, contractId TEXT NOT NULL, nonce TEXT NOT NULL,
  createdAt INTEGER NOT NULL);`);
}
const same=(a:Row,b:PracticeReservation)=>a.owner===b.owner&&a.identity===b.identity&&a.sourceId===b.sourceId&&a.accountId===b.accountId&&a.contractId===b.contractId&&a.nonce===b.nonce;
const find=(db:Db,r:PracticeReservation)=>db.prepare('SELECT * FROM rr_practice_reservations WHERE owner=? OR identity=?').all(r.owner,r.identity) as Row[];
// Durable cooperative RR interlock, NOT broker idempotency or permission
// to submit. No provider calls; no expiry of possibly submitted operations.
export function practiceReservation(db:Db,r:PracticeReservation,action:'reserve'|'release'|'status',now=Date.now(),eligible=true){
 init(db);
 return db.transaction(()=>{
  const rows=find(db,r),own=rows.length===1&&same(rows[0],r);
  // `since` is when another client's reservation was taken; it is shown to the
  // owner so a held lock can be explained. No nonce or identity is returned.
  const since=rows.length&&!own?{since:Math.min(...rows.map(x=>x.createdAt))}:{};
  if(action==='status')return {ok:true,busy:rows.length>0,owned:own,...since};
  if(action==='release'){
   if(!rows.length)return {ok:true,busy:false,owned:false};
   if(!own)return {ok:false,busy:true,owned:false,...since};
   db.prepare('DELETE FROM rr_practice_reservations WHERE owner=? AND nonce=?').run(r.owner,r.nonce);
   return {ok:true,busy:false,owned:false};
  }
  if(own)return {ok:true,busy:true,owned:true};
  if(rows.length||!eligible)return {ok:false,busy:rows.length>0,owned:false,...since};
  db.prepare('INSERT INTO rr_practice_reservations VALUES(?,?,?,?,?,?,?)').run(r.owner,r.identity,r.sourceId,r.accountId,r.contractId,r.nonce,now);
  return {ok:true,busy:true,owned:true};
 })();
}

// Read-only release of a reservation whose owning browser can no longer
// settle it (closed, reloaded, storage lost). The lock exists to cover the
// window in which a sent order may not yet be visible. Once a complete
// provider book, read well after the lock was taken, shows no open position
// and no working or suspended order on the locked contract, nothing remains
// for the lock to protect. Anything incomplete, old or non-flat keeps it.
// No provider call, order or retry; the caller supplies an existing snapshot.
export const STALE_RESERVATION_MS=120_000;
export const RELEASE_SNAPSHOT_MAX_AGE_MS=30_000;
export const RELEASE_SNAPSHOT_AFTER_MS=30_000;
export type FlatEvidence={sourceId:string;startedAt:number;receivedAt:number;snapshots:Array<{accountId:number;positions:Array<{contractId:string}>|null;orders:Array<{contractId:string}>|null;orderCoverage?:string;error:string|null}>};
export function verifiedFlatRelease(row:{sourceId:string;accountId:number;contractId:string;createdAt:number},evidence:FlatEvidence|null,now=Date.now()){
 if(!evidence||evidence.sourceId!==row.sourceId)return false;
 if(now-row.createdAt<STALE_RESERVATION_MS)return false;
 if(!Number.isFinite(evidence.startedAt)||!Number.isFinite(evidence.receivedAt)||evidence.receivedAt<evidence.startedAt||evidence.receivedAt>now)return false;
 if(now-evidence.receivedAt>RELEASE_SNAPSHOT_MAX_AGE_MS||evidence.startedAt<row.createdAt+RELEASE_SNAPSHOT_AFTER_MS)return false;
 const s=evidence.snapshots.filter(x=>x.accountId===row.accountId);
 if(s.length!==1||s[0].error!==null||s[0].orderCoverage!=='complete'||!Array.isArray(s[0].positions)||!Array.isArray(s[0].orders))return false;
 return !s[0].positions.some(p=>p.contractId===row.contractId)&&!s[0].orders.some(o=>o.contractId===row.contractId);
}
// Remove every reservation for this owner/identity that the evidence proves
// flat. Returns how many were released.
export function releaseVerifiedFlat(db:Db,scope:{owner:string;identity:string},evidence:FlatEvidence|null,now=Date.now()){
 init(db);
 return db.transaction(()=>{
  const rows=db.prepare('SELECT * FROM rr_practice_reservations WHERE owner=? OR identity=?').all(scope.owner,scope.identity) as Row[];
  let released=0;
  for(const row of rows)if(verifiedFlatRelease(row,evidence,now))released+=db.prepare('DELETE FROM rr_practice_reservations WHERE owner=? AND nonce=? AND createdAt=?').run(row.owner,row.nonce,row.createdAt).changes;
  return released;
 })();
}
