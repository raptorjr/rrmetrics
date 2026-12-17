// Immutable filled-parent evidence only, never current execution authority.
// Current complete account book and normal authorization remain mandatory.
const {groupShape,parentMatches}=require('./practiceNativeGroupInspector');
const {nativeUnit,assessUnit}=require('./practiceNativeUnitEntry');
const MAX_AGE=60000;
function groups(c){
 if(!c||!Array.isArray(c.orders)||!Array.isArray(c.positions)||c.activeContract!==true)return [];
 const shape=groupShape(c);
 if(shape.status!=='candidate')return [];
 const child=o=>[o.id,o.type,o.side,o.size,o.parentOrderId,o.linkedOrderId??null];
 return shape.groups.filter(g=>g.stop.linkedOrderId===g.target.id||g.target.linkedOrderId===g.stop.id).map(g=>({g,p:shape.position,key:JSON.stringify([c.accountId,c.contractId,c.tickSize,shape.position.id,shape.position.type,g.parentId,child(g.stop),child(g.target)])}));
}
function createVerifiedNativeParents({load,now=Date.now}){
 let current=new Map(),staged=null,epoch=0;
 const fresh=(r,at)=>!!r&&at>=r.at&&at-r.at<=MAX_AGE;
 function matching(c,records){
  const next=new Map(),at=now();
  for(const {g,p,key} of groups(c)){
   const r=records.get(key);
   if(fresh(r,at)&&parentMatches(r.row,g,c,p))next.set(key,r);
  }
  return next;
 }
 function clear(){epoch++;current.clear();staged=null;}
 function observe(c){current=matching(c,current);}
 async function lookup(c,id){
  const found=groups(c).find(x=>x.g.parentId===id);
  if(!found)return load(id);
  const {g,p,key}=found,at=now(),generation=epoch,cached=current.get(key);
  if(fresh(cached,at)&&parentMatches(cached.row,g,c,p))return {...cached.row};
  current.delete(key);
  const row=await load(id);
  if(generation===epoch&&now()>=at&&now()-at<=MAX_AGE&&parentMatches(row,g,c,p))current.set(key,{row:{...row},at});
  return row;
 }
 function begin(attempt){
  // A mutation can invalidate the topology. Keep an inaccessible staged
  // copy only for an exactly verified native entry or coordinated exit.
  const permitted=nativeUnit(attempt)||attempt?.coordinatedClose&&attempt.command?.nativeGroupClose===true;
  const prior=permitted?matching(attempt.context,current):null;
  clear();
  if(prior)staged={sentAt:attempt.sentAt,route:attempt.command.route,prior};
 }
 function finish(ack,state,evidence,outcome){
  const saved=staged;staged=null;current.clear();epoch++;
  if(!saved||saved.sentAt!==ack?.sentAt||saved.route!==ack.command?.route||ack.acknowledged!==true)return;
  const entry=outcome==='native-unit-filled'&&nativeUnit(ack)&&assessUnit(ack,state,evidence);
  const reduction=outcome==='protected-reduced'&&ack.coordinatedClose&&ack.command.route==='Position/partialCloseContract';
  if(!entry&&!reduction)return;
  current=matching(state,saved.prior);
  if(entry){
   const row=evidence.entry,group=groups(state).find(x=>x.g.parentId===row.id);
   if(group&&parentMatches(row,group.g,state,group.p))current.set(group.key,{row:{...row},at:now()});
  }
 }
 return {lookup,observe,begin,finish,clear};
}
module.exports={createVerifiedNativeParents};
