// A non-bearer reference to an existing revocable passkey session. Cannot
// authenticate a browser, extend session expiry, or authorize a trade.
import type {Db} from '../db/connection';
import type {DeviceSite} from './device-auth-store';
export type StoredAccountDemand={owner:string;sourceId:string;device:string;identity:string;accessRevision:string;expiresAt:number;websocket:boolean};
type Scope={owner:string;sourceId:string};
const key=(s:Scope,device:string)=>[s.owner,s.sourceId,device];
export class LiveAccountDemandStore{
 constructor(private db:Db){
  db.exec(`CREATE TABLE IF NOT EXISTS live_account_demands(
   owner TEXT NOT NULL, source_id TEXT NOT NULL, device_digest TEXT NOT NULL,
   identity TEXT NOT NULL, access_revision TEXT NOT NULL, expires_at INTEGER NOT NULL,
   websocket INTEGER NOT NULL CHECK(websocket IN(0,1)),
   PRIMARY KEY(owner,source_id,device_digest)) WITHOUT ROWID;`);
 }
 private select='SELECT owner,source_id AS sourceId,device_digest AS device,identity,access_revision AS accessRevision,expires_at AS expiresAt,websocket FROM live_account_demands';
 private convert(r:any):StoredAccountDemand|null{return r?{...r,websocket:r.websocket===1}:null;}
 read(s:Scope,device:string){return this.convert(this.db.prepare(this.select+' WHERE owner=? AND source_id=? AND device_digest=?').get(...key(s,device)));}
 list(){return this.db.prepare(this.select+' ORDER BY expires_at LIMIT 128').all().map(r=>this.convert(r)!);}
 sessionValid(d:StoredAccountDemand,site:DeviceSite,now:number){
  return d.expiresAt>now&&!!this.db.prepare(`SELECT 1 FROM device_auth_sessions s JOIN device_auth_credentials c ON c.id=s.credential_id AND c.owner=s.owner
   JOIN device_auth_enabled e ON e.owner=s.owner
   WHERE s.owner=? AND s.token_digest=? AND s.expires_at>=? AND s.expires_at>? AND c.origin=? AND c.rp_id=?`).get(d.owner,d.device,d.expiresAt,now,site.origin,site.rpId);
 }
 save(d:StoredAccountDemand){
  if(this.matches(d))return true;
  if(!this.read(d,d.device)&&(this.db.prepare('SELECT COUNT(*) AS n FROM live_account_demands').get() as {n:number}).n>=128)return false;
  this.db.prepare(`INSERT INTO live_account_demands VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,source_id,device_digest) DO UPDATE SET identity=excluded.identity,access_revision=excluded.access_revision,expires_at=excluded.expires_at,websocket=excluded.websocket`).run(...key(d,d.device),d.identity,d.accessRevision,d.expiresAt,d.websocket?1:0);return true;
 }
 matches(d:StoredAccountDemand){const r=this.read(d,d.device);return !!r&&r.identity===d.identity&&r.accessRevision===d.accessRevision&&r.expiresAt===d.expiresAt&&r.websocket===d.websocket;}
 remove(s:Scope,device:string){this.db.prepare('DELETE FROM live_account_demands WHERE owner=? AND source_id=? AND device_digest=?').run(...key(s,device));}
 removeDevice(owner:string,device:string){this.db.prepare('DELETE FROM live_account_demands WHERE owner=? AND device_digest=?').run(owner,device);}
}
const stores=new WeakMap<Db,LiveAccountDemandStore>();
export function liveAccountDemandStore(db:Db){let s=stores.get(db);if(!s){s=new LiveAccountDemandStore(db);stores.set(db,s);}return s;}
