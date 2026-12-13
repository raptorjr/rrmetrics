import type {Db} from '../db/connection';
import type {AlertEvent} from './level-alert-store';
import type {MonitorGrant} from './level-alert-monitor';
import {PushStore} from './web-push';

const LIFETIME=120000;
type DeliveryStatus='pending'|'sending'|'accepted'|'failed'|'expired'|'skipped'|'unknown';
type Delivery={event_id:string;device_id:string;owner:string;origin:string;grant_generation:string;expires_at:number;next_at:number;status:DeliveryStatus;attempts:number;detail:string|null};
type Work=Delivery & AlertEvent;
// Single-process worker. Call recoverInterrupted exactly once at boot, before
// polling. A crash after claiming an external request has ambiguous outcome:
// do not resend it and potentially show a duplicate phone notification.
export class LevelAlertDelivery{
 private busy=false;
 constructor(private db:Db,private push:PushStore,private origin:()=>string|null,
  private grantAuthorized:(g:Pick<MonitorGrant,'owner'|'provider'|'source_id'|'origin'|'generation'>)=>boolean,
  private now=Date.now,private send:typeof fetch=fetch){
  db.exec(`CREATE TABLE IF NOT EXISTS rr_level_alert_delivery(
   event_id TEXT NOT NULL REFERENCES rr_level_alert_events(id) ON DELETE CASCADE,
   device_id TEXT NOT NULL REFERENCES rr_push_devices(id) ON DELETE CASCADE,
   owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
   origin TEXT NOT NULL,grant_generation TEXT NOT NULL,expires_at INTEGER NOT NULL,
   next_at INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('pending','sending','accepted','failed','expired','skipped','unknown')),
   attempts INTEGER NOT NULL DEFAULT 0,detail TEXT,
   PRIMARY KEY(event_id,device_id));
   CREATE INDEX IF NOT EXISTS rr_level_alert_due ON rr_level_alert_delivery(status,next_at);`);
 }
 // Invoke inside LevelAlertStore.recordTrades' transaction. The event and
 // its recipient snapshot are either both committed or both rolled back.
 enqueue(grant:MonitorGrant,event:AlertEvent){
  if(grant.provider!==event.provider||grant.source_id!==event.source_id||!this.grantAuthorized(grant)||this.origin()!==grant.origin)throw Error('Monitor grant changed');
  const owns=this.db.prepare('SELECT 1 FROM rr_level_alert_events e JOIN rr_level_alerts a ON a.id=e.alert_id WHERE e.id=? AND a.owner=?').get(event.id,grant.owner);
  if(!owns)throw Error('Unknown alert event');
  const now=this.now(),expires=Math.min(event.recorded_at+LIFETIME,now+LIFETIME);
  this.db.prepare(`INSERT OR IGNORE INTO rr_level_alert_delivery(event_id,device_id,owner,origin,grant_generation,expires_at,next_at,status)
   SELECT ?,d.id,?,?,?,?,?,'pending' FROM rr_push_devices d
   JOIN device_auth_credentials c ON c.id=d.credential_id AND c.owner=d.owner AND c.origin=d.origin
   WHERE d.owner=? AND d.origin=? AND d.enabled=1 AND d.created_at<=?`).run(event.id,grant.owner,grant.origin,grant.generation,expires,now,grant.owner,grant.origin,now);
 }
 recoverInterrupted(){
  this.db.prepare("UPDATE rr_level_alert_delivery SET status='unknown',detail='Interrupted delivery; outcome unknown' WHERE status='sending'").run();
 }
 list(owner:string,eventId:string){
  return this.db.prepare('SELECT d.device_id,d.status,d.attempts,d.detail,p.name AS deviceName FROM rr_level_alert_delivery d JOIN rr_push_devices p ON p.id=d.device_id AND p.owner=d.owner AND p.origin=d.origin WHERE d.owner=? AND d.event_id=? ORDER BY d.device_id').all(owner,eventId) as (Pick<Delivery,'device_id'|'status'|'attempts'|'detail'>&{deviceName:string})[];
 }
 private authorized(w:Work){
  return this.origin()===w.origin&&this.grantAuthorized({owner:w.owner,provider:w.provider,source_id:w.source_id,origin:w.origin,generation:w.grant_generation})&&
   !!this.db.prepare("SELECT 1 FROM rr_level_alert_delivery d JOIN rr_level_alert_events e ON e.id=d.event_id JOIN rr_level_alerts a ON a.id=e.alert_id JOIN rr_push_devices p ON p.id=d.device_id WHERE d.event_id=? AND d.device_id=? AND d.status='sending' AND a.owner=d.owner AND p.owner=d.owner AND p.origin=d.origin AND p.enabled=1").get(w.event_id,w.device_id);
 }
 async poll(){
  if(this.busy)return;
  this.busy=true;
  try{
   const now=this.now();
   this.db.prepare("UPDATE rr_level_alert_delivery SET status='expired',detail='Delivery window expired' WHERE status='pending' AND expires_at<=?").run(now);
   const rows=this.db.prepare(`SELECT d.*,e.* FROM rr_level_alert_delivery d JOIN rr_level_alert_events e ON e.id=d.event_id
    WHERE d.status='pending' AND d.next_at<=? ORDER BY d.next_at,d.event_id,d.device_id LIMIT 20`).all(now) as Work[];
   // Independent devices can deliver concurrently; each device processes at
   // most one event per poll, preserving existing per-device rate limits.
   const seen=new Set<string>();
   await Promise.all(rows.filter(w=>{if(seen.has(w.device_id))return false;seen.add(w.device_id);return true;}).map(async w=>{
    const at=this.now();
    const claimed=this.db.prepare("UPDATE rr_level_alert_delivery SET status='sending',attempts=attempts+1 WHERE event_id=? AND device_id=? AND status='pending' AND expires_at>?").run(w.event_id,w.device_id,at);
    if(!claimed.changes)return;
    let status:DeliveryStatus='unknown',detail='Delivery outcome unknown',next=at;
    try{
     if(!this.authorized(w)){status='skipped';detail='Authorization or device unavailable';}
     else{
      const outcome=await this.push.alert(w.owner,w.origin,w.device_id,w,w.expires_at,()=>this.authorized(w),this.send,at,this.now);
      if(outcome==='accepted'){status='accepted';detail='Push service accepted';}
      else if(outcome==='expired'){status='failed';detail='Subscription expired';}
      else if(outcome==='unavailable'){status='skipped';detail='Authorization, device or delivery window unavailable';}
      else if(outcome==='rate-limited'||outcome==='provider-rate-limited'){
       const device=this.push.list(w.owner,w.origin).devices.find(d=>d.id===w.device_id);
       next=Math.max(this.now()+1000,device?.retryAt??this.now()+15000);
       // Only explicit rejection or local cooldown is retryable; ambiguous
       // network failures are not retried. Never deliver a stale alert.
       status=next+1000<w.expires_at&&w.attempts<4?'pending':'expired';detail=status==='pending'?'Waiting for push cooldown':'Delivery window or retry limit reached';
      }else{status='failed';detail='Push request failed; no automatic replay';}
     }
    }catch{/* Uncertain external outcome; preserve terminal unknown. */}
    this.db.prepare("UPDATE rr_level_alert_delivery SET status=?,detail=?,next_at=? WHERE event_id=? AND device_id=? AND status='sending'").run(status,detail,next,w.event_id,w.device_id);
   }));
  }finally{this.busy=false;}
 }
}
