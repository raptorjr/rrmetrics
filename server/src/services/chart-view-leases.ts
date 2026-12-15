import type {ProjectXMarketSnapshotLease} from './ProjectXMarketSessions';
import type {MarketNotice} from './shared-market-hub';

// A suspended chart is still the same authorized Live view, not a new
// background subscription. Never acquire a provider lease from sweep().
export const CHART_RESUME_GRACE_MS=24*60*60000;
export type ChartView={id:string;revision:number};
export function validChartView(value:unknown):value is ChartView{
 const v=value as ChartView|null;
 return !!v&&typeof v.id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v.id)&&Number.isSafeInteger(v.revision)&&v.revision>0;
}
const permitted=(fn:()=>boolean)=>{try{return fn()===true;}catch{return false;}};
type Scope={owner:string;sourceId:string};
type Acquire=(authorized:()=>boolean,notice:(n:MarketNotice)=>void)=>ProjectXMarketSnapshotLease|null;
type Entry={revision:number;scope:Scope;ids:readonly string[];lease:ProjectXMarketSnapshotLease;authorized:()=>boolean;cancel:()=>void;attached:boolean;ready:boolean;ended:boolean;released:boolean;until:number};
type Slot={revision:number;until:number;entry?:Entry};
export class ChartViewLeases{
 private slots=new Map<string,Slot>();
 constructor(private now=Date.now,private graceMs=CHART_RESUME_GRACE_MS){}
 private tombstoneUntil(){return this.now()+Math.min(this.graceMs,120*60000);}
 private key(scope:Scope,view:ChartView){return JSON.stringify([scope.owner,scope.sourceId,view.id]);}
 private drop(entry:Entry){
  if(entry.released)return;
  entry.released=true;entry.lease.release();
  if(entry.attached)entry.cancel();
 }
 sweep(){
  const now=this.now();
  for(const [key,slot] of this.slots){
   const e=slot.entry;
   if(e&&(e.ended||!e.authorized())){
    slot.entry=undefined;slot.until=this.tombstoneUntil();this.drop(e);
   }
   if(!slot.entry&&slot.until<=now)this.slots.delete(key);
  }
 }
 attach(scope:Scope,view:ChartView,access:()=>boolean,retain:()=>boolean,acquire:Acquire,notice:(n:MarketNotice)=>void,cancel:()=>void,ids:readonly string[]=[]){
  this.sweep();
  const key=this.key(scope,view),old=this.slots.get(key);
  if(old&&view.revision<=old.revision||!old&&this.slots.size>=128||!permitted(access))return null;
  // Keep a generation barrier even when acquisition fails, so a delayed
  // older request cannot resurrect markets after an explicit chart change.
  const slot:Slot={revision:view.revision,until:this.tombstoneUntil()};
  let entry:Entry|undefined,ended=false;
  const authorized=()=>!ended&&(!entry||!entry.released&&(entry.attached||entry.until>this.now()&&permitted(retain)))&&permitted(access);
  const lease=acquire(authorized,n=>{
   if(n.kind==='ended'){ended=true;if(entry)entry.ended=true;}
   if(!entry||entry.attached&&!entry.released)notice(n);
  });
  this.slots.set(key,slot);
  // Acquire before releasing the previous reader, preserving common
  // contracts and their epochs without opening another provider socket.
  if(old?.entry)this.drop(old.entry);
  if(!lease)return null;
  const e:Entry={revision:view.revision,scope:{...scope},ids:[...ids],lease,authorized,cancel,attached:true,ready:false,ended,released:false,until:0};
  entry=e;slot.entry=e;
  const close=()=>{
   if(slot.entry===e){slot.entry=undefined;slot.until=this.tombstoneUntil();}
   // The SSE owner is already finishing; do not cancel its terminal frame.
   e.attached=false;this.drop(e);
  };
  void lease.ready.then(ok=>{if(e.released)return;if(ok&&authorized())e.ready=true;else close();}).catch(close);
  const detach=()=>{
   if(e.released||!e.attached)return;
   if(!e.ready||e.ended||!permitted(access)||!permitted(retain)){close();return;}
   e.attached=false;e.until=this.now()+this.graceMs;
  };
  return {lease,detach,close};
 }
 // Maintenance may read existing authorized chart sources, never acquire one.
 activeCharts(){
  this.sweep();
  const unique=new Map<string,{owner:string;sourceId:string;contractId:string;authorized:()=>boolean;snapshot:()=>ReturnType<ProjectXMarketSnapshotLease['snapshot']>}>();
  for(const slot of this.slots.values()){
   const e=slot.entry;if(!e||!e.ready||!e.authorized())continue;
   for(const contractId of e.ids){const key=JSON.stringify([e.scope.owner,e.scope.sourceId,contractId]);unique.set(key,{...e.scope,contractId,authorized:()=>!e.released&&e.authorized(),snapshot:()=>e.authorized()&&!e.released?e.lease.snapshot(contractId):null});}
  }
  return [...unique.values()];
 }
 release(scope:Scope,view:ChartView){
  this.sweep();
  const key=this.key(scope,view),old=this.slots.get(key);
  if(old&&view.revision<old.revision||!old&&this.slots.size>=128)return;
  this.slots.set(key,{revision:view.revision,until:this.tombstoneUntil()});
  if(old?.entry)this.drop(old.entry);
 }
}
export const chartViewLeases=new ChartViewLeases();
