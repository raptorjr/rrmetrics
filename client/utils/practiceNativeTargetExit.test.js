const {test}=require('node:test');
const assert=require('node:assert/strict');
const {targetGroup,targetPriceValid,assessTarget,targetDiagnostic}=require('./practiceNativeGroupClose');
const {preparePracticeCommand,createPracticeExecution,validRecoveryRecord}=require('./projectxPracticeExecution');
const accountId=17,contractId='CON.F.US.MGC.G27',tickSize=.1;
const sentAt=Date.parse('2026-12-11T09:00:00Z'),stamp=new Date(sentAt).toISOString();
const scope={accountId,contractId,tickSize,activeContract:true,accounts:[{id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true}]};
function fixture(short=false,count=2){
 const side=short?0:1,limit=short?3780.5:3779.5,oldLimit=short?3770:3790;
 const pairs=Array.from({length:count},(_,i)=>{
  const parentOrderId=10*(i+1);
  const base={accountId,contractId,parentOrderId,side,size:1,status:1,fillVolume:0,updateTimestamp:stamp};
  return [{...base,id:parentOrderId+1,type:4,stopPrice:short?3790:3770,linkedOrderId:null},{...base,id:parentOrderId+2,type:1,limitPrice:oldLimit,linkedOrderId:parentOrderId+1}];
 });
 const position={accountId,contractId,id:77,type:short?2:1,size:count,averagePrice:3780};
 const original={...scope,positions:[position],orders:pairs.flat()};
 const after={...original,positions:count>1?[{...position,size:count-1,averagePrice:3780.1}]:[],orders:pairs.slice(1).flat()};
 const action={kind:'nativeTargetExit',positionId:77,orderId:12,expectedPrice:oldLimit,price:limit,marketPrice:3780,nativeBracketConfirmed:true};
 const command=preparePracticeCommand(action,original);
 const ack={command,context:original,sentAt,orderId:12,acknowledged:true};
 const evidence=[{...pairs[0][0],status:3},{...pairs[0][1],status:2,fillVolume:1,limitPrice:limit,filledPrice:3780},...after.orders];
 return {original,after,action,command,ack,evidence,limit};
}
test('explicit target exit permits only one linked exact TP and a bounded limit for either position side',()=>{
 for(const short of [false,true]){
  const f=fixture(short),{original,action,command}=f;
  assert.deepEqual(command,{route:'Order/modify',body:{accountId,orderId:12,limitPrice:f.limit},protectedClose:true,nativeTargetExit:true});
  assert.equal(validRecoveryRecord(f.ack,accountId,contractId,sentAt),true);
  assert.equal(validRecoveryRecord({...f.ack,orderId:11},accountId,contractId,sentAt),false);
  for(const changed of [{nativeBracketConfirmed:false},{orderId:11},{positionId:78},{expectedPrice:3780},{price:3780},{price:short?3791:3769},{price:short?3783:3777}]){
   assert.throws(()=>preparePracticeCommand({...action,...changed},original));
  }
  for(const changed of [{activeContract:false},{orders:original.orders.slice(1)},{orders:original.orders.map(o=>({...o,linkedOrderId:null}))},{positions:[...original.positions,{...original.positions[0],id:78}]},{accounts:[{...scope.accounts[0],name:'XFA'}]}])assert.throws(()=>preparePracticeCommand(action,{...original,...changed}));
  assert.equal(targetPriceValid(original,command.body,NaN),false);
  assert.equal(targetPriceValid(original,command.body,short?3781:3779),false);
  assert.equal(targetGroup(original,{...command.body,size:1}),null);
 }
});
test('native target fill and exact sibling cancellation are required, with every surviving group unchanged',()=>{
 for(const short of [false,true])for(const count of [1,2,3]){
  const f=fixture(short,count);
  assert.deepEqual(assessTarget(f.ack,f.after,f.evidence),{survivingGroups:count-1,targetFilled:true,siblingCancelled:true});
  assert.equal(assessTarget(f.ack,f.original,f.evidence),null);
  assert.equal(assessTarget({...f.ack,acknowledged:false},f.after,f.evidence),null);
  const variants=[{...f.evidence[1],limitPrice:short?3780.6:3779.4},{...f.evidence[1],status:1,fillVolume:0},{...f.evidence[1],parentOrderId:99},{...f.evidence[1],filledPrice:short?3781:3779}];
  for(const row of variants)assert.equal(assessTarget(f.ack,f.after,[f.evidence[0],row,...f.evidence.slice(2)]),null);
  assert.equal(assessTarget(f.ack,f.after,[{...f.evidence[0],status:2,fillVolume:1},...f.evidence.slice(1)]),null);
  assert.equal(assessTarget(f.ack,{...f.after,orders:[...f.after.orders,f.original.orders[0]]},f.evidence),null);
  if(count>1){
   const changed={...f.after,orders:f.after.orders.map((o,i)=>i===0?{...o,stopPrice:o.stopPrice+.1}:o)};
   assert.equal(assessTarget(f.ack,changed,f.evidence),null);
  }
  const diag=targetDiagnostic(f.ack,f.after,f.evidence);
  assert.equal(diag.singlePairExitObserved,true);assert.equal(diag.targetStatus,2);assert.equal(diag.siblingStatus,3);assert.equal(diag.verifiedGroups,count-1);
 }
});
test('guarded target experiment sends once, locks while unfilled, releases only after confirmed exact lifecycle',async()=>{
 const f=fixture();let state=f.original,evidence=f.original.orders,market=3780,sends=0,clears=0,lookups=0;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,verifyNativeClose:async()=>{lookups++;return true;},getTrailMarketPrice:()=>market,readProtectedCloseEvidence:async()=>evidence,send:async(route,body)=>{sends++;assert.equal(route,'Order/modify');assert.deepEqual(body,f.command.body);return {success:true,errorCode:0};},onVerified:()=>clears++});
 const ticket=await engine.preview(f.action);
 assert.equal(engine.requiresSafetyConfirmation(ticket),true);
 market=3779;await assert.rejects(engine.confirmPracticeCommand(ticket),/market changed/);assert.equal(sends,0);
 market=3780;const valid=await engine.preview(f.action);await engine.confirmPracticeCommand(valid);assert.equal(lookups,4);assert.equal(sends,1);
 assert.equal((await engine.reconcile({release:true})).locked,true);assert.equal(engine.diagnostic().singlePairExitObserved,false);
 await assert.rejects(engine.preview(f.action));
 state=f.after;evidence=f.evidence;
 const result=await engine.reconcile({release:true});
 assert.equal(result.outcome,'native-target-filled');assert.equal(result.locked,false);assert.equal(engine.diagnostic().singlePairExitObserved,true);assert.equal(sends,1);assert.equal(clears,1);
});
test('unknown or rejected target attempt requires exact whole-account flat cleanup without resending',async()=>{
 const f=fixture();let state={...f.original,positions:[]},evidence=f.original.orders,sends=0;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,recovery:{...f.ack,acknowledged:false},readProtectedCloseEvidence:async()=>evidence,send:async()=>{sends++;}});
 assert.equal((await engine.reconcile({release:true})).locked,true);
 await assert.rejects(engine.reviewFlatRecovery());
 state={...f.original,positions:[],orders:[]};evidence=f.original.orders.map(o=>({...o,status:3}));
 await engine.reviewFlatRecovery();await engine.confirmFlatRecovery();assert.equal(engine.locked(),false);assert.equal(sends,0);
});

test('native target diagnostic distinguishes original, missing, fill-price and numeric limit evidence',()=>{
 for(const short of [false,true]){
  const f=fixture(short);
  const row=f.evidence[1],old=f.original.orders.find(o=>o.id===row.id);
  const diag=patch=>targetDiagnostic(f.ack,f.after,[f.evidence[0],patch,...f.evidence.slice(2)]);
  const original=diag({...row,limitPrice:old.limitPrice});
  assert.equal(original.targetLimitRelation,'original');
  assert.equal(original.checks.targetFillWithinRequestedLimit,true);
  assert.equal(original.checks.targetIdentity,true);
  assert.equal(original.checks.siblingIdentity,true);
  assert.equal(original.checks.survivingPairsUnchanged,true);
  assert.equal(original.singlePairExitObserved,false);
  assert.equal(diag({...row,limitPrice:null}).targetLimitField,'null');
  const {limitPrice,...missing}=row;
  assert.equal(diag(missing).targetLimitField,'absent');
  const filled=diag({...row,limitPrice:row.filledPrice});
  assert.equal(filled.targetLimitRelation,'fill-price');assert.equal(filled.checks.terminalTargetPriceAccepted,true);assert.equal(filled.singlePairExitObserved,true);
  assert.equal(diag({...row,filledPrice:short?3781:3779}).checks.targetFillWithinRequestedLimit,false);
  assert.equal(diag({...row,limitPrice:row.limitPrice+1e-10}).targetLimitRelation,'requested-tick-equivalent');
  assert.equal(diag({...row,limitPrice:row.limitPrice+1e-10}).singlePairExitObserved,false);
  const changed=targetDiagnostic(f.ack,{...f.after,orders:f.after.orders.map((o,i)=>i===0?{...o,stopPrice:o.stopPrice+.1}:o)},f.evidence);
  assert.equal(changed.checks.survivingPairsUnchanged,false);
  assert.equal(JSON.stringify(original).includes(String(old.limitPrice)),false);
 }
});

test('observed terminal fill-price representation verifies only with the exact filled TP, matching native sibling, unchanged survivors and favorable tick-aligned execution',()=>{
 for(const short of [false,true])for(const count of [1,2,3]){
  const f=fixture(short,count),row=f.evidence[1],old=f.original.orders.find(o=>o.id===row.id);
  const exec=Number((f.limit+(short?-.4:.4)).toFixed(1)),filled={...row,limitPrice:exec,filledPrice:exec};
  const evidence=[f.evidence[0],filled,...f.evidence.slice(2)],check=(patch,state=f.after)=>assessTarget(f.ack,state,[f.evidence[0],{...filled,...patch},...f.evidence.slice(2)]);
  assert.deepEqual(assessTarget(f.ack,f.after,evidence),{survivingGroups:count-1,targetFilled:true,siblingCancelled:true});
  assert.equal(check({limitPrice:old.limitPrice,filledPrice:old.limitPrice}),null); // could be natural fill at original target
  const worse=Number((f.limit+(short?.1:-.1)).toFixed(1));
  assert.equal(check({limitPrice:worse,filledPrice:worse}),null);
  assert.equal(check({limitPrice:f.limit,filledPrice:worse}),null);
  assert.equal(check({limitPrice:exec+.025,filledPrice:exec+.025}),null);
  assert.equal(check({limitPrice:null}),null);
  assert.equal(check({limitPrice:old.limitPrice}),null);
  assert.equal(check({limitPrice:exec+(short?-.1:.1)}),null);
  assert.equal(check({status:1,fillVolume:0}),null);
  assert.equal(check({parentOrderId:999}),null);
  assert.equal(check({updateTimestamp:'2026-12-11T08:59:00Z'}),null);
  assert.equal(assessTarget(f.ack,f.after,[{...evidence[0],status:2,fillVolume:1},...evidence.slice(1)]),null);
  if(count>1){
   assert.equal(assessTarget(f.ack,{...f.after,positions:[],orders:[]},evidence),null); // later external cleanup is not original success
   const changed={...f.after,orders:f.after.orders.map((o,i)=>i===0?{...o,stopPrice:o.stopPrice+.1}:o)};
   assert.equal(assessTarget(f.ack,changed,evidence),null);
  }
 }
});

test('terminal limit between submitted and actual fill is valid for both directions only before the old target',()=>{
 for(const short of [false,true])for(const count of [1,2,3]){
  const f=fixture(short,count),row=f.evidence[1],old=f.original.orders.find(o=>o.id===row.id),sign=short?-1:1;
  const at=ticks=>Number((f.limit+sign*ticks*tickSize).toFixed(1));
  const filled={...row,limitPrice:at(11),filledPrice:at(12)};
  const evidence=[f.evidence[0],filled,...f.evidence.slice(2)],check=patch=>assessTarget(f.ack,f.after,[f.evidence[0],{...filled,...patch},...f.evidence.slice(2)]);
  assert.deepEqual(assessTarget(f.ack,f.after,evidence),{survivingGroups:count-1,targetFilled:true,siblingCancelled:true});
  assert.equal(targetDiagnostic(f.ack,f.after,evidence).targetLimitRelation,'between-requested-and-fill');
  assert.equal(check({limitPrice:at(13)}),null); // fill violates reported limit
  assert.equal(check({limitPrice:at(-1)}),null); // reported limit worse than requested
  assert.equal(check({filledPrice:at(-1)}),null);
  assert.equal(check({limitPrice:old.limitPrice,filledPrice:old.limitPrice}),null);
  assert.equal(check({filledPrice:old.limitPrice}),null); // cannot exclude natural old-target fill
  assert.equal(check({limitPrice:at(11)+.025}),null);
  assert.equal(check({filledPrice:null}),null);
  assert.equal(check({status:1,fillVolume:0}),null);
  assert.equal(check({linkedOrderId:999}),null);
  assert.equal(assessTarget(f.ack,f.after,[{...evidence[0],status:1},...evidence.slice(1)]),null);
  if(count>1){
   const changed={...f.after,orders:f.after.orders.map((o,i)=>i===0?{...o,stopPrice:o.stopPrice+.1}:o)};
   assert.equal(assessTarget(f.ack,changed,evidence),null);
  }
 }
});
test('read-only recovery can verify existing short reduction with intermediate terminal limit and no resubmission',async()=>{
 const f=fixture(true),evidence=[f.evidence[0],{...f.evidence[1],limitPrice:3779.4,filledPrice:3779.3},...f.evidence.slice(2)];let sends=0,clears=0;
 const engine=createPracticeExecution({read:async()=>f.after,now:()=>sentAt,durable:true,recovery:f.ack,readProtectedCloseEvidence:async()=>evidence,send:async()=>{sends++;},onVerified:()=>clears++});
 const result=await engine.reconcile({release:true});
 assert.equal(result.outcome,'native-target-filled');assert.equal(result.locked,false);assert.equal(engine.diagnostic().checks.terminalTargetPriceAccepted,true);assert.equal(engine.diagnostic().singlePairExitObserved,true);assert.equal(sends,0);assert.equal(clears,1);
});


// Exercise the production chart aggregate and drag-intent adapter, then
// the direct execution/reconciliation engine. No network or real provider.
test('chart quantity split followed by final target drag: long and short verify exact sibling cancellation before the next action',async()=>{
 const {projectLiveAccountOverlays}=require('./liveAccountOverlays');
 const {aggregateNativeUnitOrders,enableNativeUnitDrag,nativeMoveIntent}=require('./liveNativeUnitOverlays');
 const {chartTargetExitRequested}=require('./practiceNativeUnitMove');
 for(const short of [false,true]){
  const f=fixture(short,2);
  let state=f.original,evidence=state.orders,sends=[],clears=0;
  const chartBook=()=>{
   const snapshot={accountId,orderCoverage:'complete',error:null,
    positions:state.positions.map(p=>({...p,side:p.type===1?'Long':'Short'})),
    orders:state.orders.map(o=>({...o,side:o.side===0?'Buy':'Sell'}))};
   const book=projectLiveAccountOverlays({active:true,paperActive:false,state:{selected:String(accountId),accounts:[{id:accountId}],snapshot,sync:'current',stream:'connected'},markets:[{key:contractId,displaySymbol:'MGC'}]}).bySymbol.MGC;
   return enableNativeUnitDrag(aggregateNativeUnitOrders({book,snapshot,accountId,tickSize}),true);
  };
  const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3780,readProtectedCloseEvidence:async()=>evidence,send:async(route,body)=>{assert.equal(route,'Order/modify');sends.push({...body});return {success:true,errorCode:0};},onVerified:()=>clears++});
  let previousPayload=null;
  for(const count of [2,1]){
   const book=chartBook(),target=book.orders.find(o=>o.meta.nativeRole==='TP');
   assert.equal(target.quantity,count);
   if(previousPayload)assert.equal(nativeMoveIntent(book,previousPayload,true),null);
   const payload={orderId:target.id,previousPrice:target.price,newPrice:f.limit,quantity:count,moveQuantity:1};
   const intent=nativeMoveIntent(book,payload,count===2);
   assert.equal(intent.moveQuantity,1);
   assert.equal(chartTargetExitRequested(intent,short?'short':'long',3780),true);
   const action={...intent,kind:'nativeTargetExit',positionId:state.positions[0].id,marketPrice:3780,nativeBracketConfirmed:true};
   if(count===2){
    const whole=nativeMoveIntent(book,payload,false);
    assert.throws(()=>preparePracticeCommand({...action,...whole},state));
   }
   const review=await engine.preview(action);
   assert.equal(engine.requiresSafetyConfirmation(review),true);
   assert.equal(sends.length,2-count);
   await engine.confirmPracticeCommand(review);
   const parentId=count===2?10:20;
   assert.deepEqual(sends.at(-1),{accountId,orderId:parentId+2,limitPrice:f.limit});
   assert.equal((await engine.reconcile({release:true})).locked,true);
   const prior=state;
   state={...state,positions:count===2?[{...state.positions[0],size:1}]:[],orders:state.orders.filter(o=>o.parentOrderId!==parentId)};
   // A fill alone, even with the expected open book, cannot establish
   // sibling cancellation. Then supply exact terminal evidence.
   evidence=prior.orders.map(o=>o.id===parentId+2?{...o,status:2,fillVolume:1,limitPrice:f.limit,filledPrice:3780}:o);
   assert.equal((await engine.reconcile({release:true})).locked,true);
   evidence=evidence.map(o=>o.id===parentId+1?{...o,status:3}:o);
   const result=await engine.reconcile({release:true});
   assert.equal(result.outcome,'native-target-filled');assert.equal(result.locked,false);
   assert.equal(engine.diagnostic().verifiedGroups,count-1);
   assert.equal(engine.diagnostic().singlePairExitObserved,true);
   assert.equal(sends.length,3-count);assert.equal(clears,3-count);
   previousPayload=payload;
  }
  assert.deepEqual(state.positions,[]);assert.deepEqual(state.orders,[]);
 }
});


test('only an exact still-working protected native amendment qualifies for extended read-only observation',()=>{
 const {pendingTarget}=require('./practiceNativeGroupClose');
 for(const short of [false,true]){
  const f=fixture(short),working={...f.original,orders:f.original.orders.map(o=>o.id===12?{...o,limitPrice:f.limit}:o)};
  assert.equal(pendingTarget(f.ack,f.original,f.original.orders),true);
  assert.equal(pendingTarget(f.ack,working,working.orders),true);
  assert.equal(targetDiagnostic(f.ack,working,working.orders).targetStillWorking,true);
  assert.equal(pendingTarget(f.ack,working,f.original.orders),true); // separate reads straddle the amendment
  assert.equal(pendingTarget(f.ack,f.original,working.orders),true);
  assert.equal(targetDiagnostic(f.ack,working,f.original.orders).targetPendingReason,'working');
  assert.equal(targetDiagnostic(f.ack,working,working.orders.map(o=>o.id===12?{...o,limitPrice:3780}:o)).targetPendingReason,'target-not-known-working');
  assert.equal(pendingTarget(f.ack,f.after,f.evidence),false);
  assert.equal(pendingTarget({...f.ack,acknowledged:false},working,working.orders),false);
  assert.equal(pendingTarget(f.ack,{...working,activeContract:false},working.orders),false);
  assert.equal(pendingTarget(f.ack,{...working,orders:working.orders.slice(1)},working.orders),false);
  assert.equal(pendingTarget(f.ack,working,working.orders.map(o=>o.id===11?{...o,status:3}:o)),false);
  assert.equal(pendingTarget(f.ack,working,working.orders.map(o=>o.id===21?{...o,stopPrice:o.stopPrice+.1}:o)),false);
 }
});

test('one explicit native close flattens up to three exact original pairs, verifying each before the next send; stops on incomplete proof',async()=>{
 const {nativeCloseRequest,nativeCloseState}=require('./practiceNormalNativeEntry');
 for(const short of [false,true])for(const count of [1,2,3])for(const failProof of [false,true]){
  const f=fixture(short,count);let state=f.original,evidence=[],sends=[],clears=0;
  const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3780,readProtectedCloseEvidence:async()=>evidence,send:async(route,body)=>{
   assert.equal(route,'Order/modify');assert.equal(sends.length,clears);sends.push(body);
   const chosen=state.orders.find(o=>o.id===body.orderId),parent=chosen.parentOrderId,prior=state;
   state={...state,positions:state.positions[0].size>1?[{...state.positions[0],size:state.positions[0].size-1}]:[],orders:state.orders.filter(o=>o.parentOrderId!==parent)};
   evidence=prior.orders.map(o=>o.id===chosen.id?{...o,status:2,limitPrice:body.limitPrice,filledPrice:3780,fillVolume:1}:o.parentOrderId===parent&&!failProof?{...o,status:3}:o);
   return {success:true,errorCode:0};
  },onVerified:()=>clears++});
  const request=nativeCloseRequest(nativeCloseState(state,3780));assert.ok(request);
  await assert.rejects(engine.closeNativePosition({...request,bookKey:'old'}));assert.equal(sends.length,0);
  const result=await engine.closeNativePosition(request);
  assert.equal(sends.length,failProof?1:count);assert.equal(clears,failProof?0:count);
  assert.equal(result.outcome,failProof?null:'native-position-closed');assert.equal(result.locked,failProof);assert.equal(result.completedSteps,failProof?0:count);
  if(!failProof){assert.deepEqual(state.positions,[]);assert.deepEqual(state.orders,[]);}
 }
});

test('whole close waits for late terminal evidence without resending the first amendment',async()=>{
 const {nativeCloseRequest,nativeCloseState}=require('./practiceNormalNativeEntry');
 const f=fixture(false,2);let state=f.original,evidence=f.original.orders,sends=0,clears=0,delays=0;
 const finish=(body)=>{const prior=state,target=prior.orders.find(o=>o.id===body.orderId),parent=target.parentOrderId;
  state={...state,positions:prior.positions[0].size>1?[{...prior.positions[0],size:prior.positions[0].size-1}]:[],orders:prior.orders.filter(o=>o.parentOrderId!==parent)};
  evidence=prior.orders.map(o=>o.id===target.id?{...o,status:2,limitPrice:body.limitPrice,filledPrice:3780,fillVolume:1}:o.parentOrderId===parent?{...o,status:3}:o);
 };
 let pending=null;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3780,readProtectedCloseEvidence:async()=>evidence,closeReadDelay:async ms=>{assert.equal(ms,150);delays++;assert.equal(sends,1);assert.equal(clears,0);finish(pending);},send:async(route,body)=>{assert.equal(route,'Order/modify');assert.equal(sends,clears);sends++;if(sends===1)pending=body;else finish(body);return {success:true,errorCode:0};},onVerified:()=>clears++});
 const result=await engine.closeNativePosition(nativeCloseRequest(nativeCloseState(state,3780)));
 assert.equal(result.outcome,'native-position-closed');assert.equal(sends,2);assert.equal(clears,2);assert.equal(delays,1);assert.equal(state.orders.length,0);
});

test('whole close waits locally for exact delayed terminal receipt, then verifies before another send',async()=>{
 const {nativeCloseRequest,nativeCloseState}=require('./practiceNormalNativeEntry');
 const f=fixture(true,2);let state=f.original,evidence=f.original.orders,sends=0,clears=0,reads=0,waits=0,clock=sentAt,pending=null,receipt=false;
 const {nativeTargetReceiptWake}=require('./practiceQuietVerification');
 const finish=body=>{const prior=state,target=prior.orders.find(o=>o.id===body.orderId),parent=target.parentOrderId;
  state={...state,positions:prior.positions[0].size>1?[{...prior.positions[0],size:prior.positions[0].size-1}]:[],orders:prior.orders.filter(o=>o.parentOrderId!==parent)};
  // Terminal timestamps must describe the current simulated execution, not the initial book.
  evidence=prior.orders.map(o=>o.id===target.id?{...o,status:2,limitPrice:body.limitPrice,filledPrice:3780,fillVolume:1,updateTimestamp:new Date(clock).toISOString()}:o.parentOrderId===parent?{...o,status:3,updateTimestamp:new Date(clock).toISOString()}:o);
 };
 const engine=createPracticeExecution({read:async()=>state,now:()=>clock,durable:true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3780,readProtectedCloseEvidence:async()=>{reads++;return evidence;},closeTerminalReceipt:ack=>nativeTargetReceiptWake({record:ack,accountId,contractId,now:clock,view:{mode:'websocket',userStream:'User WebSocket connected',getOrderReceipt:(_,id)=>{
  if(!receipt)return null;const row=evidence.find(o=>o.id===id&&[2,3].includes(o.status));if(!row)return null;
  // TP arrives first; only a matching sibling cancellation can wake the read.
  if(row.status===3&&waits<67)return null;
  return {id:row.id,accountId,contractId,status:row.status,updatedAt:clock,receivedAt:clock,details:{...row,side:row.side===0?'Buy':'Sell'}};
 }}}),closeReadDelay:async ms=>{clock+=ms;if(ms===100){assert.equal(sends,1);assert.equal(clears,0);assert.equal(reads,2);if(++waits===66){finish(pending);receipt=true;}}},send:async(route,body)=>{assert.equal(route,'Order/modify');assert.equal(sends,clears);sends++;if(sends===1)pending=body;else finish(body);return {success:true,errorCode:0};},onVerified:()=>clears++});
 const result=await engine.closeNativePosition(nativeCloseRequest(nativeCloseState(state,3780)));
 assert.equal(result.outcome,'native-position-closed');assert.equal(sends,2);assert.equal(clears,2);assert.equal(waits,67);assert.equal(reads,4);
});
test('whole close never sends a second amendment when receipt never arrives',async()=>{
 const {nativeCloseRequest,nativeCloseState}=require('./practiceNormalNativeEntry');
 const f=fixture(true,2);let clock=sentAt,sends=0,reads=0,clears=0;
 const engine=createPracticeExecution({read:async()=>f.original,now:()=>clock,durable:true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3780,readProtectedCloseEvidence:async()=>{reads++;return f.original.orders;},closeTerminalReceipt:()=>null,closeReadDelay:async ms=>{clock+=ms;},send:async()=>{sends++;return {success:true,errorCode:0};},onVerified:()=>clears++});
 const result=await engine.closeNativePosition(nativeCloseRequest(nativeCloseState(f.original,3780)));
 assert.equal(result.outcome,null);assert.equal(result.locked,true);assert.equal(sends,1);assert.equal(reads,2);assert.equal(clears,0);assert.ok(clock-sentAt<=12150);
});

test('whole close reuses exact verified baseline and refreshes the bounded limit after authorization, without changing chart-drag semantics',async()=>{
 const {nativeCloseRequest,nativeCloseState}=require('./practiceNormalNativeEntry');
 for(const short of [false,true]){
  const f=fixture(short,2);let state=f.original,evidence=[],mark=3780,reads=0,checks=0,sends=0,clears=0,marked=[];
  const engine=createPracticeExecution({read:async()=>{reads++;return state;},now:()=>sentAt,durable:true,
   getTrailMarketPrice:()=>mark,confirmNativeMoveState:async baseline=>{assert.equal(baseline,state);checks++;return state;},
   verifyNativeClose:async()=>{throw Error('duplicate preflight');},
   authorizeMutation:async()=>{mark+=short?.3:-.3;return true;},
   beforeSend:attempt=>marked.push(attempt.command.body.limitPrice),
   readProtectedCloseEvidence:async()=>evidence,
   send:async(route,body)=>{
    assert.equal(route,'Order/modify');assert.equal(sends,clears);sends++;
    assert.equal(body.limitPrice,Number((mark+(short?1:-1)).toFixed(1)));
    const prior=state,target=prior.orders.find(o=>o.id===body.orderId),parent=target.parentOrderId;
    state={...prior,positions:prior.positions[0].size>1?[{...prior.positions[0],size:prior.positions[0].size-1}]:[],orders:prior.orders.filter(o=>o.parentOrderId!==parent)};
    evidence=prior.orders.map(o=>o.id===target.id?{...o,status:2,fillVolume:1,limitPrice:body.limitPrice,filledPrice:mark}:o.parentOrderId===parent?{...o,status:3}:o);
    assert.equal(marked.at(-1),body.limitPrice);
    return {success:true,errorCode:0};
   },onVerified:()=>clears++});
  const result=await engine.closeNativePosition(nativeCloseRequest(nativeCloseState(state,mark)));
  assert.equal(result.outcome,'native-position-closed');assert.equal(checks,2);assert.equal(sends,2);assert.equal(clears,2);assert.equal(reads,5);
 }
});
test('whole close sends nothing when refreshed price is unavailable or exact recheck changes the book',async()=>{
 const {nativeCloseRequest,nativeCloseState}=require('./practiceNormalNativeEntry');
 for(const change of ['price','book']){
  const f=fixture(false,1);let mark=3780,sends=0,markers=0;
  const engine=createPracticeExecution({read:async()=>f.original,now:()=>sentAt,durable:true,
   getTrailMarketPrice:()=>mark,confirmNativeMoveState:async()=>change==='book'?{...f.original,orders:f.original.orders.map(o=>o.type===4?{...o,stopPrice:o.stopPrice+.1}:o)}:f.original,
   authorizeMutation:async()=>{mark=NaN;return true;},beforeSend:()=>markers++,
   send:async()=>{sends++;return {success:true,errorCode:0};}});
  const result=await engine.closeNativePosition(nativeCloseRequest(nativeCloseState(f.original,3780)));
  assert.equal(result.outcome,null);assert.equal(result.completedSteps,0);assert.equal(result.locked,false);assert.equal(sends,0);assert.equal(markers,0);
 }
});
test('explicit target exit preserves the original reviewed chart price instead of repricing on authorization',async()=>{
 const f=fixture(false,1);let mark=3780,body=null;
 const engine=createPracticeExecution({read:async()=>f.original,now:()=>sentAt,durable:true,getTrailMarketPrice:()=>mark,verifyNativeClose:async()=>true,authorizeMutation:async()=>{mark+=.2;return true;},send:async(route,b)=>{body=b;return {success:true,errorCode:0};}});
 const reviewed=await engine.preview(f.action);await engine.confirmPracticeCommand(reviewed);
 assert.equal(body.limitPrice,f.limit);
});

test('whole close uses fresh executable side after authorization and explicitly falls back to existing last-price gate',async()=>{
 const {nativeCloseRequest,nativeCloseState}=require('./practiceNormalNativeEntry');
 for(const short of [false,true])for(const stale of [false,true]){
  const f=fixture(short,1);let state=f.original,evidence=[],quote=null,sends=0;
  const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,getTrailMarketPrice:()=>3780,
   getCloseQuoteObservation:()=>quote,confirmNativeMoveState:async()=>state,
   authorizeMutation:async()=>{quote={contractId,bid:3779.6,ask:3780.4,observedAt:sentAt-(stale?3000:100),receivedAt:sentAt};return true;},
   readProtectedCloseEvidence:async()=>evidence,
   send:async(route,body)=>{
    sends++;assert.equal(route,'Order/modify');
    assert.equal(body.limitPrice,stale?(short?3781:3779):(short?3781.4:3778.6));
    const prior=state,target=prior.orders.find(o=>o.id===body.orderId);
    state={...prior,positions:[],orders:[]};
    evidence=prior.orders.map(o=>o.id===target.id?{...o,status:2,limitPrice:body.limitPrice,fillVolume:1,filledPrice:short?3780.4:3779.6}:{...o,status:3});
    return {success:true,errorCode:0};
   }});
  const result=await engine.closeNativePosition(nativeCloseRequest(nativeCloseState(state,3780)));
  assert.equal(result.outcome,'native-position-closed');assert.equal(sends,1);
 }
});

test('fixed target confirmation requires exact reviewed parents and a fresh unchanged book, never reprices',async()=>{
 for(const short of [true,false])for(const change of ['none','parent','sibling','position']){
  const f=fixture(short);let sends=0,checks=0,reads=0;
  const engine=createPracticeExecution({read:async()=>{reads++;return f.original;},now:()=>sentAt,durable:true,
   verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3780,
   getCloseQuoteObservation:()=>({contractId,bid:3779.8,ask:3780.2,receivedAt:sentAt,observedAt:sentAt}),
   confirmNativeMoveState:async baseline=>{
    checks++;assert.equal(baseline,f.original);
    if(change==='parent')return null;
    if(change==='position')return f.after;
    if(change==='sibling')return {...baseline,orders:baseline.orders.map(o=>o.id===11?{...o,stopPrice:o.stopPrice+.1}:o)};
    return baseline;
   },
   send:async(route,body)=>{sends++;assert.equal(route,'Order/modify');assert.deepEqual(body,f.command.body);return {success:true,errorCode:0};}});
  const ticket=await engine.preview(f.action);
  if(change==='none')await engine.confirmPracticeCommand(ticket);
  else await assert.rejects(engine.confirmPracticeCommand(ticket));
  assert.equal(checks,1);assert.equal(reads,1);assert.equal(sends,change==='none'?1:0);
 }
});


test('bounded favorable provider reprice is read-only observation evidence, never terminal proof',()=>{
 for(const short of [false,true]){
  const f=fixture(short),dir=short?-1:1;
  const working={...f.original,orders:f.original.orders.map(o=>o.id===12?{...o,limitPrice:Number((f.limit+dir*1).toFixed(1))}:o)};
  const d=targetDiagnostic(f.ack,working,working.orders);
  assert.equal(d.targetStillWorking,false);assert.equal(d.targetPendingReason,'target-not-known-working');assert.equal(d.targetRepricedWorking,true);assert.equal(assessTarget(f.ack,working,working.orders),null);
  for(const orders of [working.orders.map(o=>o.id===12?{...o,limitPrice:Number((f.limit-dir*.1).toFixed(1))}:o),working.orders.map(o=>o.id===12?{...o,limitPrice:Number((f.limit+dir*2.1).toFixed(1))}:o),working.orders.map(o=>o.id===21?{...o,stopPrice:o.stopPrice+dir*.1}:o),working.orders.map(o=>o.id===12?{...o,linkedOrderId:987}:o)])assert.equal(targetDiagnostic(f.ack,{...working,orders},orders).targetRepricedWorking,false);
 }
});


test('native exit overlaps first book with exact terminal evidence, then independently checks unchanged survivors',async()=>{
 for(const mode of ['match','early','changed','evidence-error']){
  const f=fixture(),events=[];let verifying=false,reads=0,sends=0,clears=0;
  const engine=createPracticeExecution({now:()=>sentAt,durable:true,nativeSnapshotEvidence:true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3780,
   read:async()=>{if(!verifying)return f.original;reads++;events.push('book-'+reads);if(mode==='early'&&reads===1||mode==='changed'&&reads===2)return f.original;return f.after;},
   readProtectedCloseEvidence:async()=>{events.push('evidence-start');await Promise.resolve();events.push('evidence-end');if(mode==='evidence-error')throw Error('fixture evidence failure');return f.evidence;},
   send:async()=>{sends++;return {success:true,errorCode:0};},onVerified:()=>clears++});
  await engine.confirmPracticeCommand(await engine.preview(f.action));verifying=true;
  if(mode==='evidence-error'){
   await assert.rejects(engine.reconcile({release:true}),e=>e.verificationStage==='order-evidence'&&e.message==='fixture evidence failure');
   assert.equal(reads,1);assert.equal(engine.locked(),true);assert.equal(clears,0);
  }else{
   const result=await engine.reconcile({release:true}),passed=mode!=='changed';
   assert.equal(reads,mode==='early'?3:2);assert.equal(result.outcome,passed?'native-target-filled':null);assert.equal(result.locked,!passed);assert.equal(clears,passed?1:0);
  }
  assert.deepEqual(events.slice(0,3),['evidence-start','book-1','evidence-end']);assert.equal(sends,1);
 }
});
