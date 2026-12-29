// Inactivity alerts: funded prop accounts are closed when they go too long
// without a trade (Topstep's XFA: 30 days). Provider-neutral: the clock is the
// newest journal trade under RR's account key, the rule is the user's own
// numbers. A provider that lists its active accounts (TopstepX) reports it,
// so a lost account goes quiet. Read-only: no provider call is made here.
import {createRequire} from 'node:module';
import type {Db} from '../db/connection';
import {configuredDeviceSite} from '../middleware/device-auth';
import {readDisplayPreferences} from '../db/display-preferences';
import {ensureInactivityTable} from '../db/account-inactivity';
import {movedTradeTargets} from './TradeZellaMove';
import {PushStore} from './web-push';
const require=createRequire(import.meta.url);
const {getTradeAccountKey}=require('../../../client/utils/accountIdentity.js') as {getTradeAccountKey:(trade:Record<string,unknown>)=>string};

export const DEFAULT_LIMIT_DAYS=30,DEFAULT_WARN_DAYS=7;
// Days left show a few days before the first warning.
export const SHOW_BEFORE_WARNING_DAYS=3;
const DAY=86400000,HOUR=3600000,CHECK_EVERY_MS=15*60000;
export type InactivityState='off'|'closed'|'unknown'|'ok'|'soon'|'warn'|'last'|'passed';
export type InactivitySetting={enabled:boolean;limitDays:number;warnDays:number};
export type InactivityAccount={key:string;name:string;provider:string;funded:boolean;lastTradeAt:string|null;active:boolean|null;
 enabled:boolean;limitDays:number;warnDays:number;custom:boolean;state:InactivityState;daysLeft:number|null;deadline:string|null};
type Row={account_key:string;enabled:number|null;limit_days:number|null;warn_days:number|null;provider_active:number|null;warned:string|null};

// Where an account stands. Calendar days, the stricter reading of "30 days".
export function inactivityStatus(lastTradeMs:number|null,s:InactivitySetting,active:boolean|null,now:number):{state:InactivityState;daysLeft:number|null;deadline:number|null}{
 if(!s.enabled)return {state:'off',daysLeft:null,deadline:null};
 if(active===false)return {state:'closed',daysLeft:null,deadline:null};
 if(lastTradeMs===null||!Number.isFinite(lastTradeMs))return {state:'unknown',daysLeft:null,deadline:null};
 const deadline=lastTradeMs+s.limitDays*DAY;
 if(now>=deadline)return {state:'passed',daysLeft:0,deadline};
 const daysLeft=Math.ceil((deadline-now)/DAY);
 const state=daysLeft<=1?'last':daysLeft<=s.warnDays?'warn':daysLeft<=s.warnDays+SHOW_BEFORE_WARNING_DAYS?'soon':'ok';
 return {state,daysLeft,deadline};
}
// Which message is due, if any: the first warning once, the last day once.
// Each deadline has its own marks, so a new trade starts afresh.
export function dueWarning(status:{state:InactivityState;deadline:number|null},warned:string|null):'warn'|'last'|null{
 if(status.deadline===null)return null;
 const mark=String(status.deadline);
 if(status.state==='last')return warned===mark+':last'?null:'last';
 if(status.state==='warn')return warned?.startsWith(mark+':')?null:'warn';
 return null;
}
// No pushes at night in the user's own time zone, unless the deadline is close.
export function deliveryHour(now:number,timeZone:string|null|undefined,deadline:number){
 if(deadline-now<12*HOUR)return true;
 let hour:number;
 try{hour=Number(new Intl.DateTimeFormat('en-GB',{hour:'2-digit',hourCycle:'h23',timeZone:timeZone||'UTC'}).format(now));}
 catch{hour=new Date(now).getUTCHours();}
 return hour>=9&&hour<21;
}
const intIn=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
export function validInactivityChange(v:unknown):{key:string;enabled:boolean;limitDays:number;warnDays:number}|null{
 if(!v||typeof v!=='object'||Array.isArray(v))return null;
 const x=v as Record<string,unknown>;
 if(typeof x.key!=='string'||!x.key||x.key.length>300||typeof x.enabled!=='boolean'||!intIn(x.limitDays,1,365)||!intIn(x.warnDays,1,60))return null;
 if((x.warnDays as number)>=(x.limitDays as number))return null;
 return {key:x.key,enabled:x.enabled,limitDays:x.limitDays as number,warnDays:x.warnDays as number};
}

const parse=<T>(value:unknown,fallback:T):T=>{try{return JSON.parse(String(value))??fallback;}catch{return fallback;}};
// Every journal account with its newest trade, under the account selector's key.
function journalAccounts(db:Db,owner:string){
 const moved=movedTradeTargets(db,owner),accounts=new Map<string,{key:string;name:string;provider:string;last:number|null;funded:boolean}>();
 const rows=db.prepare(`SELECT t.id,t.tradovate_source,t.projectx_trade_id,t.projectx_source,t.csv_test_account_id,t.broker_connection_id,t.account,
  MAX(t.exit_time,t.enter_time) AS at,bc.broker FROM trades t LEFT JOIN broker_connections bc ON bc.id=t.broker_connection_id WHERE t.user_id=?`).all(owner) as any[];
 for(const r of rows){
  const target=moved.get(r.id);
  const key=target?.key??getTradeAccountKey({_id:r.id,tradovateSource:r.tradovate_source,projectxTradeId:r.projectx_trade_id,projectxSource:r.projectx_source,csvTestAccountId:r.csv_test_account_id,brokerConnectionId:r.broker_connection_id,account:r.account});
  const at=Date.parse(r.at),old=accounts.get(key);
  if(!old)accounts.set(key,{key,name:target?.name??r.account??'Manual',provider:target?.provider??r.broker??r.tradovate_source??'manual',last:Number.isFinite(at)?at:null,funded:false});
  else if(Number.isFinite(at)&&(old.last===null||at>old.last))old.last=at;
 }
 // CSV accounts have their own names.
 for(const a of db.prepare('SELECT id,name,provider_key FROM csv_generic_accounts WHERE user_id=?').all(owner) as any[]){
  const known=accounts.get('generic-csv::'+a.id);
  if(known){known.name=a.name;known.provider=a.provider_key;}
 }
 // TopstepX accounts: the friendly name, XFA type and accounts without trades yet.
 for(const c of db.prepare(`SELECT bc.id,pc.account_settings FROM broker_connections bc JOIN projectx_connections pc ON pc.broker_connection_id=bc.id
  WHERE bc.owner=? AND bc.broker='projectx'`).all(owner) as any[]){
  for(const [id,s] of Object.entries(parse<Record<string,any>>(c.account_settings,{}))){
   const key=`projectx::${c.id}::${id}`,name=s?.displayName?.trim()||s?.accountName||'Topstep account '+id,first=Date.parse(s?.firstSeenAt??'');
   const known=accounts.get(key);
   if(known){known.name=name;known.provider='projectx';known.funded=s?.type==='xfa';}
   // Only an account seen after setup has a known start; until then no clock.
   else if(s?.type==='xfa')accounts.set(key,{key,name,provider:'projectx',last:Number.isFinite(first)?first:null,funded:true});
  }
 }
 return accounts;
}

export function inactivityAccounts(db:Db,owner:string,now=Date.now()):InactivityAccount[]{
 ensureInactivityTable(db);
 const rows=new Map((db.prepare('SELECT * FROM rr_account_inactivity WHERE owner=?').all(owner) as Row[]).map(r=>[r.account_key,r]));
 const result:InactivityAccount[]=[];
 for(const a of journalAccounts(db,owner).values()){
  if(a.key.startsWith('replay::'))continue;
  const r=rows.get(a.key),setting={enabled:r?.enabled==null?a.funded:r.enabled===1,limitDays:r?.limit_days??DEFAULT_LIMIT_DAYS,warnDays:r?.warn_days??DEFAULT_WARN_DAYS};
  const active=r?.provider_active==null?null:r.provider_active===1,status=inactivityStatus(a.last,setting,active,now);
  result.push({key:a.key,name:a.name,provider:a.provider,funded:a.funded,lastTradeAt:a.last===null?null:new Date(a.last).toISOString(),active,
   ...setting,custom:!!r&&(r.enabled!==null||r.limit_days!==null||r.warn_days!==null),state:status.state,daysLeft:status.daysLeft,deadline:status.deadline===null?null:new Date(status.deadline).toISOString()});
 }
 return result.sort((x,y)=>x.name.localeCompare(y.name)||x.key.localeCompare(y.key));
}

export function saveInactivitySetting(db:Db,owner:string,change:{key:string;enabled:boolean;limitDays:number;warnDays:number}){
 ensureInactivityTable(db);
 if(!journalAccounts(db,owner).has(change.key))return false;
 db.prepare(`INSERT INTO rr_account_inactivity(owner,account_key,enabled,limit_days,warn_days) VALUES(?,?,?,?,?)
  ON CONFLICT(owner,account_key) DO UPDATE SET enabled=excluded.enabled,limit_days=excluded.limit_days,warn_days=excluded.warn_days`)
  .run(owner,change.key,change.enabled?1:0,change.limitDays,change.warnDays);
 return true;
}

// TopstepX lists only active accounts. Called with each list RR already reads.
export function recordProviderActiveAccounts(db:Db,owner:string,connectionId:string,known:Iterable<string|number>,active:Iterable<number>,now=Date.now()){
 try{
  ensureInactivityTable(db);
  const on=new Set([...active].map(String)),at=new Date(now).toISOString();
  // An empty answer is more likely a provider hiccup than every account lost.
  if(!on.size)return;
  const save=db.prepare(`INSERT INTO rr_account_inactivity(owner,account_key,provider_active,active_checked_at) VALUES(?,?,?,?)
   ON CONFLICT(owner,account_key) DO UPDATE SET provider_active=excluded.provider_active,active_checked_at=excluded.active_checked_at`);
  db.transaction(()=>{for(const id of new Set([...[...known].map(String),...on]))save.run(owner,`projectx::${connectionId}::${id}`,on.has(id)?1:0,at);})();
 }catch{console.error('[Inactivity] Could not record active accounts.');}
}

const message=(a:InactivityAccount,kind:'warn'|'last')=>({
 title:kind==='last'?`${a.name}: trade today`:`${a.name}: ${a.daysLeft} days left to trade`,
 body:kind==='last'?`No trade for ${a.limitDays-1} days. Trade on this account before the inactivity limit or it may be closed.`
  :`No trade for ${a.limitDays-(a.daysLeft??0)} days. Trade on this account within ${a.daysLeft} days to keep it.`});

export class InactivityAlerts{
 readonly push:Pick<PushStore,'list'|'message'>;
 private timer:ReturnType<typeof setInterval>|null=null;
 private busy=false;
 constructor(private db:Db,encryptionKey:string,private origin=()=>configuredDeviceSite()?.origin??null,private now=Date.now,private send:typeof fetch=fetch,push?:Pick<PushStore,'list'|'message'>,private pause=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms))){
  ensureInactivityTable(db);this.push=push??new PushStore(db,encryptionKey);
 }
 async check(){
  if(this.busy)return;this.busy=true;
  try{
   const origin=this.origin();if(!origin)return;
   for(const owner of this.db.prepare('SELECT id FROM profiles').pluck().all() as string[]){
    const devices=this.push.list(owner,origin).devices.filter(d=>d.enabled);
    if(!devices.length)continue;
    let zone:string|null=null;try{zone=readDisplayPreferences(this.db,owner)?.timeZone??null;}catch{/* UTC */}
    for(const a of inactivityAccounts(this.db,owner,this.now())){
     const deadline=a.deadline===null?null:Date.parse(a.deadline);
     const warned=(this.db.prepare('SELECT warned FROM rr_account_inactivity WHERE owner=? AND account_key=?').pluck().get(owner,a.key) as string|null|undefined)??null;
     const due=dueWarning({state:a.state,deadline},warned);
     if(!due||deadline===null||!deliveryHour(this.now(),zone,deadline))continue;
     const text={...message(a,due),tag:'rr-inactivity-'+a.key};
     let sent=false;
     for(const d of devices){
      const outcome=await this.push.message(owner,origin,d.id,text,Math.max(60,Math.floor((deadline-this.now())/1000)),()=>this.origin()===origin,this.send,this.now()).catch(()=>'failed');
      if(outcome==='accepted')sent=true;
     }
     // Messages to one device need a short pause between them.
     if(sent)await this.pause(1100);
     // Not marked until a device took it: the next check tries again.
     if(sent)this.db.prepare(`INSERT INTO rr_account_inactivity(owner,account_key,warned) VALUES(?,?,?)
      ON CONFLICT(owner,account_key) DO UPDATE SET warned=excluded.warned`).run(owner,a.key,deadline+':'+due);
    }
   }
  }finally{this.busy=false;}
 }
 start(){
  if(this.timer)return;
  const run=()=>void this.check().catch(()=>console.error('[Inactivity] Check failed.'));
  run();this.timer=setInterval(run,CHECK_EVERY_MS);this.timer.unref?.();
 }
 close(){if(this.timer)clearInterval(this.timer);this.timer=null;}
}
