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
