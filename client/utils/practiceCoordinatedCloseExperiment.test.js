const {test}=require('node:test'),assert=require('node:assert/strict');
const {planCoordinatedClose,dispatchCoordinatedClose,assessCoordinatedClose}=require('./practiceCoordinatedCloseExperiment');
const {fingerprint}=require('./practiceNativeGroupInspector');
const accountId=7,contractId='CON.F.US.MGC.G27',now=()=>100000;
const context=(side=0)=>{
 const common={accountId,contractId,size:1},child={...common,side:1-side,parentOrderId:10,status:1,fillVolume:0,updateTimestamp:new Date(now()).toISOString()};
 return {accountId,contractId,tickSize:.1,activeContract:true,accounts:[{id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true}],
  positions:[{...common,id:99,type:side===0?1:2,averagePrice:3000}],
  orders:[{...child,id:11,type:4,stopPrice:side===0?2990:3010,linkedOrderId:null},{...child,id:12,type:1,limitPrice:side===0?3010:2990,linkedOrderId:11}]};
};
function fixture(side=0){
 const c=context(side),key=fingerprint(c),flat={...c,positions:[],orders:[]},terminal=c.orders.map(o=>({...o,status:3}));
 return {c,key,flat,terminal};
}
test('plan one exact Practice market close and both linked cancels, no quote, no mode choice',()=>{
 for(const side of [0,1]){
  const {c,key}=fixture(side),p=planCoordinatedClose(c,key);
  assert.deepEqual(p.requests,[{route:'Position/closeContract',body:{accountId,contractId}},{route:'Order/cancel',body:{accountId,orderId:12}},{route:'Order/cancel',body:{accountId,orderId:11}}]);
  assert.equal(Object.hasOwn(p.context,'accounts'),false);
  assert.equal(planCoordinatedClose(c,'stale'),null);
  for(const bad of [{...c,activeContract:false},{...c,accounts:[{...c.accounts[0],name:'XFA',simulated:false}]},{...c,orders:[c.orders[0]]},{...c,orders:c.orders.map(o=>({...o,linkedOrderId:null}))},{...c,positions:[{...c.positions[0],size:2}]},{...c,orders:[...c.orders,{...c.orders[0],id:13}]}])assert.equal(planCoordinatedClose(bad,fingerprint(bad)),null);
 }
});
test('durable intent before three concurrent mock requests; completion order does not matter',async()=>{
 const {c,key,flat,terminal}=fixture(),sent=[],saved=[],resolvers=[];
 const task=dispatchCoordinatedClose({context:c,reviewedKey:key,active:()=>true,authorize:async()=>true,now,
  persist:r=>{saved.push(r);return true;},send:(route,body)=>{assert.equal(saved[0].results.every(s=>s==='pending'),true);sent.push({route,body});return new Promise(resolve=>resolvers.push(resolve));}});
 await Promise.resolve();await Promise.resolve();
 assert.equal(sent.length,3);assert.equal(saved.length,1);
 resolvers[2]({success:true,errorCode:0});resolvers[0]({success:true,errorCode:0});resolvers[1]({success:false,errorCode:3});
 const result=await task;
 assert.deepEqual(result.record.results,['acknowledged','rejected','acknowledged']);
 assert.equal(result.storageFailed,false);assert.equal(saved.length,4);
 assert.equal(assessCoordinatedClose(result.record,flat,terminal,flat),'verified-flat');
 assert.equal(assessCoordinatedClose(result.record,flat,terminal.slice(1),flat),'unresolved');
 assert.equal(assessCoordinatedClose(result.record,flat,terminal,{...flat,orders:[c.orders[0]]}),'unresolved');
 assert.equal(assessCoordinatedClose(result.record,flat,terminal,{...flat,positions:[c.positions[0]]}),'unresolved');
});
test('unknown response, competing fill and residual order are never normal success or replay',async()=>{
 const {c,key,flat,terminal}=fixture(),sent=[];
 const result=await dispatchCoordinatedClose({context:c,reviewedKey:key,active:()=>true,authorize:async()=>true,now,persist:()=>true,
  send:async route=>{sent.push(route);if(route==='Position/closeContract')throw Error('lost response');return {success:true,errorCode:0};}});
 assert.equal(sent.length,3);assert.equal(result.record.results[0],'unknown');
 assert.equal(assessCoordinatedClose(result.record,flat,terminal,flat),'flat-needs-recovery');
 const ack={...result.record,results:['acknowledged','acknowledged','acknowledged']};
 assert.equal(assessCoordinatedClose(ack,flat,[{...terminal[0],status:2,fillVolume:1},terminal[1]],flat),'flat-needs-recovery');
 assert.equal(assessCoordinatedClose(ack,{...flat,orders:[c.orders[1]]},terminal,flat),'unresolved');
 assert.equal(assessCoordinatedClose({...ack,requests:[...ack.requests].reverse()},flat,terminal,flat),'unresolved');
 assert.equal(sent.length,3);
});
test('preflight failures send nothing, storage failure after dispatch cannot cause retries',async()=>{
 const {c,key}=fixture();let sent=0;
 const base={context:c,reviewedKey:key,active:()=>true,authorize:async()=>true,now,persist:()=>true,send:async()=>{sent++;return {success:true,errorCode:0};}};
 await assert.rejects(dispatchCoordinatedClose({...base,authorize:async()=>false}),/No order sent/);
 await assert.rejects(dispatchCoordinatedClose({...base,persist:()=>false}),/No order sent/);
 await assert.rejects(dispatchCoordinatedClose({...base,active:()=>false}),/No order sent/);
 assert.equal(sent,0);
 let saves=0;
 const result=await dispatchCoordinatedClose({...base,persist:()=>++saves===1});
 assert.equal(sent,3);assert.equal(result.storageFailed,true);
});

test('coordinator integrates with guarded engine record and read-only recovery without resending',async()=>{
 const {createPracticeExecution,validRecoveryRecord}=require('./projectxPracticeExecution');
 const {nativeCloseState,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
 const {validCoordinatedRecovery}=require('./practiceCoordinatedCloseExperiment');
 const {c,flat,terminal}=fixture(),v=nativeCloseState(c,null),request={positionId:v.position.providerId,bookKey:nativeCloseBookKey(v.position,v.orders)};
 let current=c,stored=null,sends=0,clears=0;
 const options={read:async()=>current,durable:true,now,verifyNativeClose:async()=>true,authorizeMutation:async()=>true,
 beforeSend:r=>{assert.equal(stored,null);stored=r;},onAcknowledged:r=>{assert.ok(stored);stored=r;},onVerified:()=>{clears++;stored=null;},readProtectedCloseEvidence:async()=>terminal,
 send:async()=>{assert.ok(validCoordinatedRecovery(stored));sends++;return {success:true,errorCode:0};}};
 const engine=createPracticeExecution(options);
 await engine.coordinatedCloseExperiment(request);
 assert.equal(sends,3);assert.equal(engine.locked(),true);
 assert.equal(validRecoveryRecord(stored,accountId,contractId,now()),true);
 assert.equal(validRecoveryRecord({...stored,coordinatedClose:{...stored.coordinatedClose,requests:stored.coordinatedClose.requests.slice(1)}},accountId,contractId,now()),false);
 assert.equal((await engine.reconcile({release:true})).locked,true);
 await assert.rejects(engine.coordinatedCloseExperiment(request),/locked/);
 current=flat;
 const recovered=createPracticeExecution({...options,recovery:stored});
 const r=await recovered.reconcile({release:true});
 assert.equal(r.outcome,'protected-flat-confirmed');assert.equal(r.locked,false);
 assert.equal(recovered.diagnostic().coordinatedClose,true);assert.equal(sends,3);assert.equal(clears,1);
});

function twoUnitFixture(side=0){
 const c=context(side),other=c.orders.map(o=>({...o,id:o.id+10,parentOrderId:20,linkedOrderId:o.linkedOrderId==null?null:o.linkedOrderId+10,...(o.type===1?{limitPrice:o.limitPrice+(side===0?10:-10)}:{stopPrice:o.stopPrice+(side===0?-10:10)})}));
 c.positions[0].size=2;c.orders.push(...other);
 const survivor={...c,positions:[{...c.positions[0],size:1,averagePrice:3000.2}],orders:other},evidence=[...c.orders.slice(0,2).map(o=>({...o,status:3})),...other];
 return {c,survivor,evidence,key:fingerprint(c)};
}
test('P2 explicitly selects one of two exact pairs and records a partial close; pending response is not rejection',async()=>{
 const {classifyResponse,validCoordinatedRecovery,coordinatedRecoveryRecord,coordinatedReductionMatches}=require('./practiceCoordinatedCloseExperiment');
 for(const side of [0,1]){
  const {c,survivor,evidence,key}=twoUnitFixture(side);
  assert.equal(planCoordinatedClose(c,key),null);
  assert.equal(planCoordinatedClose(c,key,11),null);
  const plan=planCoordinatedClose(c,key,12);
  assert.deepEqual(plan.requests,[{route:'Position/partialCloseContract',body:{accountId,contractId,size:1}},{route:'Order/cancel',body:{accountId,orderId:12}},{route:'Order/cancel',body:{accountId,orderId:11}}]);
  const result=await dispatchCoordinatedClose({context:c,reviewedKey:key,retireTargetId:12,active:()=>true,authorize:async()=>true,now,persist:()=>true,send:async route=>({success:false,errorCode:route==='Position/partialCloseContract'?7:4})});
  assert.deepEqual(result.record.results,['pending','pending','pending']);
  const pending=coordinatedRecoveryRecord(result.record);
  assert.equal(validCoordinatedRecovery(pending),true);
  assert.equal(coordinatedReductionMatches(pending,survivor,evidence,true),false);
  const ack=coordinatedRecoveryRecord({...result.record,results:['acknowledged','acknowledged','acknowledged']});
  assert.equal(coordinatedReductionMatches(ack,survivor,evidence,true),true);
  assert.equal(coordinatedReductionMatches(ack,survivor,evidence,false),false);
  const wrong={...survivor,orders:c.orders.slice(0,2)},wrongEvidence=c.orders.map(o=>({...o,status:o.parentOrderId===20?3:1}));
  assert.equal(coordinatedReductionMatches(ack,wrong,wrongEvidence,true),false);
  assert.equal(coordinatedReductionMatches(ack,{...survivor,orders:survivor.orders.map(o=>o.type===1?{...o,limitPrice:o.limitPrice+1}:o)},evidence,true),false);
  assert.equal(coordinatedReductionMatches(ack,survivor,evidence.map(o=>o.id===11?{...o,status:2,fillVolume:1}:o),true),false);
  assert.equal(validCoordinatedRecovery({...ack,coordinatedClose:{...ack.coordinatedClose,requests:[ack.coordinatedClose.requests[0],ack.coordinatedClose.requests[1],{route:'Order/cancel',body:{accountId,orderId:21}}]}}),false);
 }
 assert.equal(classifyResponse('Position/closeContract',{success:false,errorCode:6}),'pending');
 assert.equal(classifyResponse('Order/cancel',{success:false,errorCode:4}),'pending');
 assert.equal(classifyResponse('Position/partialCloseContract',{success:false,errorCode:6}),'rejected');
});
test('P2 engine requires closing trade and exact surviving pair before release, recovers without another send',async()=>{
 const {createPracticeExecution,validRecoveryRecord}=require('./projectxPracticeExecution');
 const {nativeCloseState,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
 const {c,survivor,evidence}=twoUnitFixture(),view=nativeCloseState(c,null),request={positionId:view.position.providerId,bookKey:nativeCloseBookKey(view.position,view.orders),retireTargetId:12};
 let current=c,stored=null,sent=[],trades=false,clears=0;
 const options={read:async()=>current,durable:true,now,verifyNativeClose:async()=>true,authorizeMutation:async()=>true,
 beforeSend:r=>{assert.equal(stored,null);stored=r;},onAcknowledged:r=>{stored=r;},onVerified:()=>{clears++;stored=null;},readProtectedCloseEvidence:async()=>evidence,readReductionEvidence:async()=>trades,
 send:async(route,body)=>{assert.ok(validRecoveryRecord(stored,accountId,contractId,now()));sent.push({route,body});return {success:true,errorCode:0};}};
 const engine=createPracticeExecution(options);
 await engine.coordinatedCloseExperiment(request);
 assert.equal(sent.length,3);assert.equal(engine.locked(),true);
 current=survivor;
 assert.equal((await engine.reconcile({release:true})).locked,true);
 trades=true;
 const recovered=createPracticeExecution({...options,recovery:stored});
 const r=await recovered.reconcile({release:true});
 assert.equal(r.outcome,'protected-reduced');assert.equal(r.locked,false);assert.equal(recovered.diagnostic().currentQuantity,1);assert.equal(sent.length,3);assert.equal(clears,1);
});
