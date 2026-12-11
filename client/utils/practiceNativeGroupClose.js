// Bounded Practice-only experiment. No generic Dynamic execution authority.
// Keep the established submission ledger; these functions only validate
// scope, original group identities, and independently observed outcomes.
const {groupShape,parentMatches,fingerprint}=require('./practiceNativeGroupInspector');
const nativeClose=ack=>ack?.command?.protectedClose===true&&ack.command.nativeGroupClose===true&&['Position/partialCloseContract','Position/closeContract'].includes(ack.command.route);
const originalShape=c=>groupShape({...c,activeContract:true});
function candidate(c){
 const shape=originalShape(c);
 return shape.status==='candidate'&&typeof shape.position.averagePrice==='number'&&Number.isFinite(shape.position.averagePrice)&&shape.position.averagePrice>0?shape:null;
}
function validBody(c,b,route){
 const shape=candidate(c);
 return !!shape&&b.accountId===c.accountId&&b.contractId===c.contractId&&(route==='Position/closeContract'?Object.keys(b).length===2:route==='Position/partialCloseContract'&&Object.keys(b).length===3&&b.size===1&&shape.position.size>1);
}
async function verifyNativeClosePreflight(c,{lookup,read}){
 if(c.activeContract!==true)return false;
 const shape=candidate(c);
 if(!shape)return false;
 const parents=await Promise.all(shape.groups.map(g=>lookup(g.parentId)));
 if(!shape.groups.every((g,i)=>parentMatches(parents[i],g,c,shape.position)))return false;
 const latest=await read();
 return fingerprint(c)===fingerprint(latest);
}
const same=(o,r,c)=>!!r&&r.id===o.id&&r.accountId===c.accountId&&r.contractId===c.contractId&&r.type===o.type&&r.side===o.side&&r.size===o.size&&r.parentOrderId===o.parentOrderId&&(r.linkedOrderId??null)===(o.linkedOrderId??null);
const samePrice=(a,b)=>(a.stopPrice??null)===(b.stopPrice??null)&&(a.limitPrice??null)===(b.limitPrice??null)&&(a.trailPrice??null)===(b.trailPrice??null);
const active=(old,row,c)=>same(old,row,c)&&samePrice(old,row)&&[1,6].includes(row.status)&&row.fillVolume===0;
const recent=(row,ack)=>Number.isFinite(Date.parse(row.updateTimestamp))&&Date.parse(row.updateTimestamp)>=ack.sentAt-5000;
function assess(ack,state,evidence,{cleanup=false,tradeVerified=false}={}){
 if(!nativeClose(ack))return null;
 const c=ack.context,b=ack.command.body,route=ack.command.route,original=candidate(c);
 if(!original||!validBody(c,b,route)||!cleanup&&ack.acknowledged!==true||state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize||!Array.isArray(evidence)||evidence.length!==c.orders.length||new Set(evidence.map(r=>r?.id)).size!==c.orders.length)return null;
 const wanted=cleanup||route==='Position/closeContract'?0:original.position.size-b.size;
 if(wanted===0){
  if(state.positions.length||state.orders.length)return null;
 }else{
  const current=candidate(state),p=current?.position,old=original.position;
  if(!p||p.id!==old.id||p.type!==old.type||p.size!==wanted||state.activeContract!==true||!tradeVerified)return null;
 }
 const survived=[],removed=[];
 for(const g of original.groups){
  const children=[g.stop,g.target],working=children.map(o=>state.orders.find(r=>r.id===o.id)),exact=children.map(o=>evidence.find(r=>r.id===o.id));
  if(working.every(Boolean)){
   if(!children.every((o,i)=>active(o,working[i],c)&&active(o,exact[i],c)))return null;
   survived.push(g.parentId);
  }else if(working.every(o=>!o)){
   if(!children.every((o,i)=>{
    const r=exact[i];
    return same(o,r,c)&&recent(r,ack)&&(cleanup?[2,3,4,5].includes(r.status)&&[0,1].includes(r.fillVolume)&&(r.status!==2||r.fillVolume===1):r.status===3&&r.fillVolume===0&&samePrice(o,r));
   }))return null;
   removed.push(g.parentId);
  }else return null;
 }
 if(survived.length!==wanted||removed.length!==original.groups.length-wanted||state.orders.length!==2*survived.length)return null;
 return {survivingGroups:survived.length,cancelledGroups:removed.length};
}
module.exports={nativeClose,candidate,validBody,verifyNativeClosePreflight,assess};
