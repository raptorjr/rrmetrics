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

test('P2 post-dispatch market identity plus exact provider order lookup tolerates forward source clock without accepting a competing fill',async()=>{
 const {coordinatedReductionReceipt,verifyCoordinatedReductionReceipt,captureOrderWatermark}=require('./practiceStreamReceipt');
 const {coordinatedRecoveryRecord}=require('./practiceCoordinatedCloseExperiment');
 const {c,key}=twoUnitFixture();
 const plan=planCoordinatedClose(c,key,12),at=100000;
 const ack=coordinatedRecoveryRecord({...plan,sentAt:at,results:['acknowledged','acknowledged','acknowledged']});
 const generation={},before={mode:'websocket',userStream:'User WebSocket connected',stale:false,baselineReady:true,unsafe:false,generation,orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0,diagnostics:{rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0,lastRelayAt:at},orderBarrier:10};
 const watermark=captureOrderWatermark(before,ack),side=c.positions[0].type===1?'Sell':'Buy';
 const market={id:77,accountId,contractId,status:2,seq:13,receivedAt:at+300,updatedAt:at+1400,details:{type:2,side,size:1,fillVolume:1}};
 const cancelled=c.orders.filter(o=>[11,12].includes(o.id)).map((o,i)=>({id:o.id,accountId,contractId,status:3,seq:11+i,receivedAt:at+300,updatedAt:at+1410,details:{...o,side,fillVolume:0}}));
 const rows=[...cancelled,market],row={id:77,accountId,contractId,type:2,side:c.positions[0].type===1?1:0,size:1,status:2,fillVolume:1,filledPrice:3000,updateTimestamp:new Date(market.updatedAt).toISOString()};
 let view={...before,orderBarrier:13,getOrderReceiptsAfter:()=>rows};
 const clock=()=>at+850;
 assert.ok(market.updatedAt>clock(),'legacy browser upper timestamp excludes this provider order');
 assert.deepEqual(coordinatedReductionReceipt(view,watermark,ack,clock()),{status:'matched',orderId:77,updatedAt:market.updatedAt,sequence:13});
 let lookups=0;
 const verify=()=>verifyCoordinatedReductionReceipt({getView:()=>view,watermark,ack,lookup:async id=>{lookups++;assert.equal(id,77);return row;},now:clock});
 assert.equal(await verify(),'matched');assert.equal(lookups,1);
 for(const altered of [[...rows,{...market,id:78,seq:14}],[...cancelled,{...market,details:{...market.details,fillVolume:0}}],[...cancelled,{...market,contractId:'CON.F.US.MNQ.H27'}],[...cancelled,{...market,receivedAt:at-1}],[...cancelled,{...market,id:21}],[{...cancelled[0],status:2,details:{...cancelled[0].details,fillVolume:1}},cancelled[1],market]]){
  view={...view,orderBarrier:14,getOrderReceiptsAfter:()=>altered};assert.equal(await verify(),'conflict');
 }
 assert.equal(lookups,1);
 view={...before,orderBarrier:13,getOrderReceiptsAfter:()=>rows};
 for(const bad of [{...row,fillVolume:0},{...row,accountId:99},{...row,parentOrderId:20},{...row,updateTimestamp:new Date(at).toISOString()}])assert.equal(await verifyCoordinatedReductionReceipt({getView:()=>view,watermark,ack,lookup:async()=>bad,now:clock}),'conflict');
 assert.equal(await verifyCoordinatedReductionReceipt({getView:()=>view,watermark,ack,lookup:async()=>{view={...view,generation:{}};return row;},now:clock}),'conflict');
});

test('coordinated close reuses reviewed baseline only with fresh parent and complete book confirmation; changed book sends nothing',async()=>{
 const {createPracticeExecution}=require('./projectxPracticeExecution'),{nativeCloseState,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
 const {c}=fixture(),v=nativeCloseState(c,null),request={positionId:v.position.providerId,bookKey:nativeCloseBookKey(v.position,v.orders)};
 for(const mode of ['warm','cold','changed','ineligible']){
  let reads=0,checks=0,sends=0,stored=null;
  const engine=createPracticeExecution({durable:true,now,read:async()=>{reads++;return c;},verifyNativeClose:async()=>{checks++;return true;},coordinatedBaseline:()=>mode==='cold'?null:c,confirmCoordinatedState:async b=>{checks++;assert.equal(b,c);return mode==='changed'?{...c,orders:[{...c.orders[0],stopPrice:2989},c.orders[1]]}:mode==='ineligible'?{...c,accounts:[{...c.accounts[0],canTrade:false}]}:c;},
   authorizeMutation:async()=>true,beforeSend:r=>{stored=r;},onAcknowledged:r=>{stored=r;},send:async()=>{assert.ok(stored);sends++;return {success:true,errorCode:0};}});
  if(['changed','ineligible'].includes(mode)){await assert.rejects(engine.coordinatedCloseExperiment(request),/changed/);assert.equal(sends,0);assert.equal(stored,null);}
  else{const r=await engine.coordinatedCloseExperiment(request);assert.equal(r.acknowledged,true);assert.equal(r.preflightSource,mode==='warm'?'reviewed-rest':'rest');assert.ok(Number.isFinite(r.timings.providerMs));assert.equal(sends,3);}
  assert.equal(reads,mode==='cold'?1:0);assert.equal(checks,1);
 }
});
test('coordinated first verification overlaps exact selected terminal rows and complete book; still requires closing order proof and stable final survivor',async()=>{
 const {createPracticeExecution}=require('./projectxPracticeExecution'),{nativeCloseState,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
 for(const mode of ['success','wrong-survivor','missing-trade','changed-final','child-fill','missing-terminal','full-close']){
  const partial=mode!=='full-close',f=partial?twoUnitFixture():fixture(),{c}=f,view=nativeCloseState(c,null),request={positionId:view.position.providerId,bookKey:nativeCloseBookKey(view.position,view.orders),...(partial?{retireTargetId:12}:{})};
  let state=c,reads=0,checks=0,sends=0,clears=0,lookupStarted=false,bookStarted=false,verify=false;
  const terminal=(partial?f.evidence.slice(0,2):f.terminal).map(o=>mode==='child-fill'&&o.id===11?{...o,status:2,fillVolume:1}:o);
  const survivor=partial?f.survivor:f.flat;
  const engine=createPracticeExecution({durable:true,nativeSnapshotEvidence:true,now,read:async()=>{if(verify){bookStarted=true;reads++;if(reads===1)assert.ok(lookupStarted);if(mode==='changed-final'&&reads===2)return {...state,orders:state.orders.map(o=>o.type===1?{...o,limitPrice:o.limitPrice+1}:o)};}return state;},verifyNativeClose:async()=>true,
   readCoordinatedTerminalEvidence:async()=>{lookupStarted=true;await Promise.resolve();assert.ok(bookStarted);return mode==='missing-terminal'?terminal.slice(1):terminal;},
   readProtectedCloseEvidence:async()=>{throw Error('Duplicate evidence read');},readReductionEvidence:async()=>{checks++;return mode!=='missing-trade';},authorizeMutation:async()=>true,beforeSend:()=>{},onAcknowledged:()=>{},onVerified:()=>clears++,send:async()=>{sends++;return {success:true,errorCode:0};}});
  await engine.coordinatedCloseExperiment(request);verify=true;state=mode==='wrong-survivor'?{...survivor,orders:c.orders.slice(0,2)}:survivor;
  const result=await engine.reconcile({release:true}),passed=['success','full-close'].includes(mode);
  assert.equal(result.locked,!passed,mode);assert.equal(result.outcome,passed?(partial?'protected-reduced':'protected-flat-confirmed'):null,mode);
  assert.equal(sends,3);assert.equal(clears,passed?1:0);
  assert.equal(reads,['success','changed-final','full-close'].includes(mode)?2:1,mode);
  assert.equal(checks,['success','changed-final','missing-trade'].includes(mode)?1:0,mode);
 }
});

test('coordinated fast reviewed book uses one authorization and three durable writes, or independently confirms exact changed stream fallback',async()=>{
 const {createPracticeExecution}=require('./projectxPracticeExecution'),{nativeCloseState,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
 const {c}=fixture(),v=nativeCloseState(c,null),request={positionId:v.position.providerId,bookKey:nativeCloseBookKey(v.position,v.orders)};
 for(const mode of ['warm','cold','changed-after-auth','mismatch-after-auth','parent-invalid']){
  let valid=mode!=='cold',checks=0,rest=0,sends=0,auths=0,stored=null;
  const engine=createPracticeExecution({durable:true,now,read:async()=>{assert.fail('Unexpected baseline read');},coordinatedBaseline:()=>c,nativeReviewedFast:()=>({context:c,valid:()=>valid}),verifyReviewedParents:async(ctx,kind)=>{checks++;assert.equal(ctx,c);assert.equal(kind,'coordinated');return mode!=='parent-invalid';},
   confirmCoordinatedState:async()=>{rest++;return mode==='mismatch-after-auth'?{...c,orders:[{...c.orders[0],stopPrice:2989},c.orders[1]]}:c;},
   authorizeMutation:async()=>{auths++;if(mode.endsWith('after-auth'))valid=false;return true;},beforeSend:r=>{stored=r;},onAcknowledged:r=>{stored=r;},send:async()=>{assert.ok(stored);sends++;return {success:true,errorCode:0};}});
  if(['parent-invalid','mismatch-after-auth'].includes(mode)){await assert.rejects(engine.coordinatedCloseExperiment(request),/changed/);assert.equal(stored,null);assert.equal(sends,0);}
  else{const r=await engine.coordinatedCloseExperiment(request);assert.equal(r.preflightSource,mode==='warm'?'websocket-anchored':'reviewed-rest');assert.equal(sends,3);}
  assert.equal(checks,mode==='cold'?0:1);
  assert.equal(rest,['cold','changed-after-auth','mismatch-after-auth'].includes(mode)?1:0);
  assert.equal(auths,mode==='parent-invalid'?0:1);
 }
});

test('coordinated reduction overlaps exact closing-market proof without releasing before stable final book',async()=>{
 const {createPracticeExecution}=require('./projectxPracticeExecution'),{nativeCloseState,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
 for(const mode of ['matched','awaiting','unavailable','conflict','changed-final','wrong-child','missing-late-proof']){
  const f=twoUnitFixture(),{c}=f,v=nativeCloseState(c,null),request={positionId:v.position.providerId,bookKey:nativeCloseBookKey(v.position,v.orders),retireTargetId:12};
  let verifying=false,reads=0,late=0,sends=0,clears=0;const events=[];
  const status=['changed-final','wrong-child'].includes(mode)?'matched':mode==='missing-late-proof'?'awaiting':mode;
  const engine=createPracticeExecution({durable:true,nativeSnapshotEvidence:true,now,verifyNativeClose:async()=>true,
   read:async()=>{if(!verifying)return c;events.push('book-'+ ++reads);if(mode==='changed-final'&&reads===2)return {...f.survivor,orders:f.survivor.orders.map(o=>o.type===1?{...o,limitPrice:o.limitPrice+1}:o)};return f.survivor;},
   readCoordinatedTerminalEvidence:async()=>{events.push('children');return f.evidence.slice(0,2).map(o=>mode==='wrong-child'&&o.id===11?{...o,status:2,fillVolume:1}:o);},
   readEarlyReductionEvidence:async()=>{events.push('market-start');await Promise.resolve();assert.ok(events.includes('book-1'));assert.ok(events.includes('children'));events.push('market-end');return status;},
   readReductionEvidence:async()=>{late++;return mode!=='missing-late-proof';},authorizeMutation:async()=>true,beforeSend:()=>{},onAcknowledged:()=>{},onVerified:()=>clears++,send:async()=>{sends++;return {success:true,errorCode:0};}});
  await engine.coordinatedCloseExperiment(request);verifying=true;
  const result=await engine.reconcile({release:true}),passed=['matched','awaiting','unavailable'].includes(mode);
  assert.equal(result.locked,!passed,mode);assert.equal(result.outcome,passed?'protected-reduced':null,mode);
  assert.equal(sends,3);assert.equal(clears,passed?1:0);assert.equal(late,['awaiting','unavailable','missing-late-proof'].includes(mode)?1:0,mode);
  assert.equal(reads,passed||mode==='changed-final'?2:1,mode);
  if(reads===2)assert.ok(events.indexOf('market-end')<events.indexOf('book-2'));
 }
});


test('explicit two-unit coordinated full close persists all five exact intents and proves every child cancelled',async()=>{
 const {validCoordinatedRecovery,coordinatedRecoveryRecord}=require('./practiceCoordinatedCloseExperiment');
 for(const side of [0,1]){
  const {c,key}=twoUnitFixture(side),flat={...c,positions:[],orders:[]},terminal=c.orders.map(o=>({...o,status:3}));
  assert.equal(planCoordinatedClose(c,key),null);
  const plan=planCoordinatedClose(c,key,null,2);
  assert.equal(plan.schema,'rr-native-coordinated-multi-close-v3');
  assert.deepEqual(plan.requests,[{route:'Position/closeContract',body:{accountId,contractId}},...[12,11,22,21].map(orderId=>({route:'Order/cancel',body:{accountId,orderId}}))]);
  const saved=[],sent=[],resolvers=[];
  const pending=dispatchCoordinatedClose({context:c,reviewedKey:key,fullQuantity:2,active:()=>true,authorize:async()=>true,now,
   persist:r=>{saved.push(r);return true;},send:(route,body)=>{assert.deepEqual(saved[0].results,Array(5).fill('pending'));sent.push({route,body});return new Promise(resolve=>resolvers.push(resolve));}});
  await Promise.resolve();await Promise.resolve();
  assert.equal(sent.length,5);assert.equal(saved.length,1);
  for(const resolve of resolvers.reverse())resolve({success:true,errorCode:0});
  const result=await pending,r=result.record,ack=coordinatedRecoveryRecord(r);
  assert.equal(saved.length,6);assert.equal(validCoordinatedRecovery(ack),true);
  assert.equal(assessCoordinatedClose(r,flat,terminal,flat),'verified-flat');
  assert.equal(assessCoordinatedClose(r,flat,terminal.slice(1),flat),'unresolved');
  assert.equal(assessCoordinatedClose(r,flat,[{...terminal[0],status:2,fillVolume:1},...terminal.slice(1)],flat),'flat-needs-recovery');
  assert.equal(assessCoordinatedClose({...r,results:['unknown',...r.results.slice(1)]},flat,terminal,flat),'flat-needs-recovery');
  assert.equal(assessCoordinatedClose(r,flat,terminal,{...flat,orders:[c.orders[3]]}),'unresolved');
  assert.equal(validCoordinatedRecovery({...ack,coordinatedClose:{...ack.coordinatedClose,results:ack.coordinatedClose.results.slice(1)}}),false);
  assert.equal(validCoordinatedRecovery({...ack,coordinatedClose:{...ack.coordinatedClose,requests:ack.coordinatedClose.requests.slice(0,3)}}),false);
  assert.equal(validCoordinatedRecovery({...ack,coordinatedClose:{...ack.coordinatedClose,schema:'rr-native-coordinated-close-v1'}}),false);
 }
});

test('ordinary two-unit full close engine requires exact reviewed book, independent final flat book and exact terminal evidence',async()=>{
 const {createPracticeExecution,validRecoveryRecord}=require('./projectxPracticeExecution');
 const {nativeCloseState,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
 const {scenarioBookKey}=require('./practiceAutomatedScenario');
 const {c}=twoUnitFixture(),view=nativeCloseState(c,null),flat={...c,positions:[],orders:[]},terminal=c.orders.map(o=>({...o,status:3}));
 const request={positionId:view.position.providerId,quantity:2,bookKey:nativeCloseBookKey(view.position,view.orders),scenarioBookKey:scenarioBookKey(c)};
 assert.ok(request.scenarioBookKey);
 let current=c,stored=null,sends=0,clears=0;
 const options={read:async()=>current,durable:true,now,verifyNativeClose:async()=>true,authorizeMutation:async()=>true,
  beforeSend:r=>{assert.equal(stored,null);stored=r;},onAcknowledged:r=>{stored=r;},onVerified:()=>{clears++;stored=null;},readProtectedCloseEvidence:async()=>terminal,
  send:async()=>{assert.ok(validRecoveryRecord(stored,accountId,contractId,now()));sends++;return {success:true,errorCode:0};}};
 const engine=createPracticeExecution(options);
 const {scenarioBookKey:ignored,...ordinary}=request;
 await assert.rejects(engine.coordinatedCloseExperiment({...ordinary,bookKey:'changed'}),/book changed/);
 await assert.rejects(engine.coordinatedCloseExperiment({...request,scenarioBookKey:'changed'}),/book changed/);
 await assert.rejects(engine.coordinatedCloseExperiment({...ordinary,quantity:3}),/quantity changed/);
 assert.equal(sends,0);
 await engine.coordinatedCloseExperiment(ordinary);
 assert.equal(sends,5);assert.equal(engine.locked(),true);assert.equal(validRecoveryRecord(stored,accountId,contractId,now()),true);
 assert.equal((await engine.reconcile({release:true})).locked,true);
 current=flat;
 const recovered=createPracticeExecution({...options,recovery:stored});
 const result=await recovered.reconcile({release:true});assert.equal(result.outcome,'protected-flat-confirmed');assert.equal(result.locked,false);assert.equal(sends,5);assert.equal(clears,1);
});

test('two-unit coordinated snapshot verification never releases before every exact child and final book agree',async()=>{
 const {createPracticeExecution}=require('./projectxPracticeExecution'),{nativeCloseState,nativeCloseBookKey}=require('./practiceNormalNativeEntry'),{scenarioBookKey}=require('./practiceAutomatedScenario');
 for(const mode of ['success','missing-child','competing-fill','changed-final']){
  const {c}=twoUnitFixture(),v=nativeCloseState(c,null),flat={...c,positions:[],orders:[]},terminal=c.orders.map(o=>({...o,status:3}));
  const request={positionId:v.position.providerId,quantity:2,bookKey:nativeCloseBookKey(v.position,v.orders),scenarioBookKey:scenarioBookKey(c)};
  let verifying=false,reads=0,sends=0,clears=0;
  const engine=createPracticeExecution({durable:true,nativeSnapshotEvidence:true,now,verifyNativeClose:async()=>true,
   read:async()=>{if(!verifying)return c;reads++;return mode==='changed-final'&&reads===2?{...flat,orders:[c.orders[0]]}:flat;},
   readCoordinatedTerminalEvidence:async()=>mode==='missing-child'?terminal.slice(1):mode==='competing-fill'?[{...terminal[0],status:2,fillVolume:1},...terminal.slice(1)]:terminal,
   authorizeMutation:async()=>true,beforeSend:()=>{},onAcknowledged:()=>{},onVerified:()=>clears++,send:async()=>{sends++;return {success:true,errorCode:0};}});
  await engine.coordinatedCloseExperiment(request);verifying=true;
  const r=await engine.reconcile({release:true});
  assert.equal(r.locked,mode!=='success',mode);assert.equal(r.outcome,mode==='success'?'protected-flat-confirmed':null,mode);
  assert.equal(sends,5);assert.equal(clears,mode==='success'?1:0);
  if(mode==='success'||mode==='changed-final')assert.equal(reads,2);
 }
});


test('coordinated terminal history retains creation times as read-only evidence and uses one complete scoped query',async()=>{
 const {readNativeOrderSet}=require('./practiceNativeOrderReads');
 const {coordinatedRecoveryRecord,validCoordinatedRecovery}=require('./practiceCoordinatedCloseExperiment');
 const {c}=twoUnitFixture();
 const stamp=new Date(now()-20000).toISOString();
 c.orders=c.orders.map(o=>({...o,creationTimestamp:stamp}));
 for(const partial of [false,true]){
  const plan=planCoordinatedClose(c,fingerprint(c),partial?12:null,partial?1:2);
  const ack=coordinatedRecoveryRecord({...plan,sentAt:now(),results:plan.requests.map(()=> 'acknowledged')});
  assert.equal(validCoordinatedRecovery(ack),true);
  assert.ok(ack.context.orders.every(o=>o.creationTimestamp===stamp));
  const ids=ack.coordinatedClose.requests.slice(1).map(r=>r.body.orderId),terminal=c.orders.filter(o=>ids.includes(o.id)).map(o=>({...o,status:3}));
  for(const mode of ['complete','missing','truncated','working','filled','wrong-scope','duplicate','query-error','no-time']){
   let queries=0,lookups=0;
   const ctx=mode==='no-time'?{...ack.context,orders:ack.context.orders.map(({creationTimestamp,...rest})=>rest)}:ack.context;
   const read=()=>readNativeOrderSet({context:ctx,ids,terminal:true,now,query:async body=>{
    queries++;assert.equal(body.filter.accountId,accountId);assert.equal(body.filter.contractId,contractId);
    assert.ok(Date.parse(body.filter.createdAfter)<Date.parse(stamp));assert.equal(body.includeTotalCount,true);
    if(mode==='query-error')throw Error('offline');
    let orders=terminal.slice().reverse();
    if(mode==='missing')orders=orders.slice(1);
    if(mode==='working')orders[0]={...orders[0],status:1};
    if(mode==='filled')orders[0]={...orders[0],status:2,fillVolume:1};
    if(mode==='wrong-scope')orders[0]={...orders[0],accountId:88};
    if(mode==='duplicate')orders.push(orders[0]);
    return {orders,totalCount:orders.length+(mode==='truncated'?1:0)};
   },lookup:async id=>{lookups++;return terminal.find(o=>o.id===id);}});
   if(['wrong-scope','duplicate','query-error'].includes(mode)){await assert.rejects(read);assert.equal(lookups,0);}
   else{
    const rows=await read();assert.deepEqual(rows.map(o=>o.id),ids);
    assert.equal(lookups,['missing','truncated','working','no-time'].includes(mode)?ids.length:0);
    assert.equal(rows.some(o=>o.status===2),mode==='filled');
   }
   assert.equal(queries,mode==='no-time'?0:1);
  }
 }
});
