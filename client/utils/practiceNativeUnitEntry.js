// Explicit one-contract native fixed Auto OCO entry acceptance, not a
// multi-order batch. Each accepted unit must preserve the existing book.
const {groupShape,parentMatches,fingerprint}=require('./practiceNativeGroupInspector');
const {validBracketBody,bracketChildrenMatch}=require('./practiceNativeBrackets');
const nativeUnit=ack=>ack?.command?.nativeUnitEntry===true&&ack.command.route==='Order/place'&&ack.command.protectedClose!==true;
const id=v=>Number.isSafeInteger(v)&&v>0;
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const linked=g=>g.target.linkedOrderId===g.stop.id||g.stop.linkedOrderId===g.target.id;
const shape=c=>groupShape({...c,activeContract:true});
const same=(a,b)=>!!b&&a.id===b.id&&a.accountId===b.accountId&&a.contractId===b.contractId&&a.type===b.type&&a.side===b.side&&a.size===b.size&&a.parentOrderId===b.parentOrderId&&(a.linkedOrderId??null)===(b.linkedOrderId??null);
const sameActive=(a,b)=>same(a,b)&&[1,6].includes(b.status)&&b.fillVolume===0&&(a.limitPrice??null)===(b.limitPrice??null)&&(a.stopPrice??null)===(b.stopPrice??null)&&(a.trailPrice??null)===(b.trailPrice??null);
const recent=(r,ack)=>Number.isFinite(Date.parse(r?.updateTimestamp))&&Date.parse(r.updateTimestamp)>=ack.sentAt-5000;
function validUnit(c,b,{allowLegacyUnsigned=true}={}){
 if(!c||!b||b.accountId!==c.accountId||b.contractId!==c.contractId||(b.type===2?b.limitPrice!==null:b.type!==1||!positive(b.limitPrice))||b.size!==1||![0,1].includes(b.side)||b.stopPrice!==null||b.trailPrice!==null||!validBracketBody(b,{allowLegacyUnsigned})||b.stopLossBracket.type!==4||typeof b.customTag!=='string'||!/^rrp-[a-zA-Z0-9-]{1,80}$/.test(b.customTag))return false;
 const book=shape(c);
 return book.status==='flat'||book.status==='candidate'&&book.position.size<3&&positive(book.position.averagePrice)&&book.position.type===(b.side===0?1:2)&&book.groups.every(linked);
}
async function verifyUnitParents(c,{lookup}){
 if(c.activeContract!==true)return false;
 const book=shape(c);
 if(book.status!=='flat'&&(book.status!=='candidate'||!book.groups.every(linked)||book.position.size>=3))return false;
 const parents=await Promise.all(book.groups.map(g=>lookup(g.parentId)));
 return book.groups.every((g,i)=>parentMatches(parents[i],g,c,book.position));
}
async function verifyUnitPreflight(c,options){
 return await verifyUnitParents(c,options)&&fingerprint(c)===fingerprint(await options.read());
}
function parentEvidence(ack,row){
 const c=ack.context,b=ack.command.body;
 return !!row&&id(row.id)&&(ack.orderId===null||row.id===ack.orderId)&&row.accountId===c.accountId&&row.contractId===c.contractId&&row.customTag===b.customTag&&row.type===b.type&&row.side===b.side&&row.size===1&&row.parentOrderId==null&&recent(row,ack);
}
function assessUnit(ack,state,evidence,{cleanup=false}={}){
 if(!nativeUnit(ack)||!validUnit(ack.context,ack.command.body)||!evidence)return null;
 const c=ack.context,b=ack.command.body,old=shape(c),p=old.position,parent=evidence.entry,prior=evidence.protection;
 if(state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize||!parentEvidence(ack,parent)||!Array.isArray(prior)||prior.length!==c.orders.length||new Set(prior.map(r=>r?.id)).size!==c.orders.length||old.groups.some(g=>g.parentId===parent.id)||c.orders.some(o=>o.id===parent.id))return null;
 if(cleanup){
  if(state.orders.length||state.positions.length||![2,3,4,5].includes(parent.status)||![0,1].includes(parent.fillVolume)||parent.status===2&&parent.fillVolume!==1)return null;
  if(!c.orders.every(o=>{const r=prior.find(x=>x.id===o.id);return same(o,r)&&recent(r,ack)&&[2,3,4,5].includes(r.status)&&[0,1].includes(r.fillVolume)&&(r.status!==2||r.fillVolume===1);}))return null;
  return {groups:0,cleanup:true};
 }
 if(ack.acknowledged!==true||!id(ack.orderId)||state.activeContract!==true||parent.status!==2||parent.fillVolume!==1||!positive(parent.filledPrice))return null;
 const next=shape(state),q=next.position;
 if(next.status!=='candidate'||!q||q.size!==(p?.size??0)+1||q.type!==(b.side===0?1:2)||p&&q.id!==p.id||!positive(q.averagePrice)||!next.groups.every(linked))return null;
 if(!c.orders.every(o=>sameActive(o,prior.find(r=>r.id===o.id))&&sameActive(o,state.orders.find(r=>r.id===o.id))))return null;
 const g=next.groups.find(x=>x.parentId===parent.id);
 if(!g||c.orders.some(o=>o.id===g.stop.id||o.id===g.target.id)||!bracketChildrenMatch({body:b,parent,children:[g.stop,g.target],tickSize:c.tickSize}))return null;
 const average=((p?.averagePrice??0)*(p?.size??0)+parent.filledPrice)/q.size;
 if(Math.abs(q.averagePrice-average)>(p?c.tickSize/2+1e-8:c.tickSize/100))return null;
 return {groups:q.size,priorGroups:p?.size??0,existingPairsUnchanged:true,newParentFilled:true,newNativePairVerified:true};
}
function unitDiagnostic(ack,state,evidence){
 if(!nativeUnit(ack))return {};
 const result=assessUnit(ack,state,evidence);
 return {nativeUnitEntry:true,parentStatus:evidence?.entry?.status??null,parentFillVolume:evidence?.entry?.fillVolume??null,priorWorkingOrders:ack.context.orders.length,workingOrders:state.orders.length,existingPairsUnchanged:result?.existingPairsUnchanged??false,newNativePairVerified:result?.newNativePairVerified??false,verifiedGroups:result?.groups??null};
}
// Presentation evidence, derived only from an independently verified native
// entry. No raw account snapshot or authorization crosses this boundary.
const STANDBY_TICKS=10000;
function verifiedStandbyRecord(ack,state,evidence){
 if(!nativeUnit(ack)||!assessUnit(ack,state,evidence))return null;
 const b=ack.command.body,parentId=ack.orderId;
 if(Math.abs(b.stopLossBracket.ticks)!==STANDBY_TICKS||Math.abs(b.takeProfitBracket.ticks)!==STANDBY_TICKS)return null;
 const book=shape(state),g=book.groups.find(g=>g.parentId===parentId);
 if(!g)return null;
 return {accountId:state.accountId,contractId:state.contractId,positionId:book.position.id,parentId,stopId:g.stop.id,stopPrice:g.stop.stopPrice,targetId:g.target.id,targetPrice:g.target.limitPrice};
}
module.exports={nativeUnit,validUnit,verifyUnitParents,verifyUnitPreflight,assessUnit,unitDiagnostic,verifiedStandbyRecord,STANDBY_TICKS};
