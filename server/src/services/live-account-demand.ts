// Process-owned read-only account demand, bounded by existing device access.
// A browser may disappear without destroying the source; explicit stop,
// revocation and expiry remove its grant. No login or mutation API here.
import {createRequire} from 'node:module';
const {STREAM_GRACE_MS}=createRequire(import.meta.url)('../../../client/utils/accountFreshness.js') as {STREAM_GRACE_MS:number};
type Scope={owner:string;sourceId:string};
type Grant=Scope&{device:string;until:number;authorized:()=>boolean;websocket:boolean;refresh:()=>Promise<void>};
const allowed=(fn:()=>boolean)=>{try{return fn()===true;}catch{return false;}};
export const ACCOUNT_RESUME_GRACE_MS=24*3600000;
export class LiveAccountDemand{
 private grants=new Map<string,Grant>();
 private revisions=new Map<string,number>();
 private running=new Set<string>();
 private nextRevision=0;
 private source(s:Scope){return JSON.stringify([s.owner,s.sourceId]);}
 private key(s:Scope,device:string){return JSON.stringify([s.owner,s.sourceId,device]);}
 constructor(private now=Date.now){}
 private current(g:Grant){return g.until>this.now()&&allowed(g.authorized);}
 sweep(){
  for(const [k,g] of this.grants)if(!this.current(g))this.grants.delete(k);
  const sources=new Set([...this.grants.values()].map(g=>this.source(g)));
  for(const k of this.revisions.keys())if(!sources.has(k)&&!this.running.has(k))this.revisions.delete(k);
 }
 retain(scope:Scope,device:string,expiresAt:number,authorized:()=>boolean,websocket:boolean,refresh:()=>Promise<void>){
  this.sweep();const k=this.key(scope,device);
  if(!device||!Number.isFinite(expiresAt)||expiresAt<=this.now()||!allowed(authorized)||!this.grants.has(k)&&this.grants.size>=128)return false;
  const source=this.source(scope);if(!this.revisions.has(source))this.revisions.set(source,++this.nextRevision);
  this.grants.set(k,{...scope,device,until:Math.min(expiresAt,this.now()+ACCOUNT_RESUME_GRACE_MS),authorized,websocket,refresh});return true;
 }
 release(scope:Scope,device:string){this.grants.delete(this.key(scope,device));}
 releaseDevice(owner:string,device:string){for(const [k,g] of this.grants)if(g.owner===owner&&g.device===device)this.grants.delete(k);}
 has(scope:Scope,device:string){const g=this.grants.get(this.key(scope,device));return !!g&&this.current(g);}
 active(scope:Scope,websocket=false){return [...this.grants.values()].some(g=>g.owner===scope.owner&&g.sourceId===scope.sourceId&&(!websocket||g.websocket)&&this.current(g));}
 revision(scope:Scope){return this.revisions.get(this.source(scope))??0;}
 invalidate(scope:Scope){
  if(!this.active(scope))return;
  const k=this.source(scope);this.revisions.set(k,++this.nextRevision);
 }
 // At most one job per source; the existing mirror admission/cooldown
 // remains the final provider budget gate. Polls never create browser grants.
 async poll(){
  this.sweep();
  const unique=new Map<string,Grant>();
  for(const g of this.grants.values())unique.set(this.source(g),g);
  await Promise.allSettled([...unique].map(async([k,g])=>{
   if(this.running.has(k)||!this.current(g))return;
   this.running.add(k);try{await g.refresh();}finally{this.running.delete(k);}
  }));
 }
}
type AccountObservation={at:number;until:number;revision:number;response:Record<string,unknown>};
// streamPollMs: the read was stream-backed and the stream is still healthy
// (client/utils/accountFreshness.js). Otherwise the limit is unchanged.
export function accountObservationFault(snapshot:AccountObservation,revision:number,now:number,streamPollMs:number|null=null){
 const observedAt=snapshot.response.accountReceivedAt,interval=snapshot.response.minPollMs;
 if(typeof observedAt!=='number'||!Number.isFinite(observedAt)||typeof interval!=='number'||!Number.isFinite(interval)||interval<0)return 'managed-invalid-observation';
 const age=now-observedAt,limit=streamPollMs!==null?streamPollMs+STREAM_GRACE_MS:Math.min(30000,Math.max(15000,interval+5000));
 if(snapshot.revision!==revision)return 'managed-revision';
 if(!(snapshot.at<=now&&age>=0))return 'managed-clock';
 if(!(age<=limit))return 'managed-age';
 if(!(now<=snapshot.until+5000))return 'managed-expired';
 return null;
}
export function currentAccountObservation(snapshot:AccountObservation,revision:number,now:number,streamPollMs:number|null=null){
 // A completed snapshot must not be renewed by a cache read; allow a
 // bounded overlap while the next scheduled refresh is in flight.
 return accountObservationFault(snapshot,revision,now,streamPollMs)===null;
}


// Wait for the next scheduled raw provider snapshot, not a new provider call.
export class AccountBaselineWaiters{
 private waiters=new Map<object,{key:string;check:()=>void}>();
 private key(s:Scope){return JSON.stringify([s.owner,s.sourceId]);}
 notify(scope:Scope){const key=this.key(scope);for(const w of [...this.waiters.values()])if(w.key===key)w.check();}
 wait<T>(scope:Scope,signal:AbortSignal,read:()=>T|null,timeoutMs=20000):Promise<T|null>{
  if(signal.aborted||this.waiters.size>=128)return Promise.resolve(null);
  const ready=read();if(ready!==null)return Promise.resolve(ready);
  return new Promise(resolve=>{
   const id={},finish=(value:T|null)=>{clearTimeout(timer);signal.removeEventListener('abort',abort);this.waiters.delete(id);resolve(value);};
   const abort=()=>finish(null),check=()=>{const value=read();if(value!==null)finish(value);};
   const timer=setTimeout(abort,timeoutMs);
   this.waiters.set(id,{key:this.key(scope),check});
   signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();else check();
  });
 }
}
