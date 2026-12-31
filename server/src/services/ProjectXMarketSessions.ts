import {createHash} from 'node:crypto';
import type {Db} from '../db/connection';
import {liveProviderEnabled} from '../db/live-preferences';
import {validMirrorTokenExpiry} from './ProjectXAccountMirror';
import {createProjectXMarketAdapter,type ProjectXMarketEnd} from './ProjectXSharedMarketAdapter';
import {ProjectXDayChanges} from './ProjectXDayChanges';
import {SharedMarketHub,type MarketAdapter,type MarketLease,type MarketSnapshotLease,type MarketNotice,type MarketScope} from './shared-market-hub';

export function marketConnectionKey(username:string){return createHash('sha256').update(username.trim().toLowerCase()).digest('hex');}
export function expireLiveProviderToken(db:Db,id:string,encryptedToken:string){
 db.prepare('UPDATE projectx_connections SET token_expires_at=? WHERE broker_connection_id=? AND access_token=?').run(new Date(0).toISOString(),id,encryptedToken);
}
export function liveStoredTokenState(db:Db,id:string,encryptedToken:string){
 const row=db.prepare('SELECT access_token,token_expires_at FROM projectx_connections WHERE broker_connection_id=?').get(id) as {access_token:string;token_expires_at:string}|undefined;
 if(!row?.access_token||!validMirrorTokenExpiry(row.token_expires_at))return 'expired';
 return row.access_token===encryptedToken?'current':'renewed';
}
export const liveStoredTokenCurrent=(db:Db,id:string,encryptedToken:string)=>liveStoredTokenState(db,id,encryptedToken)==='current';
type SessionInput={db:Db;owner:string;sourceId:string;username:string;encryptedToken:string;token:string};
type Session={scope:MarketScope;version:string;db:Db;adapter:MarketAdapter;refs:number;end:ProjectXMarketEnd|null};
export type ProjectXMarketLease=MarketLease & {end:()=>ProjectXMarketEnd|null};
export type ProjectXMarketSnapshotLease=ProjectXMarketLease & Pick<MarketSnapshotLease,'snapshot'|'latest'|'activity'|'fail'>;
type AdapterFactory=typeof createProjectXMarketAdapter;
// Shared by browser and future background consumers. No HTTP request, cookie
// or browser lifetime in the provider session. Consumer-specific permission
// checks remain in leases; this registry never grants trading authorization.
export class ProjectXMarketSessions{
 private sessions=new Map<string,Session>();
 private cooldowns=new Map<string,number>();
 private days=new WeakMap<Db,ProjectXDayChanges>();
 constructor(private hub=new SharedMarketHub(),private factory:AdapterFactory=createProjectXMarketAdapter,private now=Date.now){}
 dayChanges(db:Db){
  let days=this.days.get(db);
  if(!days)this.days.set(db,days=new ProjectXDayChanges(db));
  return days;
 }
 // Every price passes here once, however many charts and alerts listen.
 private observed(adapter:MarketAdapter,db:Db,sourceId:string):MarketAdapter{
  const days=this.dayChanges(db);
  return {...adapter,open:(scope,signal,emit)=>adapter.open(scope,signal,event=>{
   try{days.observe(sourceId,event);}catch{/* display only: prices must keep flowing */}
   emit(event);
  })};
 }
 cooldown(key:string){return Math.max(0,(this.cooldowns.get(key)??0)-this.now());}
 private backoff(key:string,ms:number){
  for(const [id,until] of this.cooldowns)if(until<=this.now())this.cooldowns.delete(id);
  this.cooldowns.set(key,Math.max(this.cooldowns.get(key)??0,this.now()+Math.max(60000,Math.min(86400000,Number.isFinite(ms)?ms:60000))));
 }
 acquire(input:SessionInput,ids:readonly string[],consumerAuthorized:()=>boolean,notice:(n:MarketNotice)=>void):ProjectXMarketSnapshotLease|null{
  const {db,owner,sourceId,username,encryptedToken,token}=input;
  if(!username.trim()||!encryptedToken||!token)return null;
  const key=marketConnectionKey(username);
  const providerAuthorized=()=>{
   const row=db.prepare("SELECT p.username FROM projectx_connections p JOIN broker_connections b ON b.id=p.broker_connection_id WHERE b.id=? AND b.owner=? AND b.broker='projectx'").get(sourceId,owner) as {username:string}|undefined;
   return !!row&&typeof row.username==='string'&&marketConnectionKey(row.username)===key&&liveProviderEnabled(db,sourceId)&&liveStoredTokenCurrent(db,sourceId,encryptedToken);
  };
  if(this.cooldown(key)>0||!providerAuthorized()||!consumerAuthorized())return null;
  let s=this.sessions.get(key);
  if(s&&(s.db!==db||s.scope.owner!==owner||s.scope.sourceId!==sourceId||s.version!==encryptedToken||s.end))return null;
  if(!s){
   if(this.sessions.size>=64)return null;
   const scope={owner,provider:'projectx',identity:key,sourceId};
   const entry:Session={scope,version:encryptedToken,db,refs:0,end:null,adapter:this.observed(this.factory({scope,token,authorized:providerAuthorized,onEnd:end=>{
    entry.end=end;
    if(end.terminal?.code==='session-revoked')expireLiveProviderToken(db,sourceId,encryptedToken);
    if(end.terminal?.code==='rate-limited')this.backoff(key,end.terminal.retryAfterMs??60000);
   }}),db,sourceId)};
   s=entry;this.sessions.set(key,s);
  }
  const entry=s;
  const lease=this.hub.subscribe(entry.scope,entry.adapter,ids,consumerAuthorized,notice);
  if(!lease){if(!entry.refs&&this.sessions.get(key)===entry)this.sessions.delete(key);return null;}
  entry.refs++;
  let released=false;
  const release=()=>{if(released)return;released=true;lease.release();entry.refs--;if(!entry.refs&&this.sessions.get(key)===entry)this.sessions.delete(key);};
  return {ready:lease.ready.then(ok=>{if(!ok)release();return ok;}),release,snapshot:(id,windowMinutes,selectedMinutes)=>released?null:lease.snapshot(id,windowMinutes,selectedMinutes),latest:id=>released?null:lease.latest(id),activity:id=>released?null:lease.activity(id),fail:reason=>{if(!released)lease.fail(reason);},end:()=>entry.end};
 }
 snapshot(input:Omit<SessionInput,'token'>,id:string){
  const s=this.sessions.get(marketConnectionKey(input.username));
  if(!s||s.end||s.db!==input.db||s.scope.owner!==input.owner||s.scope.sourceId!==input.sourceId||s.version!==input.encryptedToken)return null;
  return this.hub.snapshotFor(s.scope,id);
 }
 sweep(){this.hub.sweep();}
 close(){this.hub.close();this.sessions.clear();}
}
export const projectXMarketSessions=new ProjectXMarketSessions();
