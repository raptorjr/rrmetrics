import {randomUUID} from 'node:crypto';
import type {Db} from '../db/connection';
import {DeviceAuthStore} from './device-auth-store';
import type {LevelAlertStore,AlertEvent,CandleCheck} from './level-alert-store';
import type {MarketNotice,MarketLease} from './shared-market-hub';

export type MonitorGrant={owner:string;provider:string;source_id:string;credential_id:string;origin:string;generation:string;created_at:number};
// The grant is a read-only, explicitly enabled background permission, not a
// browser session or trading authorization. Revoking its enrolling credential
// deletes it through the foreign key. A changed trusted origin invalidates it.
export class MonitorGrantStore{
 constructor(private db:Db){
  new DeviceAuthStore(db);
  db.exec(`CREATE TABLE IF NOT EXISTS rr_level_monitor_grants(
   owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
   provider TEXT NOT NULL,source_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
   credential_id TEXT NOT NULL REFERENCES device_auth_credentials(id) ON DELETE CASCADE,
   origin TEXT NOT NULL,generation TEXT NOT NULL,created_at INTEGER NOT NULL,
   PRIMARY KEY(owner,provider,source_id));`);
 }
 enable(owner:string,provider:string,sourceId:string,credentialId:string,origin:string,now=Date.now()):boolean{
  return this.db.transaction(()=>{
   if(!this.db.prepare("SELECT 1 FROM broker_connections WHERE id=? AND owner=? AND broker=?").get(sourceId,owner,provider)||
      !this.db.prepare("SELECT 1 FROM device_auth_credentials WHERE id=? AND owner=? AND origin=?").get(credentialId,owner,origin))return false;
   this.db.prepare(`INSERT INTO rr_level_monitor_grants VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(owner,provider,source_id) DO UPDATE SET credential_id=excluded.credential_id,origin=excluded.origin,generation=excluded.generation,created_at=excluded.created_at`).run(owner,provider,sourceId,credentialId,origin,randomUUID(),now);
   return true;
  })();
 }
 disable(owner:string,provider:string,sourceId:string):boolean{
  return this.db.prepare('DELETE FROM rr_level_monitor_grants WHERE owner=? AND provider=? AND source_id=?').run(owner,provider,sourceId).changes===1;
 }
 revokeGrant(g:MonitorGrant):boolean{
  return this.db.prepare('DELETE FROM rr_level_monitor_grants WHERE owner=? AND provider=? AND source_id=? AND generation=?').run(g.owner,g.provider,g.source_id,g.generation).changes===1;
 }
 list(origin:string):MonitorGrant[]{
  return this.db.prepare(`SELECT g.* FROM rr_level_monitor_grants g
   JOIN device_auth_credentials c ON c.id=g.credential_id AND c.owner=g.owner AND c.origin=g.origin
   JOIN broker_connections b ON b.id=g.source_id AND b.owner=g.owner AND b.broker=g.provider
   WHERE g.origin=? ORDER BY g.created_at LIMIT 64`).all(origin) as MonitorGrant[];
 }
 current(g:Pick<MonitorGrant,'owner'|'provider'|'source_id'|'origin'|'generation'>,origin:string|null):boolean{
  if(origin!==g.origin)return false;
  return !!this.db.prepare(`SELECT 1 FROM rr_level_monitor_grants g
   JOIN device_auth_credentials c ON c.id=g.credential_id AND c.owner=g.owner AND c.origin=g.origin
   JOIN broker_connections b ON b.id=g.source_id AND b.owner=g.owner AND b.broker=g.provider
   WHERE g.owner=? AND g.provider=? AND g.source_id=? AND g.generation=? AND g.origin=?`).get(g.owner,g.provider,g.source_id,g.generation,origin);
 }
}
// Provider-specific source resolution checks entitlement, current token and
// exact contract validity. No provider login or order API belongs here.
export type MonitorLease=MarketLease & {replaced?:()=>boolean};
export interface MonitorSource{
 version:string;
 contracts:readonly string[];
 authorized:()=>boolean;
 acquire:(ids:readonly string[],authorized:()=>boolean,notice:(n:MarketNotice)=>void)=>MonitorLease|null;
}
export type MonitorResolver=(grant:MonitorGrant,desired:readonly string[])=>Promise<MonitorSource|null>;
// Reads one finished candle from the provider: read-only, no orders.
export type CandleReader=(grant:MonitorGrant,contractId:string,start:number,end:number)=>Promise<{open:number;close:number}|null>;
// The provider needs a moment to finish a candle; one later retry if it was
// not there yet. At most a few reads at a time.
const CHECK_AFTER=[5000,20000],CHECK_LIMIT=4,CHECK_FRESH=120000;
type PendingCheck={grant:MonitorGrant;checks:CandleCheck[];attempt:number;due:number;running:boolean};
type Running={grant:MonitorGrant;version:string;ids:string[];lease:MonitorLease;ended:boolean;ready:boolean;lastTradeAt:number|null;authorized:()=>boolean;};

export class BackgroundAlertMonitor{
 private running=new Map<string,Running>();
 private retries=new Map<string,{generation:string;at:number}>();
 private polling=false;
 private closed=false;
 constructor(private grants:MonitorGrantStore,private alerts:LevelAlertStore,private origin:()=>string|null,
  private resolve:MonitorResolver,private now=Date.now,private retryMs=60000,private onCrossing?:(grant:MonitorGrant,event:AlertEvent)=>void,private readCandle?:CandleReader){}
 private pending=new Map<string,PendingCheck>();
 status(g:MonitorGrant){
  const key=this.key(g),r=this.running.get(key),retry=this.retries.get(key);
  if(r&&r.grant.generation===g.generation&&r.authorized()&&!r.ended)return {monitorState:r.ready?'listening':'connecting',lastTradeAt:r.lastTradeAt,subscribedContracts:r.ready?[...r.ids]:[]};
  if(retry?.generation===g.generation&&retry.at>this.now())return {monitorState:'retry',lastTradeAt:null,subscribedContracts:[]};
  const armed=this.alerts.list(g.owner).some(a=>a.status==='armed'&&a.provider===g.provider&&a.source_id===g.source_id);
  return {monitorState:armed?'unavailable':'idle',lastTradeAt:null,subscribedContracts:[]};
 }
 private key(g:MonitorGrant){return JSON.stringify([g.owner,g.provider,g.source_id]);}
 private reset(g:MonitorGrant,ids:readonly string[]){
  for(const contractId of ids)this.alerts.breakContinuity(g.owner,{provider:g.provider,sourceId:g.source_id,contractId});
 }
 private stop(key:string,r:Running){
  this.running.delete(key);r.lease.release();this.reset(r.grant,r.ids);
 }
 private retry(g:MonitorGrant){this.retries.set(this.key(g),{generation:g.generation,at:this.now()+this.retryMs});}
 async poll(){
  if(this.polling||this.closed)return;
  this.polling=true;
  try{
   const origin=this.origin(),grants=origin?this.grants.list(origin):[],keys=new Set(grants.map(g=>this.key(g)));
   for(const key of this.retries.keys())if(!keys.has(key))this.retries.delete(key);
   for(const [key,r] of this.running){
    if(!keys.has(key)||!r.authorized()||r.ended){
     if(r.lease.replaced?.())this.grants.revokeGrant(r.grant);
     this.stop(key,r);
     if(keys.has(key))this.retry(r.grant);
    }
   }
   for(const grant of grants){
    if(this.closed||!this.grants.current(grant,this.origin()))continue;
    const key=this.key(grant),retry=this.retries.get(key);
    if(retry?.generation===grant.generation&&retry.at>this.now())continue;
    const desired=[...new Set(this.alerts.list(grant.owner).filter(a=>a.status==='armed'&&a.provider===grant.provider&&a.source_id===grant.source_id).map(a=>a.contract_id))].sort();
    const previous=this.running.get(key);
    if(!desired.length){if(previous)this.stop(key,previous);continue;}
    // Existing valid lease with unchanged rules needs no resolver or
    // asynchronous crypto on every scheduler poll.
    if(previous&&previous.grant.generation===grant.generation&&previous.authorized()&&
      JSON.stringify(previous.ids)===JSON.stringify(desired))continue;
    if(previous)this.stop(key,previous);
    try{
     const source=await this.resolve(grant,desired);
     if(this.closed||!this.grants.current(grant,this.origin()))continue;
     if(!source||!source.authorized()){this.retry(grant);continue;}
     const ids=[...new Set(source.contracts)].sort();
     // Do not silently monitor a subset or substitute another delivery.
     if(!ids.length||JSON.stringify(ids)!==JSON.stringify(desired)){this.retry(grant);continue;}
     this.reset(grant,ids);
     let ended=false,entry:Running|undefined;
     const authorized=()=>!this.closed&&!ended&&this.grants.current(grant,this.origin())&&source.authorized();
     const lease=source.acquire(ids,authorized,n=>{
      if(n.kind==='ended'){ended=true;if(entry)entry.ended=true;this.reset(grant,ids);return;}
      if(!authorized())return;
      if(n.market.provider!==grant.provider||n.market.sourceId!==grant.source_id||!ids.includes(n.market.contractId))return;
      if(n.kind==='gap')this.alerts.breakContinuity(grant.owner,n.market);
      else {
       const now=this.now();
       // A replayed/late trade must not establish a crossing in a real-time
       // scanner. Retain only the contiguous fresh suffix, clearing any
       // previous baseline across a stale or implausibly future timestamp.
       let start=0;
       for(let i=0;i<n.trades.length;i++)if(n.trades[i].ms<now-120000||n.trades[i].ms>now+30000)start=i+1;
       if(start)this.alerts.breakContinuity(grant.owner,n.market);
       const fresh=n.trades.slice(start);
       if(!fresh.length)return;
       try{
        this.alerts.recordTrades(grant.owner,n.market,fresh,now,event=>this.onCrossing?.(grant,event));
        if(entry)entry.lastTradeAt=fresh[fresh.length-1].ms;
       }catch{
        // Do not let hub callback isolation silently remove this consumer
        // while its status remains listening. Reconcile with bounded retry.
        ended=true;if(entry)entry.ended=true;this.reset(grant,ids);
       }
      }
     });
     if(!lease){this.retry(grant);continue;}
     entry={grant,version:source.version,ids,lease,ended,ready:false,lastTradeAt:null,authorized};this.running.set(key,entry);
     // Do not hold the scheduler behind multiple provider acknowledgement
     // timeouts. The lease owns its opening lifecycle and can be cancelled.
     void lease.ready.then(ok=>{if(this.running.get(key)!==entry)return;if(!ok){entry!.ended=true;this.reset(grant,ids);}else entry!.ready=true;}).catch(()=>{if(this.running.get(key)===entry)entry!.ended=true;});
    }catch{this.reset(grant,desired);this.retry(grant);}
   }
   this.candles();
  }finally{this.polling=false;}
 }
 // Close alerts: close candles of quiet markets, then check uncertain
 // candles with the provider. Only for markets that are being watched.
 private candles(){
  const now=this.now();
  for(const r of this.running.values()){
   if(!r.ready||r.ended||!r.authorized())continue;
   for(const contractId of r.ids){
    try{this.alerts.closeCandles(r.grant.owner,{provider:r.grant.provider,sourceId:r.grant.source_id,contractId},now,event=>this.onCrossing?.(r.grant,event));}
    catch{r.ended=true;this.reset(r.grant,r.ids);break;}
   }
  }
  for(const check of this.alerts.takeCandleChecks()){
   const r=[...this.running.values()].find(r=>r.grant.owner===check.owner&&r.grant.provider===check.market.provider&&r.grant.source_id===check.market.sourceId&&r.ids.includes(check.market.contractId));
   if(!r||!this.readCandle)continue;
   const key=JSON.stringify([check.owner,check.market.provider,check.market.sourceId,check.market.contractId,check.start,check.end]);
   const p=this.pending.get(key);
   if(p)p.checks.push(check);
   else this.pending.set(key,{grant:r.grant,checks:[check],attempt:0,due:check.end+CHECK_AFTER[0],running:false});
  }
  let running=[...this.pending.values()].filter(p=>p.running).length;
  for(const [key,p] of this.pending){
   const end=p.checks[0].end;
   if(now-end>CHECK_FRESH||!this.grants.current(p.grant,this.origin())){if(!p.running)this.pending.delete(key);continue;}
   if(p.running||p.due>now||running>=CHECK_LIMIT)continue;
   p.running=true;running++;
   const {market,start}=p.checks[0];
   void this.readCandle!(p.grant,market.contractId,start,end).catch(()=>null).then(bar=>{
    if(this.closed||this.pending.get(key)!==p)return;
    p.running=false;
    if(!bar){
     if(++p.attempt<CHECK_AFTER.length)p.due=end+CHECK_AFTER[p.attempt];
     else this.pending.delete(key);
     return;
    }
    this.pending.delete(key);
    if(!this.grants.current(p.grant,this.origin()))return;
    for(const check of p.checks){
     try{this.alerts.resolveCandleCheck(check,bar,this.now(),event=>this.onCrossing?.(p.grant,event));}
     catch{/* the rule changed meanwhile; nothing to send */}
    }
   });
  }
 }
 close(){this.closed=true;for(const [key,r] of this.running)this.stop(key,r);this.retries.clear();this.pending.clear();}
}
