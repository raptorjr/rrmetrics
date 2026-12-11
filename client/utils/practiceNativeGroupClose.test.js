const {test}=require('node:test');
const assert=require('node:assert/strict');
const {nativeClose,candidate,validBody,verifyNativeClosePreflight,assess}=require('./practiceNativeGroupClose');
const {preparePracticeCommand,createPracticeExecution,validRecoveryRecord}=require('./projectxPracticeExecution');
const accountId=17,contractId='CON.F.US.MGC.G27',tickSize=.1;
const account={id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true};
const scope={accountId,contractId,tickSize,activeContract:true,accounts:[account]};
const sentAt=Date.parse('2026-12-11T09:00:00Z'),stamp=new Date(sentAt).toISOString();
function pair(n,side=0){
 const id=n*10;
 return {parent:{accountId,contractId,id,type:2,side,size:1,status:2,fillVolume:1,filledPrice:3780},
  stop:{accountId,contractId,id:id+1,parentOrderId:id,linkedOrderId:null,type:4,side:1-side,size:1,status:1,fillVolume:0,stopPrice:side===0?3770:3790,updateTimestamp:stamp},
  target:{accountId,contractId,id:id+2,parentOrderId:id,linkedOrderId:id+1,type:1,side:1-side,size:1,status:1,fillVolume:0,limitPrice:side===0?3790:3770,updateTimestamp:stamp}};
}
function fixture(side=0){
 const groups=[pair(1,side),pair(2,side)];
 const original={...scope,positions:[{accountId,contractId,id:77,type:side===0?1:2,size:2,averagePrice:3780}],orders:groups.flatMap(g=>[g.stop,g.target])};
 const partial={...original,positions:[{...original.positions[0],size:1,averagePrice:3780.1}],orders:[groups[1].stop,groups[1].target]};
 const flat={...original,positions:[],orders:[]};
 const evidencePartial=original.orders.map((o,i)=>i<2?{...o,status:3}:o),evidenceFull=original.orders.map(o=>({...o,status:3}));
 const action={kind:'nativeGroupReduce',positionId:77,quantity:1,nativeBracketConfirmed:true};
 // Historical partial-close record from the now-disabled experiment.
 const command={route:'Position/partialCloseContract',body:{accountId,contractId,size:1},protectedClose:true,nativeGroupClose:true};
 const ack={command,context:original,sentAt,orderId:null,acknowledged:true};
 return {groups,original,partial,flat,evidencePartial,evidenceFull,action,command,ack};
}
test('only a confirmed bounded native book can issue a dedicated close command, never an opposite entry',()=>{
 for(const side of [0,1]){
  const f=fixture(side),{original,action,command}=f;
  assert.throws(()=>preparePracticeCommand(action,original),/partial close disabled/);
  assert.deepEqual(preparePracticeCommand({...action,kind:'nativeGroupClose'},original).body,{accountId,contractId});
  for(const bad of [{...action,kind:'nativeGroupClose',nativeBracketConfirmed:false},{...action,kind:'nativeGroupClose',positionId:78}])assert.throws(()=>preparePracticeCommand(bad,original));
  for(const state of [{...original,orders:original.orders.slice(1)},{...original,activeContract:false},{...original,accounts:[{...account,name:'XFA'}]},{...original,orders:[...original.orders,{...original.orders[0],id:999,contractId:'CON.F.US.MNQ.Z26'}]}])assert.throws(()=>preparePracticeCommand({...action,kind:'nativeGroupClose'},state));
  assert.throws(()=>preparePracticeCommand({kind:'place',side:side===0?'sell':'buy',type:'market',quantity:1},original));
  assert.throws(()=>preparePracticeCommand({kind:'partialClose',positionId:77,quantity:1},original));
  assert.equal(validRecoveryRecord(f.ack,accountId,contractId,sentAt),true);
  assert.equal(validRecoveryRecord({...f.ack,command:{...command,body:{...command.body,size:2}}},accountId,contractId,sentAt),false);
 }
});
test('exact parent lookup and second whole-account read are mandatory',async()=>{
 const f=fixture();
 const lookup=async id=>f.groups.find(g=>g.parent.id===id)?.parent;
 assert.equal(await verifyNativeClosePreflight(f.original,{lookup,read:async()=>f.original}),true);
 assert.equal(await verifyNativeClosePreflight(f.original,{lookup:async id=>({...await lookup(id),fillVolume:0}),read:async()=>f.original}),false);
 assert.equal(await verifyNativeClosePreflight(f.original,{lookup,read:async()=>f.partial}),false);
});
test('partial close needs exact cancelled pair, unchanged surviving pairs, correct net and independent closing trade',()=>{
 for(const side of [0,1]){
  const f=fixture(side);
  assert.equal(assess(f.ack,f.partial,f.evidencePartial),null);
  assert.deepEqual(assess(f.ack,f.partial,f.evidencePartial,{tradeVerified:true}),{survivingGroups:1,cancelledGroups:1});
  for(const state of [{...f.partial,orders:[...f.partial.orders,f.original.orders[0]]},{...f.partial,orders:[{...f.partial.orders[0],stopPrice:3760},f.partial.orders[1]]},{...f.partial,orders:[{...f.partial.orders[0],id:999},f.partial.orders[1]]},{...f.partial,positions:[{...f.partial.positions[0],id:99}]}])assert.equal(assess(f.ack,state,f.evidencePartial,{tradeVerified:true}),null);
  assert.equal(assess(f.ack,f.partial,[{...f.evidencePartial[0],status:2,fillVolume:1},...f.evidencePartial.slice(1)],{tradeVerified:true}),null);
  assert.equal(assess({...f.ack,acknowledged:false},f.partial,f.evidencePartial,{tradeVerified:true}),null);
 }
});
test('full close only verifies entire flat account and exact zero-fill cancelled children; cleanup is not historical outcome',()=>{
 const f=fixture();
 const ack={...f.ack,command:preparePracticeCommand({...f.action,kind:'nativeGroupClose'},f.original)};
 assert.deepEqual(assess(ack,f.flat,f.evidenceFull),{survivingGroups:0,cancelledGroups:2});
 assert.equal(assess(ack,{...f.flat,orders:[f.original.orders[0]]},f.evidenceFull),null);
 assert.equal(assess(ack,f.flat,f.evidenceFull.slice(1)),null);
 const evidence=[{...f.evidenceFull[0],status:2,fillVolume:1},...f.evidenceFull.slice(1)];
 assert.equal(assess(ack,f.flat,evidence),null);
 assert.deepEqual(assess({...ack,acknowledged:false},f.flat,evidence,{cleanup:true}),{survivingGroups:0,cancelledGroups:2});
});
test('old partial-close recovery stays locked when the provider leaves all four exits; no repeat submission',async()=>{
 const f=fixture();let state={...f.partial,orders:f.original.orders},sends=0,verified=0;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,recovery:f.ack,readProtectedCloseEvidence:async()=>f.original.orders,readReductionEvidence:async()=>true,
  send:async()=>{sends++;},onVerified:()=>verified++});
 assert.equal((await engine.reconcile({release:true})).locked,true);
 assert.equal(engine.diagnostic().currentQuantity,1);
 assert.equal(engine.diagnostic().workingOrders,4);
 assert.equal(sends,0);assert.equal(verified,0);
});
test('full close sends exactly once and verifies all original cancelled children',async()=>{
 const f=fixture();let state=f.original,sends=0,verified=0,lookups=0;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,verifyNativeClose:async()=>{lookups++;return true;},readProtectedCloseEvidence:async()=>f.evidenceFull,
  send:async(route,body)=>{sends++;assert.equal(route,'Position/closeContract');assert.deepEqual(body,{accountId,contractId});state=f.flat;return {success:true,errorCode:0};},onVerified:()=>verified++});
 await assert.rejects(engine.preview(f.action),/partial close disabled/);
 const ticket=await engine.preview({...f.action,kind:'nativeGroupClose'});
 assert.equal(engine.requiresSafetyConfirmation(ticket),true);
 await engine.confirmPracticeCommand(ticket);
 assert.equal(lookups,2);assert.equal(sends,1);
 const result=await engine.reconcile({release:true});
 assert.equal(result.outcome,'protected-flat-confirmed');assert.equal(result.locked,false);assert.equal(sends,1);assert.equal(verified,1);
});
test('missing preflight or stale state denies send and recovery never replays a close',async()=>{
 const f=fixture();let state=f.original,sends=0,preflight=false;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,verifyNativeClose:async()=>preflight,send:async()=>{sends++;}});
 await assert.rejects(engine.preview({...f.action,kind:'nativeGroupClose'}),/parent evidence/);
 preflight=true;const ticket=await engine.preview({...f.action,kind:'nativeGroupClose'});preflight=false;
 await assert.rejects(engine.confirmPracticeCommand(ticket),/parent evidence/);assert.equal(sends,0);
 state=f.flat;
 const recovered=createPracticeExecution({read:async()=>state,now:()=>sentAt,recovery:{...f.ack,acknowledged:false},durable:true,readProtectedCloseEvidence:async()=>f.evidenceFull,send:async()=>{sends++;}});
 assert.equal((await recovered.reconcile({release:true})).locked,true);
 await recovered.reviewFlatRecovery();await recovered.confirmFlatRecovery();assert.equal(sends,0);assert.equal(recovered.locked(),false);
});
