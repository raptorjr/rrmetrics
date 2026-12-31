// Position & Order Monitor on the server: permission, observation, delivery.
// Read-only. It uses the account reads RR already makes for Live, opens no
// market data stream and has no way to send an order.
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import type {Db} from '../db/connection';
import {configuredDeviceSite} from '../middleware/device-auth';
import {readReplayChartSettings} from '../db/replay-chart-settings';
import {liveProviderEnabled} from '../db/live-preferences';
import {readLiveAccessDigest} from './live-access';
import {DeviceAuthStore} from './device-auth-store';
import {PushStore} from './web-push';
import {projectXContractTicker} from './ProjectXTradeIdentity';
import {evaluateLevels,validLevels,type AccountValue,type Level} from './position-monitor-levels';
import {DEFAULT_OPTIONS,emptyState,evaluateMonitor,type Helpers,type MonitorOptions,type MonitorState,type Observation} from './position-monitor-rules';
const require=createRequire(import.meta.url);
const {hiddenDistance}=require('../../../client/utils/practiceBracketTrading.js') as {hiddenDistance:(price:number,average:number,tick:number)=>boolean};
const {liveAdvisoryMetrics}=require('../../../client/utils/liveMirrorAdvisory.js') as {liveAdvisoryMetrics:(account:unknown,history:unknown,at:number,maxAgeMs:number)=>{day:string|null;net:number|null;reason:string|null}};
const {regularSessionTiming}=require('../../../client/utils/liveTradingCalendar.js') as {regularSessionTiming:(root:string,at:number)=>{tradingOpen:boolean;tradingNextAt:number}|null};

type Scope={owner:string;sourceId:string};
// What the Live route lends the monitor. No trading function is part of it.
export type AccountSource={retain(s:Scope,until:number,authorized:()=>boolean):void;release(s:Scope):void;check(s:Scope):void;observe(s:Scope):Observation|null;price?(s:Scope,contractId:string):Promise<number|null>};
export type Grant={owner:string;source_id:string;credential_id:string;origin:string;generation:string;accounts:number[]|null;options:MonitorOptions;levels:Level[]};
type Row=Omit<Grant,'accounts'|'options'|'levels'>&{accounts_json:string;options_json:string;levels_json:string;state_json:string|null};
type Delivery={id:string;device_id:string;owner:string;source_id:string;origin:string;generation:string;key:string;title:string;body:string;created_at:number;expires_at:number;next_at:number;status:string;attempts:number};
const MAX_ATTEMPTS=8,KEEP=100,START_MS=120000;
// Prices only for positions in accounts with a level, from TopstepX's latest
// candle. No market data stream.
const PRICE_EVERY_MS=10000,PRICE_VALID_MS=45000;
export function monitorOptions(value:unknown):MonitorOptions|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 // Settings saved before `orders` was a choice always had those messages.
 const v={orders:true,...value} as Record<string,unknown>;
 if(Object.keys(v).sort().join()!==Object.keys(DEFAULT_OPTIONS).sort().join()||[v.orders,v.exits,v.beforeClose,v.noStop].some(x=>typeof x!=='boolean')||![5,10,15,30,60].includes(v.closeMinutes as number))return null;
 return v as MonitorOptions;
}
// The server follows the account only while something here can send a message.
export const monitorNeeded=(g:{options:MonitorOptions;levels:readonly Level[]})=>g.options.orders||g.options.exits||g.options.beforeClose||g.options.noStop||g.levels.length>0;
export function monitorAccounts(value:unknown):number[]|null|undefined{
 if(value===null)return null;
 return Array.isArray(value)&&value.length>0&&value.length<=50&&value.every(n=>Number.isSafeInteger(n)&&n>0)&&new Set(value).size===value.length?value:undefined;
}
// Topstep's next closing time for this market. A short pause, as in the
// grains' morning, is not a close.
export function monitorCloseAt(symbol:string,now:number):number|null{
 const t=regularSessionTiming(symbol,now)??regularSessionTiming('ES',now);
 if(!t?.tradingOpen||!Number.isFinite(t.tradingNextAt))return null;
 const after=regularSessionTiming(symbol,t.tradingNextAt)??regularSessionTiming('ES',t.tradingNextAt);
 return after&&!after.tradingOpen&&after.tradingNextAt-t.tradingNextAt<HOUR?null:t.tradingNextAt;
}
const HOUR=3600000;
// A device that shows the account reports every 4 seconds while it is visible.
const WATCH_MS=10000,MAX_VIEWS=100;
type Watch={device:string;source:string;accounts:number[];at:number};
export class PositionMonitor{
 readonly push:PushStore;
 private timer:ReturnType<typeof setInterval>|null=null;
 private busy=false;
 private startedAt:number|null=null;
 private states=new Map<string,MonitorState>();
 private prices=new Map<string,{price:number|null;at:number;next:number}>();
 private watches=new Map<string,Watch>();
 constructor(private db:Db,encryptionKey:string,private source:AccountSource|null=null,private origin=()=>configuredDeviceSite()?.origin??null,
  private liveEnabled=()=>!!readLiveAccessDigest(),private now=Date.now,private send:typeof fetch=fetch){
  new DeviceAuthStore(db);this.push=new PushStore(db,encryptionKey);
  db.exec(`CREATE TABLE IF NOT EXISTS rr_position_monitor(
   owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
   source_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
   credential_id TEXT NOT NULL REFERENCES device_auth_credentials(id) ON DELETE CASCADE,
   origin TEXT NOT NULL,generation TEXT NOT NULL,created_at INTEGER NOT NULL,
   accounts_json TEXT NOT NULL,options_json TEXT NOT NULL,levels_json TEXT NOT NULL,state_json TEXT,
   PRIMARY KEY(owner,source_id));
  CREATE TABLE IF NOT EXISTS rr_position_messages(
   id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
   source_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
   origin TEXT NOT NULL,generation TEXT NOT NULL,key TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,
   created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS rr_position_deliveries(
   message_id TEXT NOT NULL REFERENCES rr_position_messages(id) ON DELETE CASCADE,
   device_id TEXT NOT NULL REFERENCES rr_push_devices(id) ON DELETE CASCADE,
   next_at INTEGER NOT NULL,status TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,
   PRIMARY KEY(message_id,device_id));`);
 }
 connect(source:AccountSource){this.source=source;}
 private convert=(r:Row):Grant=>({owner:r.owner,source_id:r.source_id,credential_id:r.credential_id,origin:r.origin,generation:r.generation,accounts:JSON.parse(r.accounts_json),options:{...DEFAULT_OPTIONS,orders:true,...JSON.parse(r.options_json)},levels:validLevels(JSON.parse(r.levels_json))??[]});
 private rows(origin:string|null):Row[]{
  return origin?this.db.prepare(`SELECT m.* FROM rr_position_monitor m JOIN device_auth_credentials c ON c.id=m.credential_id AND c.owner=m.owner AND c.origin=m.origin
   JOIN broker_connections b ON b.id=m.source_id AND b.owner=m.owner AND b.broker='projectx' WHERE m.origin=? LIMIT 64`).all(origin) as Row[]:[];
 }
 grants(){return this.rows(this.origin()).map(this.convert);}
 private current(g:Pick<Grant,'owner'|'source_id'|'generation'>){return this.liveEnabled()&&liveProviderEnabled(this.db,g.source_id)&&this.grants().some(x=>x.owner===g.owner&&x.source_id===g.source_id&&x.generation===g.generation);}
 sources(owner:string){return this.db.prepare("SELECT b.id,b.label FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id WHERE b.owner=? AND b.broker='projectx' ORDER BY b.created_at LIMIT 64").all(owner).filter((s:any)=>liveProviderEnabled(this.db,s.id)) as {id:string;label:string|null}[];}
 // The user's own permission from a signed-in device. It lasts until it is
 // turned off or that device's passkey is removed.
 enable(owner:string,sourceId:string,credentialId:string,origin:string,accounts:number[]|null,options:MonitorOptions,levels:Level[]=[]){
  if(!this.sources(owner).some(s=>s.id===sourceId))return false;
  const old=this.rows(origin).find(r=>r.owner===owner&&r.source_id===sourceId);
  this.db.prepare(`INSERT INTO rr_position_monitor(owner,source_id,credential_id,origin,generation,created_at,accounts_json,options_json,levels_json) VALUES(?,?,?,?,?,?,?,?,?)
   ON CONFLICT(owner,source_id) DO UPDATE SET credential_id=excluded.credential_id,origin=excluded.origin,generation=excluded.generation,accounts_json=excluded.accounts_json,options_json=excluded.options_json,levels_json=excluded.levels_json`)
   .run(owner,sourceId,credentialId,origin,old?.generation??randomUUID(),this.now(),JSON.stringify(accounts),JSON.stringify(options),JSON.stringify(levels));
  return true;
 }
 disable(owner:string,sourceId:string){
  this.source?.release({owner,sourceId});this.states.delete(sourceId);
  return this.db.prepare('DELETE FROM rr_position_monitor WHERE owner=? AND source_id=?').run(owner,sourceId).changes===1;
 }
 private helpers(sourceId:string):Helpers{
  const tick=this.db.prepare('SELECT tick_size FROM projectx_market_contracts WHERE broker_connection_id=? AND contract_id=?').pluck();
  return {symbol:projectXContractTicker,closeAt:(id,now)=>monitorCloseAt(projectXContractTicker(id),now),
   hidden:(price,average,id)=>{const t=tick.get(sourceId,id) as number|null|undefined;return !!t&&hiddenDistance(price,average,t);}};
 }
 private price(g:Grant,contractId:string,now:number){
  const key=g.source_id+'\n'+contractId,known=this.prices.get(key);
  if((known?.next??0)<=now&&this.source?.price){
   const entry=known??{price:null,at:0,next:0};entry.next=now+PRICE_EVERY_MS;this.prices.set(key,entry);
   void this.source.price({owner:g.owner,sourceId:g.source_id},contractId).then(p=>{if(p!==null){entry.price=p;entry.at=this.now();}}).catch(()=>{});
  }
  return known?.price!=null&&now-known.at<=PRICE_VALID_MS?known.price:null;
 }
 // What each account with a level is worth now, as RR itself calculates it.
 private values(g:Grant,seen:Observation|null,now:number):Record<string,AccountValue>{
  const result:Record<string,AccountValue>={},spec=this.db.prepare('SELECT tick_size AS size,tick_value AS value FROM projectx_market_contracts WHERE broker_connection_id=? AND contract_id=?');
  for(const accountId of new Set(g.levels.map(l=>l.accountId))){
   if(g.accounts!==null&&!g.accounts.includes(accountId))continue;
   const account=seen?.accounts.find(a=>a.id===accountId),s=seen?.snapshots.find(s=>s.accountId===accountId);
   if(!account||!s?.positions||s.error||!s.receivedAt)continue;
   // Reads rotate over the accounts; live events fill in between.
   const today=liveAdvisoryMetrics(account,seen!.histories.find(h=>h.accountId===accountId),now,240000+60000*seen!.snapshots.length);
   let open:number|null=0,reason=today.reason;
   for(const p of s.positions){
    const t=spec.get(g.source_id,p.contractId) as {size:number|null;value:number|null}|undefined,price=this.price(g,p.contractId,now);
    if(open===null||price===null||!t?.size||!t.value){open=null;reason='No recent price for '+projectXContractTicker(p.contractId)+'.';continue;}
    open+=(price-p.averagePrice)*(p.side==='Long'?1:-1)*p.size*t.value/t.size;
   }
   result[accountId]={name:account.name,day:today.day??new Date(now).toISOString().slice(0,10),pnl:today.net===null||open===null?null:today.net+open,
    balance:open===null||typeof account.balance!=='number'?null:account.balance+open,readAt:s.receivedAt,open:s.positions.length>0,reason};
  }
  return result;
 }
 // One step per second: look, decide, store the state with its messages.
 look(){
  const now=this.now();this.startedAt??=now;
  for(const row of this.rows(this.origin())){
   const g=this.convert(row),scope={owner:g.owner,sourceId:g.source_id};
   if(!this.liveEnabled()||!liveProviderEnabled(this.db,g.source_id)){this.source?.release(scope);continue;}
   if(!monitorNeeded(g)){
    // Start afresh next time: an old view is not a lost one.
    this.source?.release(scope);this.states.delete(g.source_id);
    if(row.state_json)this.db.prepare('UPDATE rr_position_monitor SET state_json=NULL WHERE owner=? AND source_id=? AND generation=?').run(g.owner,g.source_id,g.generation);
    continue;
   }
   this.source?.retain(scope,now+60000,()=>this.current(g));
   const seen=this.source?.observe(scope)??null;
   // After a restart the first read takes a moment; what was seen before it
   // is old by then, but not lost.
   if(!seen&&now-this.startedAt<START_MS)continue;
   let state=this.states.get(g.source_id);
   if(!state){try{state=row.state_json?JSON.parse(row.state_json) as MonitorState:undefined;}catch{/* start again */}state??=emptyState(now);}
   const watched=evaluateMonitor(state,seen,g.accounts,g.options,this.helpers(g.source_id),now,g.options.orders?readReplayChartSettings(this.db,g.owner)?.orderTicketPreferences?.waitingEntries:[]),own=evaluateLevels(watched.state,g.levels,this.values(g,seen,now),now);
   const result={state:own.state,messages:[...watched.messages,...own.messages],check:watched.check||own.check},json=JSON.stringify(result.state);
   // A message and the memory of having sent it are stored together.
   if(json!==row.state_json)this.db.transaction(()=>{
    this.db.prepare('UPDATE rr_position_monitor SET state_json=? WHERE owner=? AND source_id=? AND generation=?').run(json,g.owner,g.source_id,g.generation);
    for(const m of result.messages){
     const id=randomUUID();
     this.db.prepare('INSERT INTO rr_position_messages VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,g.owner,g.source_id,g.origin,g.generation,m.key,m.title.slice(0,120),m.body.slice(0,300),now,m.expiresAt);
     this.db.prepare(`INSERT INTO rr_position_deliveries(message_id,device_id,next_at,status) SELECT ?,d.id,?,'pending' FROM rr_push_devices d
      JOIN device_auth_credentials c ON c.id=d.credential_id AND c.owner=d.owner AND c.origin=d.origin WHERE d.owner=? AND d.origin=? AND d.enabled=1`).run(id,now,g.owner,g.origin);
    }
    if(result.messages.length)this.db.prepare('DELETE FROM rr_position_messages WHERE owner=? AND id NOT IN (SELECT id FROM rr_position_messages WHERE owner=? ORDER BY created_at DESC,rowid DESC LIMIT ?)').run(g.owner,g.owner,KEEP);
   })();
   this.states.set(g.source_id,result.state);
   if(result.check)this.source?.check(scope);
  }
 }
 // A device says which accounts it has on screen; none means it stopped.
 // Kept in memory only. Returns whether there is any message to hold back.
 watching(owner:string,origin:string,sourceId:string,endpoint:unknown,view:string,accounts:number[]){
  const now=this.now(),device=this.push.list(owner,origin,endpoint).currentId;
  for(const [k,w] of this.watches)if(now-w.at>WATCH_MS)this.watches.delete(k);
  if(!device)return false;
  const key=device+'\n'+view,needed=this.grants().some(g=>g.owner===owner&&g.source_id===sourceId&&g.options.exits);
  if(!needed||!accounts.length)this.watches.delete(key);
  else if(this.watches.has(key)||this.watches.size<MAX_VIEWS)this.watches.set(key,{device,source:sourceId,accounts,at:now});
  return needed;
 }
 // An SL or TP hit is not news on a device that shows the account. It must
 // have reported after the hit: a phone locked just before still gets it.
 private seenThere(d:Delivery,now:number):'seen'|'unsure'|null{
  const account=Number(/^fill:(\d+):\d+:\d+$/.exec(d.key)?.[1]??NaN);
  const views=[...this.watches.values()].filter(w=>w.device===d.device_id&&w.source===d.source_id&&w.accounts.includes(account)&&now-w.at<=WATCH_MS);
  return !views.length?null:views.some(w=>w.at>d.created_at)?'seen':'unsure';
 }
 // A retry of a problem that is over by now would only alarm.
 private wanted(d:Delivery){
  if(!this.current(d))return false;
  return !/^(leftover|over|nostop|plan):/.test(d.key)||!d.attempts||!!this.states.get(d.source_id)?.problems[d.key];
 }
 async deliver(){
  const now=this.now(),origin=this.origin();
  this.db.prepare("UPDATE rr_position_deliveries SET status='expired' WHERE status='pending' AND message_id IN (SELECT id FROM rr_position_messages WHERE expires_at<=?)").run(now);
  const rows=this.db.prepare(`SELECT m.*,d.* FROM rr_position_deliveries d JOIN rr_position_messages m ON m.id=d.message_id WHERE d.status='pending' AND d.next_at<=? ORDER BY m.created_at,m.rowid LIMIT 20`).all(now) as (Delivery&{message_id:string})[];
  const devices=new Set<string>();
  await Promise.all(rows.filter(d=>!devices.has(d.device_id)&&devices.add(d.device_id)).map(async d=>{
   const save=(status:string,next=now)=>this.db.prepare('UPDATE rr_position_deliveries SET status=?,next_at=? WHERE message_id=? AND device_id=?').run(status,next,d.message_id,d.device_id);
   if(d.origin!==origin||!this.wanted(d)){save('skipped');return;}
   const seen=this.seenThere(d,now);
   if(seen){if(seen==='seen')save('watched');else save('pending',now+500);return;}
   this.db.prepare('UPDATE rr_position_deliveries SET attempts=attempts+1 WHERE message_id=? AND device_id=?').run(d.message_id,d.device_id);
   const outcome=await this.push.message(d.owner,d.origin,d.device_id,{title:d.title,body:d.body,tag:'rr-monitor-'+d.id},Math.floor((d.expires_at-now)/1000),()=>this.current(d),this.send,this.now()).catch(()=>'failed');
   if(outcome==='accepted'||outcome==='expired'||outcome==='unavailable'){save(outcome==='expired'?'failed':outcome);return;}
   // A message that may have arrived is sent again: the same tag replaces
   // it, and a missed one is worse than one shown twice.
   const retry=this.push.list(d.owner,d.origin).devices.find(x=>x.id===d.device_id)?.retryAt??0,limited=outcome.includes('rate-limited');
   save(d.attempts+1<MAX_ATTEMPTS?'pending':'failed',limited?Math.max(now+1000,retry):now+Math.min(120000,5000*2**d.attempts));
  }));
 }
 async poll(){
  if(this.busy)return;this.busy=true;
  try{this.look();await this.deliver();}finally{this.busy=false;}
 }
 start(){
  if(this.timer)return;
  const poll=()=>void this.poll().catch(()=>console.error('[Position monitor] Step failed.'));
  poll();this.timer=setInterval(poll,1000);this.timer.unref?.();
 }
 close(){if(this.timer)clearInterval(this.timer);this.timer=null;}
 status(owner:string,origin:string){
  const grants=this.grants().filter(g=>g.owner===owner),now=this.now();
  return {running:!!this.timer,devices:this.push.list(owner,origin).devices.filter(d=>d.enabled).length,
   sources:this.sources(owner).map(s=>{
    const g=grants.find(g=>g.source_id===s.id),state=g&&this.states.get(s.id),seen=this.source?.observe({owner,sourceId:s.id})??null;
    const watched=Object.entries(state?.accounts??{}).map(([,a])=>a.readAt);
    return {...s,enabled:!!g&&monitorNeeded(g),accounts:g?.accounts??null,options:g?.options??DEFAULT_OPTIONS,levels:g?.levels??[],
     values:g?Object.entries(this.values(g,seen,now)).map(([accountId,v])=>({accountId:Number(accountId),pnl:v.pnl,balance:v.balance,reason:v.reason??null})):[],
     available:(seen?.accounts??[]).filter(a=>seen!.snapshots.some(x=>x.accountId===a.id)).map(a=>({id:a.id,name:a.name})),
     watching:watched.length,lastSeenAgoMs:watched.length?Math.max(0,now-Math.min(...watched)):null};
   }),
   messages:(this.db.prepare(`SELECT m.id,m.title,m.body,m.created_at AS createdAt,(SELECT group_concat(status) FROM rr_position_deliveries WHERE message_id=m.id) AS delivery
    FROM rr_position_messages m WHERE m.owner=? ORDER BY m.created_at DESC,m.rowid DESC LIMIT 20`).all(owner) as {id:string;title:string;body:string;createdAt:number;delivery:string|null}[])};
 }
}
const monitors=new WeakMap<Db,PositionMonitor>();
export function positionMonitor(db:Db,encryptionKey:string){let m=monitors.get(db);if(!m){m=new PositionMonitor(db,encryptionKey);monitors.set(db,m);}return m;}
