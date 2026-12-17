// Read-only order projection. REST remains canonical; only full validated
// User Hub orders and explicit terminal status events overlay its snapshots.
const validId=v=>Number.isSafeInteger(v)&&v>0;
const validTime=v=>Number.isSafeInteger(v)&&v>0;
const finiteOrNull=v=>v===null||Number.isFinite(v);
const contract=v=>typeof v==='string'&&v.trim()&&v.length<=128;
const active=s=>[1,6,7,8].includes(s);
const terminal=s=>[2,3,4,5].includes(s);
const fields=['id','contractId','side','size','type','status','limitPrice','stopPrice','trailPrice','filledPrice','fillVolume'];
function validEvent(e){
 if(!e||!validId(e.id)||!validId(e.accountId)||!contract(e.contractId)||!validTime(e.updatedAt))return false;
 if(terminal(e.status))return e.order===null;
 const o=e.order;
 return active(e.status)&&o&&o.id===e.id&&o.contractId===e.contractId&&o.status===e.status&&o.updatedAt===e.updatedAt&&['Buy','Sell'].includes(o.side)&&validId(o.size)&&Number.isInteger(o.type)&&o.type>=1&&o.type<=7&&['limitPrice','stopPrice','trailPrice','filledPrice','fillVolume'].every(k=>finiteOrNull(o[k]))&&['parentOrderId','linkedOrderId'].every(k=>o[k]==null||validId(o[k]));
}
// A validated pre-fill native suspension can arrive after the same child
// has activated. Only ignore a strictly older, unpriced zero-fill event
// when a newer explicit working receipt establishes the exact identity.
// Do not treat equal timestamps, changed links/scope, terminal orders or
// ordinary order regressions as harmless. No new receipt or watermark.
function obsoleteNativeSuspension(e,old){
 const a=e.order,b=old?.receipt?.details;
 return e.status===8&&old?.status===1&&e.updatedAt<old.updatedAt&&a&&b&&
  a.type===b.type&&[1,4].includes(a.type)&&a.side===b.side&&a.size===b.size&&
  validId(a.parentOrderId)&&a.parentOrderId!==a.id&&a.parentOrderId===b.parentOrderId&&
  (a.linkedOrderId==null||a.linkedOrderId===b.linkedOrderId)&&
  a.fillVolume===0&&b.fillVolume===0&&a.filledPrice==null&&b.filledPrice==null&&
  a.limitPrice===null&&a.stopPrice===null&&
  Number.isFinite(a.type===1?b.limitPrice:b.stopPrice)&&(a.type===1?b.limitPrice:b.stopPrice)>0;
}
function createOrderProjection(){
 const pending=new Map(),seen=new Map();
 let sequence=0,applied=0,rejected=0,conflicts=0;
 const key=e=>e.accountId+':'+e.id;
 const reset=()=>{pending.clear();seen.clear();};
 const allowed=s=>new Set((s?.accounts??[]).filter(a=>a.monitored!==false).map(a=>a.id));
 function prune(snapshot){
  const accounts=allowed(snapshot);
  for(const [k,e] of pending)if(!accounts.has(e.accountId))pending.delete(k);
  for(const [k,e] of seen)if(!accounts.has(e.accountId))seen.delete(k);
 }
 function apply(snapshot,events,receivedAt=Date.now()){
  const accounts=allowed(snapshot);
  for(const e of events??[]){
   if(!validEvent(e)||!accounts.has(e.accountId)){rejected++;continue;}
   const k=key(e),old=seen.get(k);
   const base=snapshot?.snapshots?.find(s=>s.accountId===e.accountId&&!s.error)?.orders?.find(o=>o.id===e.id);
   if(base&&base.contractId!==e.contractId||old&&old.contractId!==e.contractId){rejected++;continue;}
   if(obsoleteNativeSuspension(e,old))continue;
   if(base?.updatedAt>e.updatedAt||old?.updatedAt>e.updatedAt||old&&terminal(old.status)&&active(e.status)){rejected++;continue;}
   // Same provider timestamp is possible; preserve receive order, and never
   // let an active event resurrect a known terminal order in this generation.
   if(old&&old.updatedAt===e.updatedAt&&old.status===e.status&&fields.every(k=>old.order?.[k]===e.order?.[k])&&['parentOrderId','linkedOrderId'].every(k=>e.order?.[k]===undefined||old.order?.[k]===e.order?.[k]))continue;
   const seq=++sequence;
   // Store the raw normalized event separately from inherited chart fields.
   // This bounded last-event receipt is observation only, not a replay log.
   const receipt={accountId:e.accountId,id:e.id,contractId:e.contractId,status:e.status,updatedAt:e.updatedAt,seq,receivedAt,details:e.order?{...e.order}:e.terminalDetails?{...e.terminalDetails}:null};
   const item={...e,order:e.order?{...base,...old?.order,...e.order}:null,seq,receipt,misses:0};seen.set(k,item);pending.set(k,item);applied++;
   if(seen.size>5000||pending.size>1000){reset();rejected++;return false;}
  }
  return true;
 }
 function reconcile(snapshot,barrier){
  prune(snapshot);
  for(const [k,e] of pending){
   const row=snapshot.snapshots?.find(s=>s.accountId===e.accountId);
   if(!row||row.error||!Array.isArray(row.orders)||e.seq>barrier)continue;
   const actual=row.orders.find(o=>o.id===e.id);
   if(terminal(e.status)?!actual:actual&&fields.every(k=>actual[k]===e.order[k])&&['parentOrderId','linkedOrderId'].every(k=>e.order[k]===undefined||actual[k]===e.order[k])){pending.delete(k);continue;}
   if(actual?.updatedAt>e.updatedAt){pending.delete(k);conflicts++;continue;}
   // A mismatch in one post-event REST snapshot may reflect eventual
   // consistency. Require two completed post-event polls before yielding.
   if(++e.misses>=2){pending.delete(k);conflicts++;}
  }
 }
 function project(snapshot){
  if(!snapshot||!pending.size)return snapshot;
  const knownMarkets={...snapshot.knownMarkets};
  const snapshots=snapshot.snapshots.map(row=>{
   if(row.error||!Array.isArray(row.orders))return row;
   const events=[...pending.values()].filter(e=>e.accountId===row.accountId);
   if(!events.length)return row;
   const orders=new Map(row.orders.map(o=>[o.id,o]));
   for(const e of events){
    if(terminal(e.status))orders.delete(e.id);
    else {orders.set(e.id,{...orders.get(e.id),...e.order});knownMarkets[String(row.accountId)]=[...new Set([e.contractId,...(knownMarkets[String(row.accountId)]??[])])].slice(0,200);}
   }
   return {...row,orders:[...orders.values()]};
  });
  return {...snapshot,snapshots,knownMarkets};
 }
 function receipt(accountId,orderId){const r=seen.get(accountId+':'+orderId)?.receipt;return r?{...r,details:r.details?{...r.details}:null}:null;}
 // Only latest normalized observations after a caller's local watermark.
 // Never expose inherited fields, other accounts, or an unbounded log.
 function receiptsAfter(accountId,barrier){
  if(!validId(accountId)||!Number.isSafeInteger(barrier)||barrier<0||barrier>sequence)return null;
  return [...seen.values()].filter(e=>e.accountId===accountId&&e.seq>barrier).map(e=>receipt(accountId,e.id));
 }
 return {apply,reconcile,project,reset,receipt,receiptsAfter,barrier:()=>sequence,stats:()=>({applied,rejected,conflicts,pending:pending.size})};
}
module.exports={createOrderProjection,validEvent};
