import {randomUUID} from 'node:crypto';
import type {Db} from '../db/connection';
import {DeviceAuthStore} from './device-auth-store';
import {configuredDeviceSite} from '../middleware/device-auth';
import {readLiveAccessDigest} from './live-access';
import {liveProviderEnabled} from '../db/live-preferences';
import {decrypt} from '../utils/crypto';
import {projectXMarketSessions,liveStoredTokenCurrent,marketConnectionKey,type ProjectXMarketSnapshotLease} from './ProjectXMarketSessions';
type Grant={owner:string;source_id:string;credential_id:string;origin:string;generation:string;contracts_json:string};
type Source={username:string;access_token:string;token_expires_at:string};
type Contract={contractId:string;name:string};
type Entry={grant:Grant;ids:string[];lease:ProjectXMarketSnapshotLease;authorized:()=>boolean;ready:boolean;ended:boolean};
const MAX_CONTRACTS=6,RETRY_MS=60000;
export function validContinuityContracts(value:unknown):value is string[]{
 return Array.isArray(value)&&value.length<=MAX_CONTRACTS&&value.every(v=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v))&&new Set(value).size===value.length;
}
export class BackgroundMarketContinuity{
 private entries=new Map<string,Entry>();
 private retries=new Map<string,{generation:string;at:number}>();
 private busy=false;private stopped=false;
 constructor(private db:Db,private key:string,private sessions=projectXMarketSessions,private origin=()=>configuredDeviceSite()?.origin??null,
  private liveEnabled=()=>!!readLiveAccessDigest(),private decode=decrypt,private now=Date.now){
  new DeviceAuthStore(db);
  db.exec(`CREATE TABLE IF NOT EXISTS rr_market_continuity_grants(
   owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
   source_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
   credential_id TEXT NOT NULL REFERENCES device_auth_credentials(id) ON DELETE CASCADE,
   origin TEXT NOT NULL,generation TEXT NOT NULL,contracts_json TEXT NOT NULL,
   PRIMARY KEY(owner,source_id));`);
 }
 private source(owner:string,id:string):Source|undefined{
  return this.db.prepare("SELECT p.username,p.access_token,p.token_expires_at FROM projectx_connections p JOIN broker_connections b ON b.id=p.broker_connection_id WHERE b.id=? AND b.owner=? AND b.broker='projectx'").get(id,owner) as Source|undefined;
 }
 contracts(owner:string,id:string):Contract[]{
  if(!this.source(owner,id))return [];
  return this.db.prepare('SELECT contract_id AS contractId,name FROM projectx_market_contracts WHERE broker_connection_id=? AND last_active=1 ORDER BY name,contract_id LIMIT 1000').all(id) as Contract[];
 }
 private ids(g:Grant):string[]{try{const v=JSON.parse(g.contracts_json);return validContinuityContracts(v)?v:[];}catch{return [];}}
 private grant(owner:string,id:string):Grant|undefined{
  return this.db.prepare(`SELECT g.* FROM rr_market_continuity_grants g
   JOIN device_auth_credentials c ON c.id=g.credential_id AND c.owner=g.owner AND c.origin=g.origin
   JOIN broker_connections b ON b.id=g.source_id AND b.owner=g.owner AND b.broker='projectx'
   WHERE g.owner=? AND g.source_id=? AND g.origin=?`).get(owner,id,this.origin()) as Grant|undefined;
 }
 private current(g:Grant){return this.grant(g.owner,g.source_id)?.generation===g.generation;}
 private contractsAllowed(owner:string,id:string,ids:readonly string[]){
  return ids.every(contractId=>!!this.db.prepare('SELECT 1 FROM projectx_market_contracts WHERE broker_connection_id=? AND contract_id=? AND last_active=1').get(id,contractId));
 }
 set(owner:string,id:string,credentialId:string,origin:string,ids:unknown){
  if(!validContinuityContracts(ids)||origin!==this.origin()||!this.source(owner,id))return false;
  if(!ids.length){
   this.db.prepare('DELETE FROM rr_market_continuity_grants WHERE owner=? AND source_id=?').run(owner,id);
   this.sweep();return true;
  }
  if(!this.liveEnabled()||!liveProviderEnabled(this.db,id)||!this.contractsAllowed(owner,id,ids)||
   !this.db.prepare('SELECT 1 FROM device_auth_credentials WHERE id=? AND owner=? AND origin=?').get(credentialId,owner,origin))return false;
  const sorted=[...ids].sort(),prior=this.grant(owner,id);
  if(prior&&JSON.stringify(sorted)===prior.contracts_json)return true;
  this.db.prepare(`INSERT INTO rr_market_continuity_grants VALUES (?,?,?,?,?,?)
   ON CONFLICT(owner,source_id) DO UPDATE SET credential_id=excluded.credential_id,origin=excluded.origin,generation=excluded.generation,contracts_json=excluded.contracts_json`).run(owner,id,credentialId,origin,randomUUID(),JSON.stringify(sorted));
  this.sweep();return true;
 }
 private drop(id:string,e:Entry){
  if(this.entries.get(id)!==e)return;
  this.entries.delete(id);e.lease.release();
  this.retries.set(id,{generation:e.grant.generation,at:this.now()+RETRY_MS});
 }
 private sweep(){
  for(const [id,e] of this.entries){
   if(e.ended||!e.authorized()){
    // Do not fight another API client after the provider replaces this feed.
    if(e.lease.end()?.terminal?.code==='market-replaced')this.db.prepare('DELETE FROM rr_market_continuity_grants WHERE owner=? AND source_id=? AND generation=?').run(e.grant.owner,id,e.grant.generation);
    this.drop(id,e);
   }
  }
 }
 status(owner:string,id:string){
  const g=this.grant(owner,id),e=this.entries.get(id),retry=this.retries.get(id);
  const active=!!g&&!!e&&e.grant.generation===g.generation&&e.authorized()&&!e.ended;
  const state=!g?'disabled':active?(e!.ready?'listening':'connecting'):retry?.generation===g.generation&&retry.at>this.now()?'retry':'unavailable';
  return {connectionId:id,contracts:this.contracts(owner,id),selected:g?this.ids(g):[],state,maxContracts:MAX_CONTRACTS};
 }
 async poll(){
  if(this.busy||this.stopped)return;this.busy=true;
  try{
   this.sweep();
   const origin=this.origin(),grants=origin&&this.liveEnabled()?this.db.prepare(`SELECT g.* FROM rr_market_continuity_grants g
    JOIN device_auth_credentials c ON c.id=g.credential_id AND c.owner=g.owner AND c.origin=g.origin
    JOIN broker_connections b ON b.id=g.source_id AND b.owner=g.owner AND b.broker='projectx'
    WHERE g.origin=? ORDER BY g.source_id LIMIT 64`).all(origin) as Grant[]:[];
   const desired=new Set(grants.map(g=>g.source_id));
   for(const [id,retry] of this.retries)if(!desired.has(id)||retry.at<=this.now())this.retries.delete(id);
   for(const g of grants){
    const id=g.source_id,ids=this.ids(g),retry=this.retries.get(id);
    if(this.entries.has(id)||retry?.generation===g.generation&&retry.at>this.now()||!ids.length)continue;
    const row=this.source(g.owner,id);
    if(!row?.username?.trim()||!row.access_token||!liveProviderEnabled(this.db,id)||!liveStoredTokenCurrent(this.db,id,row.access_token)||!this.contractsAllowed(g.owner,id,ids)||this.sessions.cooldown(marketConnectionKey(row.username))>0)continue;
    const authorized=()=>!this.stopped&&this.liveEnabled()&&this.current(g)&&liveProviderEnabled(this.db,id)&&this.contractsAllowed(g.owner,id,ids)&&liveStoredTokenCurrent(this.db,id,row.access_token)&&this.source(g.owner,id)?.username===row.username;
    let entry:Entry|undefined,ended=false;
    try{
     const token=await this.decode(row.access_token,this.key);
     if(!authorized())continue;
     const lease=this.sessions.acquire({db:this.db,owner:g.owner,sourceId:id,username:row.username,encryptedToken:row.access_token,token},ids,authorized,n=>{if(n.kind==='ended'){ended=true;if(entry)entry.ended=true;}});
     if(!lease){this.retries.set(id,{generation:g.generation,at:this.now()+RETRY_MS});continue;}
     entry={grant:g,ids,lease,authorized,ready:false,ended};this.entries.set(id,entry);
     const owned=entry;
     void lease.ready.then(ok=>{if(this.entries.get(id)!==owned)return;if(ok&&authorized())owned.ready=true;else{owned.ended=true;this.sweep();}}).catch(()=>{owned.ended=true;this.sweep();});
    }catch{if(entry)this.drop(id,entry);else this.retries.set(id,{generation:g.generation,at:this.now()+RETRY_MS});}
   }
  }finally{this.busy=false;}
 }
 close(){this.stopped=true;for(const [id,e] of this.entries)this.drop(id,e);this.retries.clear();}
}
const runtimes=new WeakMap<Db,BackgroundMarketContinuity>();
export function backgroundMarketContinuity(db:Db,key:string){
 let runtime=runtimes.get(db);if(!runtime){runtime=new BackgroundMarketContinuity(db,key);runtimes.set(db,runtime);}return runtime;
}
