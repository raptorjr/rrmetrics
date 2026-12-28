// Shadow measurement of User Hub stream reliability. Observation only: it
// never changes what is shown, what is "current" or what may be traded.
//
// Topstep stream events carry no sequence numbers, so a dropped event cannot
// be seen in the stream itself. Every completed REST read is therefore
// compared with what the stream alone showed (previous REST snapshot plus
// stream events). A difference the stream should already have delivered is
// a finding:
//  - order-missing / position-missing / trade-missing: REST has it, the stream did not
//  - order-stale / position-stale: the stream showed an older state
//  - order-extra / position-extra: the stream still showed something REST no longer has
// Ignored as "in flight": changes from the last graceMs before the REST read
// started, and entities the stream touched after that. A finding the stream
// confirms within settleMs becomes "late" (delayed, not lost); otherwise
// "missed". Comparisons start only once the hub had been ready before the read.
export const SHADOW_GRACE_MS=1000;
export const SHADOW_SETTLE_MS=30_000;
export type ShadowKind='order-missing'|'order-stale'|'order-extra'|'position-missing'|'position-stale'|'position-extra'|'trade-missing';
export type ShadowOutcome='late'|'missed';
export type ShadowFinding={kind:ShadowKind;accountId:number;entity:string;detectedAt:number;providerAt:number|null;ageMs:number|null};
export type ShadowResolved=ShadowFinding&{outcome:ShadowOutcome;delayMs:number|null};
export type ShadowCounts={checks:number;orders:number;positions:number;trades:number;events:number;skippedInFlight:number;late:number;missed:number;byKind:Partial<Record<ShadowKind,{late:number;missed:number}>>;missedAge:{under5s:number;under15s:number;under30s:number;over30s:number;untimed:number}};
type Row=Record<string,any>;
const ORDER_FIELDS=['contractId','side','size','type','status','limitPrice','stopPrice','trailPrice','filledPrice','fillVolume'];
const POSITION_FIELDS=['id','side','size','averagePrice'];
const sameFields=(a:Row,b:Row,fields:string[])=>fields.every(k=>(a[k]??null)===(b[k]??null));
export const emptyShadowCounts=():ShadowCounts=>({checks:0,orders:0,positions:0,trades:0,events:0,skippedInFlight:0,late:0,missed:0,byKind:{},missedAge:{under5s:0,under15s:0,under30s:0,over30s:0,untimed:0}});
const orderKey=(a:number,id:unknown)=>'o:'+a+':'+id,positionKey=(a:number,c:unknown)=>'p:'+a+':'+c,tradeKey=(a:number,id:unknown)=>'t:'+a+':'+id;
/** Stream event identity for "touched in flight" and late confirmation. */
export function shadowEventKey(target:string,row:Row|null|undefined):string|null{
 if(!row||!Number.isSafeInteger(row.accountId))return null;
 if(target==='GatewayUserOrder'&&row.id!=null)return orderKey(row.accountId,row.id);
 if(target==='GatewayUserPosition'&&row.contractId!=null)return positionKey(row.accountId,row.contractId);
 if(target==='GatewayUserTrade'&&row.id!=null)return tradeKey(row.accountId,row.id);
 return null;
}
const snapshotFor=(s:Row,accountId:number)=>(s?.snapshots??[]).find((r:Row)=>r.accountId===accountId);
const usable=(r:Row|undefined)=>!!r&&!r.error&&Array.isArray(r.orders)&&Array.isArray(r.positions);
/**
 * Pure comparison. `stream` = what the stream showed (previous REST + events),
 * `previous` = previous REST snapshot, `rest` = the new REST snapshot whose read
 * started at `startedAt`. `touched(key)` = stream touched the entity at or after
 * startedAt - graceMs.
 */
export function compareStreamToRest(stream:Row,previous:Row,rest:Row,startedAt:number,touched:(key:string)=>boolean,now:number,graceMs=SHADOW_GRACE_MS){
 const findings:ShadowFinding[]=[];let orders=0,positions=0,trades=0,skipped=0;
 const cutoff=startedAt-graceMs;
 const add=(kind:ShadowKind,accountId:number,entity:string,providerAt:number|null)=>findings.push({kind,accountId,entity,detectedAt:now,providerAt,ageMs:providerAt===null?null:Math.max(0,startedAt-providerAt)});
 for(const account of (rest?.accounts??[]).filter((a:Row)=>a.monitored!==false)){
  const id=account.id,r=snapshotFor(rest,id),s=snapshotFor(stream,id);
  if(!usable(r)||!usable(s))continue;
  // A result kept from an earlier read is not a new REST observation.
  if(r.carried===true)continue;
  const streamOrders=new Map<unknown,Row>(s.orders.map((o:Row)=>[o.id,o]));
  for(const o of r.orders as Row[]){
   orders++;
   const key=orderKey(id,o.id),seen=streamOrders.get(o.id);streamOrders.delete(o.id);
   if(touched(key)||typeof o.updatedAt==='number'&&o.updatedAt>=cutoff){skipped++;continue;}
   if(!seen){add('order-missing',id,key,typeof o.updatedAt==='number'?o.updatedAt:null);continue;}
   if(!sameFields(o,seen,ORDER_FIELDS)&&!(typeof seen.updatedAt==='number'&&typeof o.updatedAt==='number'&&seen.updatedAt>o.updatedAt))add('order-stale',id,key,typeof o.updatedAt==='number'?o.updatedAt:null);
  }
  for(const seen of streamOrders.values()){
   orders++;
   const key=orderKey(id,seen.id);
   if(touched(key)||typeof seen.updatedAt==='number'&&seen.updatedAt>=cutoff){skipped++;continue;}
   add('order-extra',id,key,null);
  }
  const streamPositions=new Map<unknown,Row>(s.positions.map((p:Row)=>[p.contractId,p]));
  for(const p of r.positions as Row[]){
   positions++;
   const key=positionKey(id,p.contractId),seen=streamPositions.get(p.contractId);streamPositions.delete(p.contractId);
   if(touched(key)){skipped++;continue;}
   if(!seen)add('position-missing',id,key,null);
   else if(!sameFields(p,seen,POSITION_FIELDS))add('position-stale',id,key,null);
  }
  for(const seen of streamPositions.values()){
   positions++;
   const key=positionKey(id,seen.contractId);
   if(touched(key)){skipped++;continue;}
   add('position-extra',id,key,null);
  }
 }
 // Trades: only the account whose rolling history this REST read refreshed,
 // and only legs newer than that account's previous REST history window.
 const h=rest?.history,prev=(previous?.histories??[]).find((x:Row)=>x.accountId===h?.accountId),view=(stream?.histories??[]).find((x:Row)=>x.accountId===h?.accountId);
 if(h&&!h.error&&!h.truncated&&Array.isArray(h.trades)&&prev&&!prev.error&&Array.isArray(prev.trades)&&view&&Array.isArray(view.trades)){
  const known=new Set(view.trades.map((t:Row)=>t.id));
  for(const t of h.trades as Row[]){
   const at=Date.parse(t.creationTimestamp);
   if(!Number.isFinite(at)||at<=prev.endAt)continue;
   trades++;
   const key=tradeKey(h.accountId,t.id);
   if(touched(key)||at>=cutoff){skipped++;continue;}
   if(!known.has(t.id))add('trade-missing',h.accountId,key,at);
  }
 }
 return {findings,orders,positions,trades,skipped};
}
/** Per-connection tracker: settles findings into late/missed and counts. */
export class StreamShadowTracker{
 private touchedAt=new Map<string,number>();
 private open=new Map<string,ShadowFinding>();
 private readyAt:number|null=null;
 counts=emptyShadowCounts();
 constructor(private readonly sink:(counts:ShadowCounts,resolved:ShadowResolved[])=>void,private readonly now:()=>number=Date.now,private readonly settleMs=SHADOW_SETTLE_MS,private readonly graceMs=SHADOW_GRACE_MS){}
 hubReady(at:number|null){this.readyAt=at;if(at===null)this.touchedAt.clear();}
 event(key:string|null){
  const now=this.now();this.counts.events++;
  if(!key)return;
  this.touchedAt.set(key,now);
  if(this.touchedAt.size>5000)for(const [k,t] of this.touchedAt)if(now-t>this.settleMs*2)this.touchedAt.delete(k);
  const finding=this.open.get(key);
  if(finding){this.open.delete(key);this.resolve([{...finding,outcome:'late',delayMs:now-(finding.providerAt??finding.detectedAt)}]);}
 }
 compare(stream:Row,previous:Row,rest:Row,startedAt:number){
  if(this.readyAt===null||this.readyAt>startedAt-this.graceMs)return null;
  const touched=(key:string)=>(this.touchedAt.get(key)??-Infinity)>=startedAt-this.graceMs;
  const result=compareStreamToRest(stream,previous,rest,startedAt,touched,this.now(),this.graceMs);
  const c=this.counts;c.checks++;c.orders+=result.orders;c.positions+=result.positions;c.trades+=result.trades;c.skippedInFlight+=result.skipped;
  for(const f of result.findings)if(!this.open.has(f.entity))this.open.set(f.entity,f);
  this.settle();
  return result;
 }
 /** Finalize findings the stream never confirmed within settleMs. */
 settle(){
  const now=this.now(),done:ShadowResolved[]=[];
  for(const [k,f] of this.open)if(now-f.detectedAt>=this.settleMs){this.open.delete(k);done.push({...f,outcome:'missed',delayMs:null});}
  this.resolve(done);
 }
 private resolve(done:ShadowResolved[]){
  const c=this.counts;
  for(const f of done){
   c[f.outcome]++;
   const k=c.byKind[f.kind]??={late:0,missed:0};k[f.outcome]++;
   if(f.outcome==='missed'){const a=f.ageMs;if(a===null)c.missedAge.untimed++;else if(a<5000)c.missedAge.under5s++;else if(a<15000)c.missedAge.under15s++;else if(a<30000)c.missedAge.under30s++;else c.missedAge.over30s++;}
  }
  const snapshot=this.counts;this.counts=emptyShadowCounts();
  this.sink(snapshot,done);
 }
}
