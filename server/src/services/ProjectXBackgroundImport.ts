import type {Db} from '../db/connection';
import {decrypt} from '../utils/crypto';
import {liveProviderEnabled} from '../db/live-preferences';
import {readLiveAccessDigest} from './live-access';
import {marketConnectionKey,expireLiveProviderToken,liveStoredTokenCurrent} from './ProjectXMarketSessions';
import {normalizeMonitorIds,normalizeStreamTrade} from './ProjectXUserMirror';
import {projectXUserSessions,SharedProjectXUserSessions} from './ProjectXUserSessions';
import {recordImportWake,recordImportGap,selectedJournalAccounts} from './ProjectXImportWake';
type Row={id:string;owner:string;username:string;access_token:string;token_expires_at:string;selected_accounts:string|null;copytrade_config:string|null;last_sync_time:string|null};
type Lease=NonNullable<ReturnType<SharedProjectXUserSessions['acquire']>>;
type Entry={lease:Lease;authorized:()=>boolean;listening:boolean;degraded:boolean};
const query=`SELECT b.id,b.owner,b.last_sync_time,p.username,p.access_token,p.token_expires_at,p.selected_accounts,p.copytrade_config
 FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id
 WHERE b.broker='projectx' AND p.auto_sync_enabled=1 AND p.auto_sync_events_enabled=1 AND p.api_key IS NOT NULL`;
const scope=(r:Row)=>normalizeMonitorIds(selectedJournalAccounts(r));
export class ProjectXBackgroundImport{
 private entries=new Map<string,Entry>();
 private retry=new Map<string,number>();
 private busy=false;
 private seen=new Set<string>();
 private stopped=false;
 constructor(private db:Db,private key:string,private sessions=projectXUserSessions,
  private liveEnabled=()=>!!readLiveAccessDigest(),private decode=decrypt,private now=Date.now){}
 private row(id:string){return this.db.prepare(query+' AND b.id=?').get(id) as Row|undefined;}
 private drop(id:string,entry:Entry){
  if(this.entries.get(id)!==entry)return;
  this.entries.delete(id);entry.lease.release();this.retry.set(id,this.now()+60000);
 }
 status(id:string):'listening'|'connecting'|'fallback'{
  const e=this.entries.get(id);
  if(!e||!e.authorized()||e.degraded)return 'fallback';
  return e.listening&&e.lease.current()?'listening':e.listening?'fallback':'connecting';
 }
 healthy(id:string){return this.status(id)==='listening';}
 async poll(){
  if(this.busy||this.stopped)return;this.busy=true;
  try{
   const now=this.now();
   const rows=this.db.prepare(query+' ORDER BY b.id LIMIT 64').all() as Row[];
   const desired=new Set(rows.map(r=>r.id));
   for(const id of this.seen)if(!desired.has(id))this.seen.delete(id);
   // Record the pre-restart coverage boundary before a fallback import
   // can advance last_sync_time, even if the stored token is expired.
   for(const r of rows)if(!this.seen.has(r.id)){recordImportGap(this.db,r.id,Date.parse(r.last_sync_time??''),now);this.seen.add(r.id);}
   for(const [id,e] of this.entries)if(!desired.has(id)||!e.authorized()||e.listening&&!e.lease.current()){
    if(desired.has(id)&&e.listening)recordImportGap(this.db,id,Date.parse(this.row(id)?.last_sync_time??''),now);
    this.drop(id,e);
   }
   for(const [id,at] of this.retry)if(!desired.has(id)||at<=now)this.retry.delete(id);
   for(const r of rows){
    const accounts=scope(r);
    if(this.entries.has(r.id)||this.retry.has(r.id)||!accounts?.length||!r.username?.trim()||!r.access_token||!this.liveEnabled()||!liveProviderEnabled(this.db,r.id)||!liveStoredTokenCurrent(this.db,r.id,r.access_token))continue;
    const identity=marketConnectionKey(r.username),version=r.access_token,scopeKey=JSON.stringify(accounts);
    const providerAuthorized=()=>{
     const current=this.db.prepare("SELECT b.owner,p.username FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id WHERE b.id=? AND b.broker='projectx'").get(r.id) as {owner:string;username:string}|undefined;
     return !!current&&current.owner===r.owner&&typeof current.username==='string'&&marketConnectionKey(current.username)===identity&&this.liveEnabled()&&liveProviderEnabled(this.db,r.id)&&liveStoredTokenCurrent(this.db,r.id,version);
    };
    const authorized=()=>{const current=this.row(r.id);return !!current&&current.owner===r.owner&&JSON.stringify(scope(current))===scopeKey&&providerAuthorized();};
    let entry:Entry|undefined;
    try{
     const token=await this.decode(version,this.key);
     if(this.stopped||!authorized())continue;
     const lease=this.sessions.acquire({key:identity,owner:r.owner,sourceId:r.id,version,token,accounts,providerAuthorized,
      observe:(target,args)=>recordImportWake(this.db,r.owner,r.id,version,accounts,target,args,this.now())},authorized,(target,args)=>{
       if(target==='GatewayLogout'){expireLiveProviderToken(this.db,r.id,version);return;}
       if(target!=='GatewayUserTrade'||!entry)return;
       // The shared interactive stream can cover a superset of import accounts.
       // A valid trade in another account is not a journal coverage failure.
       const raw=Array.isArray(args)&&args.length===1?args[0]:null;
       if(raw&&typeof raw==='object'&&Number.isSafeInteger(raw.accountId)&&!accounts.includes(raw.accountId))return;
       if(!normalizeStreamTrade(args,new Set(accounts))&&!entry.degraded){
        entry.degraded=true;recordImportGap(this.db,r.id,Date.parse(this.row(r.id)?.last_sync_time??''),this.now());
       }
      },true);
     if(!lease){this.retry.set(r.id,this.now()+60000);continue;}
     entry={lease,authorized,listening:false,degraded:false};this.entries.set(r.id,entry);
     const owned=entry;
     void lease.ready.then(()=>{
      if(this.entries.get(r.id)!==owned)return;
      if(!authorized()||!lease.current()){this.drop(r.id,owned);return;}
      // Catch up after every connection/restart before reducing polling.
      if(!this.stopped)recordImportGap(this.db,r.id,Date.parse(r.last_sync_time??''),this.now());
      owned.listening=true;
     }).catch(()=>this.drop(r.id,owned));
    }catch{if(entry)this.drop(r.id,entry);else this.retry.set(r.id,this.now()+60000);}
   }
  }finally{this.busy=false;}
 }
 close(){this.stopped=true;for(const [id,e] of this.entries)this.drop(id,e);this.retry.clear();this.seen.clear();}
}
let runtime:ProjectXBackgroundImport|undefined;
export function backgroundProjectXImports(db:Db,key:string){return runtime??=new ProjectXBackgroundImport(db,key);}
