const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validUnit,verifyUnitPreflight,assessUnit,unitDiagnostic}=require('./practiceNativeUnitEntry');
const {preparePracticeCommand,createPracticeExecution,validRecoveryRecord}=require('./projectxPracticeExecution');
const accountId=17,contractId='CON.F.US.MGC.G27',tickSize=.1;
const sentAt=Date.parse('2026-12-11T09:00:00Z'),stamp=new Date(sentAt).toISOString();
const scope={accountId,contractId,tickSize,activeContract:true,accounts:[{id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true}]};
function fixture(short=false,count=1){
 const side=short?1:0,sign=short?-1:1;
 const pairs=Array.from({length:count+1},(_,i)=>{
  const parentId=10*(i+1),filledPrice=3780+i*sign;
  const parent={accountId,contractId,id:parentId,customTag:'rrp-fixture-'+i,type:2,side,size:1,status:2,fillVolume:1,filledPrice,updateTimestamp:stamp};
  const base={accountId,contractId,parentOrderId:parentId,side:1-side,size:1,status:1,fillVolume:0,updateTimestamp:stamp};
  const stop={...base,id:parentId+1,type:4,stopPrice:filledPrice-sign*20,linkedOrderId:null};
  const target={...base,id:parentId+2,type:1,limitPrice:filledPrice+sign*20,linkedOrderId:stop.id};
  return {parent,stop,target};
 });
 const prior=pairs.slice(0,count),added=pairs[count];
 const book=groups=>({...scope,positions:groups.length?[{accountId,contractId,id:77,type:short?2:1,size:groups.length,averagePrice:groups.reduce((n,g)=>n+g.parent.filledPrice,0)/groups.length}]:[],orders:groups.flatMap(g=>[g.stop,g.target])});
 const original=book(prior),after=book(pairs);
 const action={kind:'nativeUnitEntry',type:'market',quantity:1,side:short?'sell':'buy',...(count?{positionId:77}:{}),customTag:added.parent.customTag,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:200,targetTicks:200},nativeBracketConfirmed:true};
 const command=preparePracticeCommand(action,original),ack={command,context:original,sentAt,orderId:added.parent.id,acknowledged:true};
 return {original,after,action,command,ack,prior,added,evidence:{entry:added.parent,protection:original.orders}};
}
test('only explicit same-side native one-contract fixed bracket entries are authorized from a flat or complete bounded Practice book',()=>{
 for(const short of [false,true])for(const n of [0,1,2]){
  const f=fixture(short,n);
  assert.deepEqual(f.command,{route:'Order/place',body:{accountId,contractId,type:2,side:short?1:0,size:1,limitPrice:null,stopPrice:null,trailPrice:null,customTag:f.added.parent.customTag,stopLossBracket:{type:4,ticks:short?200:-200},takeProfitBracket:{type:1,ticks:short?-200:200}},nativeUnitEntry:true});
  assert.equal(validRecoveryRecord(f.ack,accountId,contractId,sentAt),true);
  for(const patch of [{quantity:2},{nativeBracketConfirmed:false},{type:'limit'},{positionId:78},{customTag:null},{brackets:{...f.action.brackets,stopKind:'trailing'}}])assert.throws(()=>preparePracticeCommand({...f.action,...patch},f.original));
  if(n){
   assert.throws(()=>preparePracticeCommand({...f.action,side:short?'buy':'sell'},f.original));
   assert.throws(()=>preparePracticeCommand(f.action,{...f.original,orders:f.original.orders.slice(1)}));
   assert.throws(()=>preparePracticeCommand(f.action,{...f.original,orders:f.original.orders.map(o=>({...o,linkedOrderId:null}))}));
  }
  assert.throws(()=>preparePracticeCommand(f.action,{...f.original,activeContract:false}));
  assert.throws(()=>preparePracticeCommand(f.action,{...f.original,accounts:[{...scope.accounts[0],name:'XFA'}]}));
  if(n===2)assert.throws(()=>preparePracticeCommand(f.action,f.after));
 }
});
test('preflight requires exact original filled parents and unchanged whole account',async()=>{
 for(const n of [0,1,2]){
  const f=fixture(false,n),lookup=async id=>f.prior.find(g=>g.parent.id===id)?.parent;
  assert.equal(await verifyUnitPreflight(f.original,{lookup,read:async()=>f.original}),true);
  assert.equal(await verifyUnitPreflight(f.original,{lookup,read:async()=>f.after}),false);
  if(n)assert.equal(await verifyUnitPreflight(f.original,{lookup:async id=>({...await lookup(id),fillVolume:0}),read:async()=>f.original}),false);
 }
});
test('verified new unit requires exact parent and child distances, whole net and unchanged prior exits',()=>{
 for(const short of [false,true])for(const n of [0,1,2]){
  const f=fixture(short,n);
  assert.deepEqual(assessUnit(f.ack,f.after,f.evidence),{groups:n+1,priorGroups:n,existingPairsUnchanged:true,newParentFilled:true,newNativePairVerified:true});
  assert.equal(assessUnit(f.ack,f.original,f.evidence),null);
  assert.equal(assessUnit({...f.ack,acknowledged:false},f.after,f.evidence),null);
  for(const patch of [{customTag:'wrong'},{status:1,fillVolume:0},{id:999},{filledPrice:3789},{updateTimestamp:'2026-12-11T08:00:00Z'}])assert.equal(assessUnit(f.ack,f.after,{...f.evidence,entry:{...f.evidence.entry,...patch}}),null);
  const changeOrder=(id,patch)=>({...f.after,orders:f.after.orders.map(o=>o.id===id?{...o,...patch}:o)});
  assert.equal(assessUnit(f.ack,changeOrder(f.added.stop.id,{stopPrice:f.added.stop.stopPrice+.1}),f.evidence),null);
  assert.equal(assessUnit(f.ack,changeOrder(f.added.target.id,{linkedOrderId:null}),f.evidence),null);
  assert.equal(assessUnit(f.ack,{...f.after,positions:[{...f.after.positions[0],averagePrice:3900}]},f.evidence),null);
  if(n){
   assert.equal(assessUnit(f.ack,changeOrder(f.prior[0].target.id,{limitPrice:f.prior[0].target.limitPrice+.1}),f.evidence),null);
   assert.equal(assessUnit(f.ack,f.after,{...f.evidence,protection:f.original.orders.map((o,i)=>i===0?{...o,fillVolume:1}:o)}),null);
  }
  const diag=unitDiagnostic(f.ack,f.after,f.evidence);assert.equal(diag.verifiedGroups,n+1);assert.equal(diag.newNativePairVerified,true);
 }
});
test('guarded native unit submits once, withholds release until full new and prior pair evidence, never repeats',async()=>{
 const f=fixture();let state=f.original,evidence={entry:null,protection:f.original.orders},sends=0,clears=0,lookups=0;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,makeTag:()=>f.action.customTag,verifyNativeUnit:async()=>{lookups++;return true;},getTrailMarketPrice:()=>3780,readNativeUnitEvidence:async()=>evidence,send:async(route,body)=>{sends++;assert.equal(route,'Order/place');assert.deepEqual(body,f.command.body);return {success:true,errorCode:0,orderId:f.ack.orderId};},onVerified:()=>clears++});
 const ticket=await engine.preview(f.action);assert.equal(engine.requiresSafetyConfirmation(ticket),true);await engine.confirmPracticeCommand(ticket);assert.equal(lookups,2);
 assert.equal((await engine.reconcile({release:true})).locked,true);assert.equal(sends,1);
 state=f.after;evidence=f.evidence;const result=await engine.reconcile({release:true});
 assert.equal(result.outcome,'native-unit-filled');assert.equal(result.locked,false);assert.equal(engine.diagnostic().newNativePairVerified,true);assert.equal(sends,1);assert.equal(clears,1);
});
test('uncertain native unit recovery never submits again and requires whole account flat and terminal exact prior children',async()=>{
 const f=fixture();let state={...f.after,positions:[]},evidence=f.evidence,sends=0;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,recovery:{...f.ack,acknowledged:false},readNativeUnitEvidence:async()=>evidence,readOrderEvidence:async()=>f.added.parent,send:async()=>{sends++;}});
 assert.equal((await engine.reconcile({release:true})).locked,true);
 await assert.rejects(engine.reviewFlatRecovery());
 state={...f.original,positions:[],orders:[]};await assert.rejects(engine.reviewFlatRecovery());
 evidence={entry:f.added.parent,protection:f.original.orders.map(o=>({...o,status:3}))};
 await engine.reviewFlatRecovery();await engine.confirmFlatRecovery();assert.equal(engine.locked(),false);assert.equal(sends,0);
});

test('legacy unsigned rejected native unit record remains recoverable; new payload uses signed offsets',()=>{
 for(const short of [false,true]){
  const f=fixture(short,0),old={...f.command.body,stopLossBracket:{type:4,ticks:200},takeProfitBracket:{type:1,ticks:200}};
  assert.equal(validRecoveryRecord({...f.ack,acknowledged:false,command:{...f.command,body:old}},accountId,contractId,sentAt),true);
  assert.equal(validUnit(f.original,old,{allowLegacyUnsigned:false}),false);
  assert.equal(validUnit(f.original,f.command.body,{allowLegacyUnsigned:false}),true);
 }
});


// Warm preview constructs a ticket from the recent complete direct book;
// cold preview retains the original comparison. Both require independent
// complete eligibility/contract/book confirmation before any mutation.
test('native entry warm preview avoids duplicate reads; cold and confirmation retain complete validation',async()=>{
 const {createPracticeDeviceExecution}=require('./projectxPracticeExecution');
 for(const mode of ['flat','add','stale','changed','revoked','changed-after-preview']){
  const f=fixture(false,mode==='flat'?0:1);
  let at=sentAt,eligible=true,opens=0,sends=0,auths=0,previewing=false,changedAfterPreview=false;
  const calls=[];
  const fetcher=async(url,options)=>{
   const route=url.split('/api/')[1],body=JSON.parse(options.body);calls.push(route);
   let payload;
   if(route==='Account/search')payload={accounts:eligible?scope.accounts:[]};
   else if(route==='Contract/searchById')payload={contract:{id:contractId,tickSize,activeContract:true}};
   else if(route==='Position/searchOpen')payload={positions:f.original.positions};
   else if(route==='Order/v2/query'){
    const orders=changedAfterPreview||previewing&&++opens===2&&mode==='changed'?[]:f.original.orders;
    payload={orders,totalCount:orders.length};
   }else if(route==='Order/searchById'){
    if(previewing&&mode==='stale')at+=15001;
    payload={order:f.prior.find(g=>g.parent.id===body.orderId)?.parent};
   }else if(route==='Order/place'){sends++;assert.deepEqual(body,f.command.body);payload={orderId:f.ack.orderId};}
   else assert.fail('Unexpected route '+route);
   return {ok:true,json:async()=>({success:true,errorCode:0,...payload})};
  };
  const session=await createPracticeDeviceExecution({getDeviceToken:async()=>'fixture-token',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,authorizeMutation:async()=>{auths++;return true;},durable:true,includeSuspended:true,fetcher,now:()=>at,getTrailMarketPrice:()=>3780});
  calls.length=0;previewing=true;
  if(mode==='stale'||mode==='changed')at+=15001;
  if(mode==='changed'){
   await assert.rejects(session.preview(f.action),/state changed/);assert.equal(sends,0);continue;
  }
  const ticket=await session.preview(f.action);previewing=false;
  const count=route=>calls.filter(r=>r===route).length;
  assert.equal(count('Account/search'),mode==='stale'?2:0);
  assert.equal(count('Contract/searchById'),0);// cached exact contract metadata
  assert.equal(count('Order/v2/query'),mode==='stale'?2:0);assert.equal(count('Position/searchOpen'),mode==='stale'?2:0);
  assert.equal(count('Order/searchById'),mode==='stale'?1:0);assert.equal(sends,0);
  calls.length=0;
  if(mode==='revoked'){eligible=false;await assert.rejects(session.confirmPracticeCommand(ticket),/account unavailable/i);assert.equal(sends,0);assert.equal(auths,0);continue;}
  if(mode==='changed-after-preview'){changedAfterPreview=true;await assert.rejects(session.confirmPracticeCommand(ticket),/state changed/);assert.equal(sends,0);assert.equal(auths,0);continue;}
  await session.confirmPracticeCommand(ticket);
  // Contract metadata is reused from the session's validated read (10 min cache).
  assert.equal(count('Account/search'),1);assert.equal(count('Contract/searchById'),0);
  assert.equal(count('Order/v2/query'),1);assert.equal(count('Position/searchOpen'),1);
  assert.equal(sends,1);assert.equal(auths,1);
 }
});

test('native entry overlaps first book with exact evidence but requires a later matching full book',async()=>{
 for(const mode of ['match','early','changed','bad-evidence']){
  const f=fixture(),events=[];let verifying=false,reads=0,sends=0,clears=0;
  const engine=createPracticeExecution({now:()=>sentAt,durable:true,nativeSnapshotEvidence:true,verifyNativeUnit:async()=>true,getTrailMarketPrice:()=>3780,
   read:async()=>{if(!verifying)return f.original;reads++;events.push('book-'+reads);if(mode==='early'&&reads===1)return f.original;if(mode==='changed'&&reads===2)return f.original;return f.after;},
   readNativeUnitEvidence:async()=>{events.push('evidence-start');await Promise.resolve();events.push('evidence-end');return mode==='bad-evidence'?{...f.evidence,entry:null}:f.evidence;},
   send:async()=>{sends++;return {success:true,errorCode:0,orderId:f.ack.orderId};},onVerified:()=>clears++});
  await engine.confirmPracticeCommand(await engine.preview(f.action));verifying=true;
  const result=await engine.reconcile({release:true});
  assert.deepEqual(events.slice(0,3),['evidence-start','book-1','evidence-end']);
  assert.equal(reads,mode==='early'?3:2);assert.equal(sends,1);
  const passed=['match','early'].includes(mode);
  assert.equal(result.outcome,passed?'native-unit-filled':null);assert.equal(result.locked,!passed);assert.equal(clears,passed?1:0);
 }
});

test('native entry preview can reuse reviewed full book but confirmation independently validates and blocks changed account state',async()=>{
 const f=fixture();for(const mode of ['match','changed','cold']){
  let reads=0,previewChecks=0,confirmChecks=0,sends=0;
  const engine=createPracticeExecution({durable:true,now:()=>sentAt,read:async()=>{reads++;return f.original;},nativeEntryBaseline:()=>mode==='cold'?null:f.original,verifyNativeUnit:async()=>{previewChecks++;return true;},confirmNativeUnitState:async c=>{confirmChecks++;assert.equal(c,f.original);return mode==='changed'?null:f.original;},getTrailMarketPrice:()=>3780,send:async()=>{sends++;return {success:true,errorCode:0,orderId:f.ack.orderId};}});
  const ticket=await engine.preview(f.action);
  assert.equal(reads,mode==='cold'?1:0);assert.equal(previewChecks,mode==='cold'?1:0);
  if(mode==='changed')await assert.rejects(engine.confirmPracticeCommand(ticket),/changed/);else await engine.confirmPracticeCommand(ticket);
  assert.equal(confirmChecks,1);assert.equal(sends,mode==='changed'?0:1);
 }
});

test('reviewed native entry stream preflight revalidates after authorization and falls back without replay',async()=>{
 const f=fixture();for(const mode of ['warm','changed-during-auth','cold','parent-invalid','changed-rest']){
  let valid=mode!=='cold',auths=0,checks=0,cold=0,sends=0;
  const engine=createPracticeExecution({durable:true,now:()=>sentAt,read:async()=>f.original,nativeEntryBaseline:()=>f.original,confirmNativeUnitState:async()=>{cold++;return mode==='changed-rest'?null:f.original;},nativeReviewedFast:()=>({context:f.original,valid:()=>valid}),verifyReviewedParents:async(c,kind)=>{checks++;assert.equal(c,f.original);assert.equal(kind,'entry');return mode!=='parent-invalid';},authorizeMutation:async()=>{auths++;if(mode==='changed-during-auth'||mode==='changed-rest')valid=false;return true;},getTrailMarketPrice:()=>3780,send:async()=>{sends++;return {success:true,errorCode:0,orderId:f.ack.orderId};}});
  const ticket=await engine.preview(f.action);
  if(['parent-invalid','changed-rest'].includes(mode)){await assert.rejects(engine.confirmPracticeCommand(ticket),/changed/);assert.equal(sends,0);}
  else{const result=await engine.confirmPracticeCommand(ticket);assert.equal(sends,1);if(mode==='warm')assert.equal(result.preflightSource,'websocket-anchored');}
  assert.equal(checks,mode==='cold'?0:1);
  assert.equal(cold,['cold','changed-during-auth','changed-rest'].includes(mode)?1:0);
  assert.equal(auths,mode==='parent-invalid'?0:mode==='changed-during-auth'?2:1);
 }
});
test('native entry first complete book supplies prior working children; final matching book remains mandatory and early book uses exact fallback',async()=>{
 const f=fixture();
 for(const mode of ['match','early','changed-final','bad-parent','changed-prior']){
  let verifying=false,reads=0,fallback=0,sends=0,clears=0;
  const engine=createPracticeExecution({durable:true,nativeSnapshotEvidence:true,now:()=>sentAt,verifyNativeUnit:async()=>true,getTrailMarketPrice:()=>3780,read:async()=>{
   if(!verifying)return f.original;
   reads++;
   if(mode==='early'&&reads===1||mode==='changed-final'&&reads===2)return f.original;
   if(mode==='changed-prior')return {...f.after,orders:f.after.orders.map(o=>o.id===f.prior[0].stop.id?{...o,stopPrice:o.stopPrice+.1}:o)};
   return f.after;
  },readNativeEntryParent:async()=>mode==='bad-parent'?null:f.added.parent,readNativeUnitEvidence:async()=>{fallback++;return mode==='bad-parent'?{...f.evidence,entry:null}:f.evidence;},send:async()=>{sends++;return {success:true,errorCode:0,orderId:f.ack.orderId};},onVerified:()=>clears++});
  await engine.confirmPracticeCommand(await engine.preview(f.action));verifying=true;
  const r=await engine.reconcile({release:true}),passed=['match','early'].includes(mode);
  assert.equal(r.locked,!passed,mode);assert.equal(clears,passed?1:0);assert.equal(sends,1);
  assert.equal(fallback,['early','bad-parent','changed-prior'].includes(mode)?1:0);
  assert.equal(reads,mode==='early'?3:2);
 }
});
test('a marketable limit native entry is authorized only from a flat book and accepted only for an exact filled limit parent with exact live children',()=>{
 for(const short of [false,true]){
  const f=fixture(short,0),price=short?3770:3790;
  const action={...f.action,type:'limit',price},parent={...f.added.parent,type:1,limitPrice:price};
  const command=preparePracticeCommand(action,f.original);
  assert.equal(command.body.type,1);assert.equal(command.body.limitPrice,price);assert.equal(command.nativeUnitEntry,true);
  const ack={...f.ack,command},evidence={...f.evidence,entry:parent};
  assert.ok(assessUnit(ack,f.after,evidence));
  assert.equal(assessUnit(ack,f.after,{...evidence,entry:{...parent,type:2}}),null);
  assert.equal(assessUnit(ack,f.after,{...evidence,entry:{...parent,status:1,fillVolume:0}}),null);
  assert.equal(assessUnit(ack,f.after,{...evidence,entry:{...parent,fillVolume:0}}),null);
  assert.equal(assessUnit(ack,{...f.after,orders:f.after.orders.map(o=>o.type===1?{...o,limitPrice:o.limitPrice+.1}:o)},evidence),null);
  assert.equal(assessUnit(ack,{...f.after,orders:f.after.orders.map(o=>o.type===4?{...o,stopPrice:o.stopPrice+.1}:o)},evidence),null);
  assert.equal(assessUnit(ack,{...f.after,orders:f.after.orders.map(o=>({...o,linkedOrderId:null}))},evidence),null);
  assert.equal(assessUnit(ack,{...f.after,orders:f.after.orders.slice(1)},evidence),null);
  assert.throws(()=>preparePracticeCommand({...action,price:price+.05},f.original),/./);
  assert.throws(()=>preparePracticeCommand({...action,price:undefined},f.original),/./);
  assert.throws(()=>preparePracticeCommand(action,f.after),/./);
  const g=fixture(short,1);assert.throws(()=>preparePracticeCommand({...g.action,type:'limit',price},g.original),/./);
 }
});
test('stream-first native entry (owner decision 2026-12-21): a matched stream proof replaces the parent read and both REST books; anything else uses REST',async()=>{
 for(const mode of ['stream','off','no-match','not-corroborated']){
  const f=fixture(false,1);let verifying=false,reads=0,parents=0,streamChecks=0,sends=0,clears=0;
  const engine=createPracticeExecution({durable:true,nativeSnapshotEvidence:true,now:()=>sentAt,verifyNativeUnit:async()=>true,getTrailMarketPrice:()=>3780,
   read:async()=>{if(verifying)reads++;return verifying?f.after:f.original;},
   readNativeEntryParent:async()=>{parents++;return f.added.parent;},
   readNativeUnitEvidence:async()=>f.evidence,
   verifyNativeEntryStreamOnly:async()=>{streamChecks++;return mode==='off'?null:mode==='no-match'?{status:'different'}:{status:'matched',state:f.after,evidence:f.evidence};},
   verifyNativeExecutionStream:()=>({status:mode==='not-corroborated'?'different':'matched'}),
   send:async()=>{sends++;return {success:true,errorCode:0,orderId:f.ack.orderId};},onVerified:()=>clears++});
  await engine.confirmPracticeCommand(await engine.preview(f.action));verifying=true;
  const r=await engine.reconcile({release:true});
  assert.equal(r.outcome,'native-unit-filled',mode);assert.equal(r.locked,false);assert.equal(clears,1);assert.equal(sends,1);
  assert.equal(streamChecks,1,mode);
  assert.equal(r.streamCheck,{stream:'matched',off:'unavailable','no-match':'unavailable','not-corroborated':'not-corroborated'}[mode],mode);
  if(mode==='stream'){assert.equal(reads,0);assert.equal(parents,0);assert.equal(r.verificationSource,'stream');}
  else{assert.ok(reads>=1,mode);assert.equal(parents,1,mode);assert.notEqual(r.verificationSource,'stream');}
 }
});
test('stream-first entry diagnostics name why the stream did not decide, with fixed words only',async()=>{
 for(const [status,word] of [[{status:'authority off'},'authority-off'],[{status:'no complete events in time'},'no-events'],[{status:'stream book differs'},'book-differs'],[{status:'receipt different'},'receipt-differs'],[{status:'no watermark'},'no-watermark']]){
  const f=fixture(false,1);let verifying=false;
  const engine=createPracticeExecution({durable:true,nativeSnapshotEvidence:true,now:()=>sentAt,verifyNativeUnit:async()=>true,getTrailMarketPrice:()=>3780,read:async()=>verifying?f.after:f.original,readNativeEntryParent:async()=>f.added.parent,readNativeUnitEvidence:async()=>f.evidence,verifyNativeEntryStreamOnly:async()=>status,verifyNativeExecutionStream:()=>({status:'matched'}),send:async()=>({success:true,errorCode:0,orderId:f.ack.orderId})});
  await engine.confirmPracticeCommand(await engine.preview(f.action));verifying=true;
  const r=await engine.reconcile({release:true});
  assert.equal(r.outcome,'native-unit-filled');assert.equal(r.streamCheck,word);
 }
});
