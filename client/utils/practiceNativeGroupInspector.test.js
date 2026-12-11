const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createNativeGroupInspector,groupShape}=require('./practiceNativeGroupInspector');
const scope={accountId:987654,contractId:'CON.F.US.MGC.G27',activeContract:true,tickSize:.1};
const p=(size,type=1)=>({...scope,id:88,type,size,averagePrice:1234.5});
const pair=(n,side=0)=>{
 const parentId=100+n*10,stopId=parentId+1,targetId=parentId+2,sign=side===0?1:-1,anchor=1234.5;
 const parent={...scope,id:parentId,type:2,side,size:1,status:2,fillVolume:1,filledPrice:anchor};
 const child={...scope,parentOrderId:parentId,side:1-side,size:1,status:1,fillVolume:0};
 return {parent,stop:{...child,id:stopId,type:4,stopPrice:anchor-sign*2,linkedOrderId:targetId},target:{...child,id:targetId,type:1,limitPrice:anchor+sign*3,linkedOrderId:stopId}};
};
const snapshot=(pairs,side=0)=>({...scope,orders:pairs.flatMap(g=>[g.stop,g.target]),positions:pairs.length?[p(pairs.length,side===0?1:2)]:[]});
function fixture(side=0){
 const groups=[pair(1,side),pair(2,side),pair(3,side)];
 const rows=new Map(groups.flatMap(g=>[g.parent,g.stop,g.target]).map(r=>[r.id,r]));
 let state=snapshot(groups.slice(0,1),side),epoch=0,reads=0,lookups=[];
 const inspect=createNativeGroupInspector({read:async()=>{reads++;return state;},lookup:async id=>{lookups.push(id);return rows.get(id);},epoch:()=>epoch});
 return {groups,rows,inspect,lookups,reads:()=>reads,set:s=>{state=s;},mutate:()=>epoch++};
}
test('separate exact filled parents, stable aliases, no raw identifiers or absolute prices in report',async()=>{
 for(const side of [0,1]){
  const f=fixture(side);
  const one=await f.inspect();assert.equal(one.status,'complete-one-contract-groups');assert.equal(one.groups[0].siblingLinks,'mutual');
  f.set(snapshot(f.groups,side));const three=await f.inspect();
  assert.equal(three.quantity,3);assert.deepEqual(three.transition.addedGroups,[2,3]);assert.equal(three.transition.survivingIdentitiesPreserved,true);
  assert.equal(three.groups[0].stopTicksFromEntry,side===0?-20:20);
  assert.equal(three.groups[0].targetTicksFromEntry,side===0?30:-30);
  const serialized=JSON.stringify(three);for(const secret of [scope.contractId,String(scope.accountId),'1234.5','parentId','orderId'])assert.ok(!serialized.includes(secret));
  assert.equal(f.reads(),4);assert.equal(f.lookups.length,4);
 }
});
test('amendment evidence preserves exact child IDs and reports price changes in ticks',async()=>{
 const f=fixture();await f.inspect();
 const g=f.groups[0];f.set(snapshot([{...g,stop:{...g.stop,stopPrice:g.stop.stopPrice+.5}}]));
 const r=await f.inspect();assert.equal(r.transition.survivingIdentitiesPreserved,true);assert.deepEqual(r.transition.priceChanges,[{group:1,stopTicks:5,targetTicks:0}]);assert.equal(r.transition.singlePairExitObserved,false);
});
test('one disappearing pair is only evidence of OCO exit when exact terminal children and net reduction match',async()=>{
 for(const valid of [true,false]){
  const f=fixture();f.set(snapshot(f.groups));await f.inspect();
  const g=f.groups[0];
  f.rows.set(g.target.id,{...g.target,status:2,fillVolume:1,filledPrice:g.target.limitPrice});
  f.rows.set(g.stop.id,{...g.stop,status:valid?3:4});
  f.set(snapshot(f.groups.slice(1)));
  const r=await f.inspect();assert.equal(r.transition.singlePairExitObserved,valid);assert.equal(r.transition.quantityDelta,-1);
  assert.equal(r.transition.terminalPairs[0].filled,valid?'target':null);
 }
});
test('RR mutation since prior sample prevents classifying independent exit',async()=>{
 const f=fixture();await f.inspect();const g=f.groups[0];
 f.rows.set(g.stop.id,{...g.stop,status:2,fillVolume:1,filledPrice:g.stop.stopPrice});
 f.rows.set(g.target.id,{...g.target,status:3});f.set(snapshot([]));f.mutate();
 const r=await f.inspect();assert.equal(r.status,'flat');assert.equal(r.transition.rrMutationSincePrevious,true);assert.equal(r.transition.singlePairExitObserved,false);
});
test('unknown, incomplete, trailing, linked-wrong, oversized and other-contract scopes are never accepted',async()=>{
 const f=fixture(),g=f.groups[0],s=snapshot([g]);
 for(const bad of [{...s,orders:[g.stop]},{...s,orders:[{...g.stop,type:5},g.target]},{...s,orders:[{...g.stop,linkedOrderId:999},g.target]},{...s,orders:[{...g.stop,fillVolume:null},g.target]},{...s,positions:[p(4)]},{...s,orders:[...s.orders,{...g.stop,contractId:'CON.F.US.MNQ.Z26'}]}]){
  assert.notEqual(groupShape(bad).status,'candidate');f.set(bad);const count=f.lookups.length;assert.notEqual((await f.inspect()).status,'complete-one-contract-groups');assert.equal(f.lookups.length,count);
 }
 f.set(s);f.rows.set(g.parent.id,{...g.parent,fillVolume:0});assert.equal((await f.inspect()).status,'parent-evidence-mismatch');
});
test('changing snapshot or missing exact terminal evidence fails closed without claiming cancellation',async()=>{
 const g=pair(1),s=snapshot([g]);let read=0;
 const inspect=createNativeGroupInspector({read:async()=>++read===1?s:snapshot([]),lookup:async()=>g.parent});
 assert.equal((await inspect()).status,'snapshot-changed');
 const f=fixture();await f.inspect();f.set(snapshot([]));f.rows.delete(f.groups[0].stop.id);
 assert.equal((await f.inspect()).status,'exact-evidence-unavailable');
});
