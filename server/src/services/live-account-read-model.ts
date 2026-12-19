// Read-only server projection. Reuse the existing tested order/position
// reducers; the provider REST snapshot remains separate and authoritative
// for the independent device-side execution barrier.
import {createRequire} from 'node:module';
import {normalizeStreamOrder,normalizeStreamPosition,normalizeStreamTrade} from './ProjectXUserMirror';
import {projectLiveHistory} from './ProjectXLiveHistory';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';
import {shadowEventKey} from './StreamShadowCheck';
// Optional read-only reliability measurement (StreamShadowCheck); never affects state.
export type ReadModelObserver={event:(key:string|null)=>void;compare:(stream:Record<string,any>,previous:Record<string,any>,rest:Record<string,any>,startedAt:number)=>unknown};
const require=createRequire(import.meta.url);
type Snapshot=Record<string,any>;
type Projection={apply:(s:Snapshot,events:unknown[],receivedAt?:number)=>boolean;reconcile:(s:Snapshot,barrier:number)=>void;project:(s:Snapshot)=>Snapshot;barrier:()=>number;stats:()=>{rejected:number;conflicts:number};reset:()=>void};
const createOrderProjection=require('../../../client/utils/liveOrderProjection.js').createOrderProjection as ()=>Projection;
const createPositionProjection=require('../../../client/utils/livePositionProjection.js').createPositionProjection as ()=>Projection;
type AccountUpdate={id:number;name:string;balance:number;canTrade:boolean;isVisible:boolean;simulated:boolean};
type Pending<T>={value:T;sequence:number;misses:number};
type Barrier={orders:number;positions:number;sequence:number};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const equalTrade=(a:ProjectXTradeLeg,b:ProjectXTradeLeg)=>Object.keys(b).every(k=>a[k as keyof ProjectXTradeLeg]===b[k as keyof ProjectXTradeLeg]);
function accountUpdate(args:unknown):AccountUpdate|null{
 if(!Array.isArray(args)||args.length!==1||!object(args[0]))return null;
 const outer=args[0],fields=['id','name','balance','canTrade','isVisible','simulated'];
 const row=Object.hasOwn(outer,'data')?object(outer.data)&&!fields.some(k=>Object.hasOwn(outer,k))?outer.data:null:outer;
 if(!row||!Number.isSafeInteger(row.id)||Number(row.id)<=0||typeof row.name!=='string'||!row.name||row.name.length>200||typeof row.balance!=='number'||!Number.isFinite(row.balance)||typeof row.canTrade!=='boolean'||typeof row.isVisible!=='boolean'||typeof row.simulated!=='boolean')return null;
 return {id:Number(row.id),name:row.name,balance:row.balance,canTrade:row.canTrade,isVisible:row.isVisible,simulated:row.simulated};
}
export class LiveAccountReadModel{
 private orders=createOrderProjection();
 private positions=createPositionProjection();
 private accounts=new Map<number,Pending<AccountUpdate>>();
 private trades=new Map<string,Pending<ProjectXTradeLeg>>();
 private sequence=0;
 private revision=0;
 private unsafe=false;
 private faultReason:'order-event'|'position-event'|'account-event'|'trade-event'|'unknown-event'|'projection-conflict'|null=null;
 private cached:Snapshot|null=null;
 constructor(private raw:Snapshot,private readonly observer?:ReadModelObserver){}
 private observe(target:string,event:unknown){if(!this.observer)return;try{this.observer.event(shadowEventKey(target,event as Record<string,unknown>|null));}catch{}}
 matches(raw:Record<string,unknown>){return this.raw===raw;}
 version(){return this.revision;}
 barrier():Barrier{return {orders:this.orders.barrier(),positions:this.positions.barrier(),sequence:this.sequence};}
 event(target:string,args:unknown,receivedAt=Date.now()){
  this.cached=null;this.revision++;
  const allowed=new Set<number>(this.raw.accounts.filter((a:Snapshot)=>a.monitored!==false).map((a:Snapshot)=>a.id));
  const invalid=(reason:NonNullable<typeof this.faultReason>)=>{this.unsafe=true;this.faultReason=reason;return false;};
  if(target==='GatewayUserOrder'){
   const event=normalizeStreamOrder(args,allowed),before=this.orders.stats().rejected;this.observe(target,event);
   return !!event&&this.orders.apply(this.raw,[event],receivedAt)&&this.orders.stats().rejected===before||invalid('order-event');
  }
  if(target==='GatewayUserPosition'){
   const event=normalizeStreamPosition(args,allowed),before=this.positions.stats().rejected;this.observe(target,event);
   return !!event&&this.positions.apply(this.raw,[event],receivedAt)&&this.positions.stats().rejected===before||invalid('position-event');
  }
  if(target==='GatewayUserAccount'){
   const event=accountUpdate(args),base=event&&this.raw.accounts.find((a:Snapshot)=>a.id===event.id);
   // Changes to membership, identity or Practice eligibility need a REST
   // reconciliation. Never promote an account from a stream message.
   if(!event||!base||!event.isVisible||event.name!==base.name||base.practiceEligible===true&&!event.simulated)return invalid('account-event');
   this.accounts.set(event.id,{value:event,sequence:++this.sequence,misses:0});return true;
  }
  if(target==='GatewayUserTrade'){
   const event=normalizeStreamTrade(args,allowed);this.observe(target,event);if(!event)return invalid('trade-event');
   const key=event.accountId+':'+event.id;
   this.trades.set(key,{value:event,sequence:++this.sequence,misses:0});
   if(this.trades.size>5000){this.trades.clear();return invalid('trade-event');}
   return true;
  }
  return invalid('unknown-event');
 }
 publish(raw:Snapshot,barrier:Barrier|null,restStartedAt?:number){
  // Shadow-compare what the stream showed with this REST read before reconciling.
  if(barrier&&restStartedAt!==undefined&&this.observer)try{this.observer.compare(this.project(),this.raw,raw,restStartedAt);}catch{}
  this.cached=null;this.raw=raw;this.revision++;
  if(!barrier)return;
  const orderConflicts=this.orders.stats().conflicts,positionConflicts=this.positions.stats().conflicts;
  this.orders.reconcile(raw,barrier.orders);this.positions.reconcile(raw,barrier.positions);
  // A completed post-event REST read supersedes a malformed event, but
  // uncertain order/position mismatches still follow the shared reducer.
  this.unsafe=this.orders.stats().conflicts!==orderConflicts||this.positions.stats().conflicts!==positionConflicts;
  this.faultReason=this.unsafe?'projection-conflict':null;
  for(const [id,p] of this.accounts){
   const a=raw.accounts.find((r:Snapshot)=>r.id===id);
   if(!a){this.accounts.delete(id);continue;}
   if(p.sequence<=barrier.sequence&&(a.balance===p.value.balance&&a.canTrade===p.value.canTrade||++p.misses>=2))this.accounts.delete(id);
  }
  const refreshed=raw.history;
  for(const [key,p] of this.trades){
   const v=p.value;
   if(!raw.accounts.some((a:Snapshot)=>a.id===v.accountId&&a.monitored!==false)){this.trades.delete(key);continue;}
   if(!refreshed||refreshed.error||refreshed.accountId!==v.accountId||p.sequence>barrier.sequence)continue;
   const found=refreshed.trades?.find((t:ProjectXTradeLeg)=>t.id===v.id);
   if(found&&equalTrade(found,v)||Date.parse(v.creationTimestamp)<refreshed.startAt||++p.misses>=2)this.trades.delete(key);
  }
 }
 safe(){return !this.unsafe;}
 fault(){return this.faultReason;}
 project(){
  if(this.cached)return this.cached;
  const projected=this.positions.project(this.orders.project(this.raw));
  const accounts=projected.accounts.map((a:Snapshot)=>{
   const update=this.accounts.get(a.id)?.value;if(!update)return a;
   return {...a,balance:update.balance,canTrade:a.canTrade===true&&update.canTrade,practiceEligible:a.practiceEligible===true&&update.canTrade&&update.simulated};
  });
  const histories=(projected.histories??[]).map((h:Snapshot)=>{
   if(h.error||h.truncated||!Array.isArray(h.trades))return h;
   const legs=new Map<number,ProjectXTradeLeg>(h.trades.map((t:ProjectXTradeLeg)=>[t.id,t]));
   let changed=false,endAt=h.endAt;
   for(const p of this.trades.values()){
    const t=p.value,at=Date.parse(t.creationTimestamp);
    if(t.accountId!==h.accountId||at<h.startAt)continue;
    legs.set(t.id,t);endAt=Math.max(endAt,at);changed=true;
   }
   if(!changed)return h;
   const all=[...legs.values()].sort((a,b)=>Date.parse(b.creationTimestamp)-Date.parse(a.creationTimestamp)||b.id-a.id),truncated=all.length>2000,trades=all.slice(0,2000);
   return {...h,endAt,trades,truncated,grouped:projectLiveHistory(trades,truncated)};
  });
  this.cached={...projected,accounts,histories,history:histories.find((h:Snapshot)=>h.accountId===projected.history?.accountId)??projected.history};
  return this.cached;
 }
}
