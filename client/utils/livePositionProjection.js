// Read-only projection of explicit provider net position rows. REST remains
// canonical; no inferred position arithmetic or provider execution commands.
const id=v=>Number.isSafeInteger(v)&&v>0;
function validPositionEvent(e){
 if(!e||!id(e.id)||!id(e.accountId)||typeof e.contractId!=='string'||!e.contractId.trim()||e.contractId.length>128||!id(e.createdAt))return false;
 const p=e.position;
 return p===null||!!p&&p.id===e.id&&p.contractId===e.contractId&&['Long','Short'].includes(p.side)&&id(p.size)&&Number.isFinite(p.averagePrice)&&p.averagePrice>0;
}
const same=(a,b)=>a?.id===b?.id&&a?.contractId===b?.contractId&&a?.side===b?.side&&a?.size===b?.size&&a?.averagePrice===b?.averagePrice;
function createPositionProjection(){
 const pending=new Map(),seen=new Map();let sequence=0,applied=0,rejected=0,conflicts=0;
 const key=e=>e.accountId+':'+e.contractId;
 const reset=()=>{pending.clear();seen.clear();};
 const allowed=s=>new Set((s?.accounts??[]).filter(a=>a.monitored!==false).map(a=>a.id));
 function apply(snapshot,events){
  const accounts=allowed(snapshot);
  for(const e of events??[]){
   if(!validPositionEvent(e)||!accounts.has(e.accountId)){rejected++;continue;}
   const row=snapshot?.snapshots?.find(r=>r.accountId===e.accountId&&!r.error);
   if(!row||!Array.isArray(row.positions)){rejected++;continue;}
   const k=key(e),old=seen.get(k),base=row.positions.find(p=>p.contractId===e.contractId);
   // Creation time is not an update timestamp. Never apply an older generation,
   // or close a different position ID. Terminal IDs cannot resurrect.
   if(old&&(e.createdAt<old.createdAt||e.id===old.id&&old.position===null&&e.position!==null)||e.position===null&&(old?.position?.id??base?.id??e.id)!==e.id||e.position!==null&&old?.position&&e.id!==old.id&&e.createdAt<=old.createdAt){rejected++;continue;}
   if(old&&old.id===e.id&&old.createdAt===e.createdAt&&same(old.position,e.position))continue;
   const item={...e,seq:++sequence,misses:0};pending.set(k,item);seen.set(k,item);applied++;
   if(pending.size>1000||seen.size>5000){reset();rejected++;return false;}
  }
  return true;
 }
 function reconcile(snapshot,barrier){
  const accounts=allowed(snapshot);
  for(const [k,e] of seen)if(!accounts.has(e.accountId))seen.delete(k);
  for(const [k,e] of pending){
   if(!accounts.has(e.accountId)){pending.delete(k);continue;}
   const row=snapshot.snapshots?.find(r=>r.accountId===e.accountId&&!r.error);
   if(!row||!Array.isArray(row.positions)||e.seq>barrier)continue;
   const actual=row.positions.find(p=>p.contractId===e.contractId);
   if(e.position===null?!actual:actual&&same(actual,e.position)){pending.delete(k);continue;}
   if(actual&&actual.id!==e.id){pending.delete(k);seen.delete(k);conflicts++;continue;}
   if(++e.misses>=2){pending.delete(k);seen.delete(k);conflicts++;}
  }
 }
 function project(snapshot){
  if(!snapshot||!pending.size)return snapshot;
  const knownMarkets={...snapshot.knownMarkets};
  return {...snapshot,knownMarkets,snapshots:snapshot.snapshots.map(row=>{
   if(row.error||!Array.isArray(row.positions))return row;
   const events=[...pending.values()].filter(e=>e.accountId===row.accountId);
   if(!events.length)return row;
   const positions=new Map(row.positions.map(p=>[p.contractId,p]));
   for(const e of events){
    if(e.position===null){if(positions.get(e.contractId)?.id===e.id)positions.delete(e.contractId);}
    else {positions.set(e.contractId,e.position);knownMarkets[String(row.accountId)]=[...new Set([e.contractId,...(knownMarkets[String(row.accountId)]??[])])].slice(0,200);}
   }
   return {...row,positions:[...positions.values()]};
  })};
 }
 return {apply,reconcile,project,reset,barrier:()=>sequence,stats:()=>({applied,rejected,conflicts,pending:pending.size})};
}
module.exports={createPositionProjection,validPositionEvent};
