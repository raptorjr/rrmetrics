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
