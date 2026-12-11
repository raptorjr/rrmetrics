// Read-only feasibility probe for one-contract native fixed OCO groups.
// Exact IDs stay in the device session closure, never in a copied report.
// Matching parent IDs is evidence of grouping, not proof of cancellation.
const MAX_GROUPS=3;
const id=v=>Number.isSafeInteger(v)&&v>0;
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const active=o=>[1,6].includes(o.status);
const price=o=>o.type===4?o.stopPrice:o.limitPrice;
const sameScope=(r,s)=>r&&r.accountId===s.accountId&&r.contractId===s.contractId;
const sameChild=(a,b)=>a.id===b.id&&a.parentOrderId===b.parentOrderId&&(a.linkedOrderId??null)===(b.linkedOrderId??null)&&a.type===b.type&&a.side===b.side&&a.size===b.size;
const ticks=(a,b,tick)=>Math.round((b-a)/tick);
function groupShape(s){
 if(!s.activeContract||!positive(s.tickSize))return {status:'inactive-contract',groups:[]};
 if(s.orders.some(o=>!sameScope(o,s))||s.positions.some(p=>!sameScope(p,s)))return {status:'other-account-exposure',groups:[]};
 if(!s.positions.length&&!s.orders.length)return {status:'flat',groups:[]};
 const p=s.positions[0];
 if(s.positions.length!==1||![1,2].includes(p?.type)||!id(p.id)||!id(p.size)||p.size>MAX_GROUPS)return {status:'unsupported-position',groups:[]};
 if(s.orders.length!==2*p.size)return {status:'incomplete-coverage',groups:[]};
 const groups=new Map(),ids=new Set(s.orders.map(o=>o.id));
 if(ids.size!==s.orders.length)return {status:'duplicate-order',groups:[]};
 for(const o of s.orders){
  if(!id(o.id)||!id(o.parentOrderId)||ids.has(o.parentOrderId)||!active(o)||o.size!==1||o.fillVolume!==0||o.side!==(p.type===1?1:0)||![1,4].includes(o.type)||!positive(price(o))||Math.abs(price(o)/s.tickSize-Math.round(price(o)/s.tickSize))>1e-6)return {status:'unsupported-child',groups:[]};
  if(!groups.has(o.parentOrderId))groups.set(o.parentOrderId,[]);
  groups.get(o.parentOrderId).push(o);
 }
 const pairs=[];
 for(const [parentId,children] of groups){
  const stop=children.find(o=>o.type===4),target=children.find(o=>o.type===1);
  if(children.length!==2||!stop||!target||stop.linkedOrderId!=null&&stop.linkedOrderId!==target.id||target.linkedOrderId!=null&&target.linkedOrderId!==stop.id||(p.type===1?stop.stopPrice>=target.limitPrice:stop.stopPrice<=target.limitPrice))return {status:'inconsistent-pair',groups:[]};
  pairs.push({parentId,stop,target});
 }
 if(pairs.length!==p.size)return {status:'incomplete-coverage',groups:[]};
 return {status:'candidate',groups:pairs.sort((a,b)=>a.parentId-b.parentId),position:p};
}
function parentMatches(row,g,s,p){
 return sameScope(row,s)&&row.id===g.parentId&&row.status===2&&[1,2,4].includes(row.type)&&row.side===(p.type===1?0:1)&&row.size===1&&row.fillVolume===1&&positive(row.filledPrice);
}
function fingerprint(s){
 const select=r=>[r.id,r.accountId,r.contractId,r.type,r.side,r.status,r.size,r.fillVolume,r.parentOrderId??null,r.linkedOrderId??null,r.limitPrice,r.stopPrice,r.trailPrice,r.averagePrice,r.updateTimestamp];
 return JSON.stringify([s.accountId,s.contractId,s.tickSize,s.activeContract,s.orders.map(select).sort((a,b)=>a[0]-b[0]),s.positions.map(select).sort((a,b)=>a[0]-b[0])]);
}
function terminal(row,old,s,status,fill){
 return sameScope(row,s)&&sameChild(row,old)&&row.status===status&&row.fillVolume===fill&&(status!==2||positive(row.filledPrice));
}
function createNativeGroupInspector({read,lookup,epoch=()=>0}){
 let previous=null,nextLabel=1,busy=false;
 return async function inspect(){
  if(busy)throw Error('Native group inspection already running.');
  busy=true;
  try{
   const startEpoch=epoch(),s=await read(),shape=groupShape(s);
   const base={status:shape.status,accountPositions:s.positions.length,accountWorkingOrders:s.orders.length,groups:[],transition:null};
   // Never search unrelated account activity or a large order collection.
   if(!['candidate','flat'].includes(shape.status)){previous=null;return base;}
   const old=previous&&previous.accountId===s.accountId&&previous.contractId===s.contractId&&previous.tickSize===s.tickSize?previous:null;
   const currentIds=new Set(s.orders.map(o=>o.id));
   const missing=old?old.groups.flatMap(g=>[g.stop,g.target]).filter(o=>!currentIds.has(o.id)):[];
   const ids=[...new Set([...shape.groups.map(g=>g.parentId),...missing.map(o=>o.id)])];
   if(ids.length>MAX_GROUPS*3){previous=null;return {...base,status:'lookup-bound-exceeded'};}
   const found=new Map();
   // Sequential, bounded exact reads; no polling or mutation retries.
   for(const orderId of ids){
    const row=await lookup(orderId);
    if(!sameScope(row,s)||row.id!==orderId){previous=null;return {...base,status:'exact-evidence-unavailable'};}
    found.set(orderId,row);
   }
   const after=await read();
   if(startEpoch!==epoch()||fingerprint(s)!==fingerprint(after)){previous=null;return {...base,status:'snapshot-changed'};}
   if(shape.status==='candidate'&&!shape.groups.every(g=>parentMatches(found.get(g.parentId),g,s,shape.position))){previous=null;return {...base,status:'parent-evidence-mismatch'};}
   const groups=shape.groups.map(g=>({...g,label:old?.groups.find(x=>x.parentId===g.parentId)?.label??nextLabel++}));
   const p=shape.position;
   const report={...base,status:p?'complete-one-contract-groups':'flat',quantity:p?.size??0,side:p?(p.type===1?'long':'short'):null,
    groups:groups.map(g=>({group:g.label,quantity:1,parentFilled:true,siblingLinks:g.stop.linkedOrderId===g.target.id&&g.target.linkedOrderId===g.stop.id?'mutual':g.stop.linkedOrderId!=null||g.target.linkedOrderId!=null?'one-sided':'parent-only',
     stopTicksFromEntry:ticks(found.get(g.parentId).filledPrice,g.stop.stopPrice,s.tickSize),targetTicksFromEntry:ticks(found.get(g.parentId).filledPrice,g.target.limitPrice,s.tickSize)}))};
   if(old){
    const lost=old.groups.filter(g=>!groups.some(x=>x.parentId===g.parentId)),added=groups.filter(g=>!old.groups.some(x=>x.parentId===g.parentId));
    const surviving=groups.filter(g=>old.groups.some(x=>x.parentId===g.parentId));
    const identityPreserved=surviving.every(g=>{const o=old.groups.find(x=>x.parentId===g.parentId);return sameChild(g.stop,o.stop)&&sameChild(g.target,o.target);});
    const changes=surviving.map(g=>{const o=old.groups.find(x=>x.parentId===g.parentId);return {group:g.label,stopTicks:ticks(o.stop.stopPrice,g.stop.stopPrice,s.tickSize),targetTicks:ticks(o.target.limitPrice,g.target.limitPrice,s.tickSize)};}).filter(g=>g.stopTicks||g.targetTicks);
    const terminalPairs=lost.map(g=>{
     const sl=found.get(g.stop.id),tp=found.get(g.target.id);
     const exit=terminal(sl,g.stop,s,2,1)&&terminal(tp,g.target,s,3,0)?'stop':terminal(tp,g.target,s,2,1)&&terminal(sl,g.stop,s,3,0)?'target':null;
     return {group:g.label,filled:exit,siblingCancelled:exit!==null};
    });
    const quantityDelta=(p?.size??0)-(old.position?.size??0);
    const samePosition=!old.position||!p||old.position.id===p.id&&old.position.type===p.type;
    report.transition={previousQuantity:old.position?.size??0,quantityDelta,addedGroups:added.map(g=>g.label),removedGroups:lost.map(g=>g.label),survivingIdentitiesPreserved:identityPreserved,priceChanges:changes,terminalPairs,rrMutationSincePrevious:startEpoch!==old.epoch,
     singlePairExitObserved:lost.length===1&&!added.length&&quantityDelta===-1&&samePosition&&identityPreserved&&!changes.length&&terminalPairs[0].siblingCancelled&&startEpoch===old.epoch};
   }
   previous={accountId:s.accountId,contractId:s.contractId,tickSize:s.tickSize,position:p?{...p}:null,groups:groups.map(g=>({...g,stop:{...g.stop},target:{...g.target}})),epoch:startEpoch};
   return report;
  }catch(e){previous=null;throw e;}finally{busy=false;}
 };
}
module.exports={createNativeGroupInspector,groupShape,parentMatches,fingerprint};
