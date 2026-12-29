import {createHash} from 'node:crypto';
import type {Db} from '../db/connection';
import {decrypt} from '../utils/crypto';
import {configuredDeviceSite} from '../middleware/device-auth';
import {readLiveAccessDigest} from './live-access';
import {liveProviderEnabled} from '../db/live-preferences';
import {validMirrorTokenExpiry} from './ProjectXAccountMirror';
import {projectXMarketSessions,liveStoredTokenCurrent,marketConnectionKey} from './ProjectXMarketSessions';
import {LevelAlertStore} from './level-alert-store';
import {BackgroundAlertMonitor,MonitorGrantStore,type MonitorResolver,type CandleReader} from './level-alert-monitor';
import {readClosedCandle} from './ProjectXChartMirror';
import {backgroundProjectXFetch} from './ProjectXRequestBudget';
import {PushStore} from './web-push';
import {LevelAlertDelivery} from './level-alert-delivery';

type Source={id:string;provider:string;label:string|null;enabled:boolean};
type Contract={contract_id:string;name:string;tick_size:number|null};
type TokenRow={username:string;access_token:string;token_expires_at:string};
export class LevelAlertRuntime{
 readonly grants:MonitorGrantStore;
 readonly alerts:LevelAlertStore;
 readonly push:PushStore;
 readonly delivery:LevelAlertDelivery;
 private monitor:BackgroundAlertMonitor;
 private timer:ReturnType<typeof setInterval>|null=null;
 private started=false;
 constructor(private db:Db,private encryptionKey:string,private origin=()=>configuredDeviceSite()?.origin??null,
  private liveEnabled=()=>!!readLiveAccessDigest(),resolver?:MonitorResolver,private now=Date.now,send:typeof fetch=fetch,private history:typeof fetch=backgroundProjectXFetch){
  this.grants=new MonitorGrantStore(db);this.alerts=new LevelAlertStore(db);this.push=new PushStore(db,encryptionKey);
  this.delivery=new LevelAlertDelivery(db,this.push,origin,g=>this.liveEnabled()&&this.grants.current(g,this.origin())&&this.sourceEnabled(g.owner,g.provider,g.source_id),now,send);
  this.monitor=new BackgroundAlertMonitor(this.grants,this.alerts,()=>this.liveEnabled()?this.origin():null,resolver??this.resolve,now,60000,(g,e)=>this.delivery.enqueue(g,e),this.readCandle);
 }
 sources(owner:string):Source[]{
  return (this.db.prepare("SELECT b.id,b.broker AS provider,b.label FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id WHERE b.owner=? AND b.broker='projectx' ORDER BY b.created_at LIMIT 64").all(owner) as Omit<Source,'enabled'>[]).map(s=>({...s,enabled:liveProviderEnabled(this.db,s.id)}));
 }
 sourceEnabled(owner:string,provider:string,id:string){
  return provider==='projectx'&&!!this.db.prepare("SELECT 1 FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id WHERE b.id=? AND b.owner=? AND b.broker=?").get(id,owner,provider)&&liveProviderEnabled(this.db,id);
 }
 contracts(owner:string,sourceId:string):Contract[]{
  if(!this.sourceEnabled(owner,'projectx',sourceId))return [];
  return this.db.prepare("SELECT contract_id,name,tick_size FROM projectx_market_contracts WHERE broker_connection_id=? AND last_active=1 ORDER BY name,contract_id LIMIT 1000").all(sourceId) as Contract[];
 }
 validContract(owner:string,sourceId:string,contractId:string){
  return this.sourceEnabled(owner,'projectx',sourceId)&&!!this.db.prepare('SELECT 1 FROM projectx_market_contracts WHERE broker_connection_id=? AND contract_id=? AND last_active=1').get(sourceId,contractId);
 }
 private resolve:MonitorResolver=async(g,desired)=>{
  if(!this.liveEnabled()||g.provider!=='projectx'||!this.sourceEnabled(g.owner,g.provider,g.source_id)||!this.push.list(g.owner,g.origin).devices.some(d=>d.enabled)||desired.length>12||!desired.every(id=>this.validContract(g.owner,g.source_id,id)))return null;
  const row=this.db.prepare('SELECT username,access_token,token_expires_at FROM projectx_connections WHERE broker_connection_id=?').get(g.source_id) as TokenRow|undefined;
  if(!row||typeof row.username!=='string'||!row.username.trim()||!row.access_token||!validMirrorTokenExpiry(row.token_expires_at)||projectXMarketSessions.cooldown(marketConnectionKey(row.username))>0)return null;
  const token=await decrypt(row.access_token,this.encryptionKey);
  const authorized=()=>this.liveEnabled()&&this.sourceEnabled(g.owner,g.provider,g.source_id)&&liveStoredTokenCurrent(this.db,g.source_id,row.access_token)&&this.push.list(g.owner,g.origin).devices.some(d=>d.enabled)&&desired.every(id=>this.validContract(g.owner,g.source_id,id));
  if(!authorized())return null;
  return {version:createHash('sha256').update(row.access_token).digest('hex'),contracts:desired,authorized,
   acquire:(ids,allowed,notice)=>{
    const lease=projectXMarketSessions.acquire({db:this.db,owner:g.owner,sourceId:g.source_id,username:row.username,encryptedToken:row.access_token,token},ids,allowed,notice);
    return lease?{...lease,replaced:()=>lease.end()?.terminal?.code==='market-replaced'}:null;
   }};
 };
 // Close alerts: one finished candle, read with the stored journal token
 // under the background request budget. Read-only; no login, no orders.
 private readCandle:CandleReader=async(g,contractId,start,end)=>{
  if(!this.liveEnabled()||g.provider!=='projectx'||!this.validContract(g.owner,g.source_id,contractId))return null;
  const row=this.db.prepare('SELECT username,access_token,token_expires_at FROM projectx_connections WHERE broker_connection_id=?').get(g.source_id) as TokenRow|undefined;
  if(!row?.access_token||!validMirrorTokenExpiry(row.token_expires_at))return null;
  const token=await decrypt(row.access_token,this.encryptionKey);
  return readClosedCandle(token,contractId,start,end,AbortSignal.timeout(10000),this.history,this.now);
 };
 // An armed alert is itself the request to watch the market (owner decision,
 // 2026-12-25). An existing permission is left as it is; without a device or
 // Live access nothing starts, and the alert list says so.
 watch(owner:string,sourceId:string,credentialId:string,origin:string):boolean{
  if(this.grants.list(origin).some(g=>g.owner===owner&&g.provider==='projectx'&&g.source_id===sourceId))return true;
  if(!this.liveEnabled()||!this.sourceEnabled(owner,'projectx',sourceId)||!this.push.list(owner,origin).devices.some(d=>d.enabled))return false;
  return this.grants.enable(owner,'projectx',sourceId,credentialId,origin);
 }
 // The process scheduler is the only runtime owner. Existing installations
 // have no grants by default, so startup never opens a new provider socket.
 start(){
  if(this.started)return;
  this.started=true;this.delivery.recoverInterrupted();
  const poll=()=>{void this.monitor.poll().catch(()=>console.error('[Level Scanner] Monitoring step failed.'));void this.delivery.poll().catch(()=>console.error('[Level Scanner] Delivery step failed.'));};
  poll();this.timer=setInterval(poll,1000);this.timer.unref?.();
 }
 async pollOnce(){await this.monitor.poll();await this.delivery.poll();}
 close(){if(this.timer)clearInterval(this.timer);this.timer=null;this.monitor.close();}
 status(owner:string,origin:string){
  const grants=this.grants.list(origin).filter(g=>g.owner===owner),triggers=this.alerts.lastTriggers(owner);
  return {liveEnabled:this.liveEnabled(),schedulerStarted:this.started,sources:this.sources(owner).map(s=>{const g=grants.find(g=>g.provider===s.provider&&g.source_id===s.id);return {...s,monitoringEnabled:!!g,contracts:this.contracts(owner,s.id),...(g?this.monitor.status(g):{monitorState:'disabled',lastTradeAt:null,subscribedContracts:[]})};}),
   devices:this.push.list(owner,origin).devices.filter(d=>d.enabled).length,
   alerts:this.alerts.list(owner).map(({owner:_owner,...a})=>({...a,lastTrigger:triggers.get(a.id)??null}))};
 }
}
const runtimes=new WeakMap<Db,LevelAlertRuntime>();
export function levelAlertRuntime(db:Db,encryptionKey:string){
 let runtime=runtimes.get(db);if(!runtime){runtime=new LevelAlertRuntime(db,encryptionKey);runtimes.set(db,runtime);}return runtime;
}
