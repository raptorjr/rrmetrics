const test=require('node:test'),assert=require('node:assert/strict');
const {parseAutomatedScenario,compileStep,scenarioBookKey,createAutomatedScenario}=require('./practiceAutomatedScenario');
const {createTradingRecorder}=require('./tradingDiagnostics');
const {preparePracticeCommand}=require('./projectxPracticeExecution');
const {nativeMoveBook}=require('./practiceNativeUnitMove');
const accountId=7,contractId='CON.F.US.MGC.G27',accounts=[{id:accountId,name:'PRACTICE',simulated:true,canTrade:true,isVisible:true}];
const base={accountId,contractId,accounts,tickSize:.1,activeContract:true,positions:[],orders:[]};
const src=(side='buy',qty=2)=>JSON.stringify({schema:'rr-practice-automated-v1',name:'Native fixture',steps:[...Array.from({length:qty},()=>({op:'nativeEntry',side,stopTicks:300,targetTicks:300})),{op:'nativeMove',exitKind:'target',offsetTicks:150},{op:'nativeMove',exitKind:'stop',offsetTicks:150},...Array.from({length:qty},()=>({op:'nativeExit'}))]});
test('native finite scenario requires explicit attestation, same side, at most two units and a flat ending',()=>{
 const plan=parseAutomatedScenario(src());assert.equal(plan.steps.length,6);
 assert.throws(()=>compileStep(plan.steps[0],base,3700),/attested/);
 assert.throws(()=>compileStep(plan.steps[0],{...base,contractId:'CON.F.US.MNQ.Z26'},3700,{nativeAttested:true}),/attested/);
 const action=compileStep(plan.steps[0],base,3700,{nativeAttested:true}).action;
 assert.equal(preparePracticeCommand({...action,customTag:'rrp-fixture'},base).nativeUnitEntry,true);
 for(const steps of [[...plan.steps.slice(0,2),{op:'nativeEntry',side:'buy',stopTicks:300,targetTicks:300},...plan.steps.slice(4)],[plan.steps[0],{...plan.steps[1],side:'sell'},...plan.steps.slice(2)],plan.steps.slice(0,-1),[plan.steps[0],{op:'marketClose'}],[{...plan.steps[0],stopTicks:10000},{op:'nativeExit'}]])assert.throws(()=>parseAutomatedScenario(JSON.stringify({...plan,steps})));
});
function fixture(side,qty,alter){
 let state={...base},nextId=20,at=0,run,last,mutations=[];
 const trace=createTradingRecorder({wall:()=>at,mono:()=>at});
 const adapter={locked:()=>false,readBook:async()=>state,preview:async a=>{last=a;return preparePracticeCommand({...a,customTag:'rrp-fixture'},state);},submitReviewed:async ticket=>{
  assert.ok(run.canSend());at+=10;mutations.push(ticket.route);const b=ticket.body;
  let orderId;
  if(ticket.nativeUnitEntry){
   const parentId=nextId++,sl=nextId++,tp=nextId++,dir=b.side===0?1:-1;
   orderId=parentId;
   const row={accountId,contractId,parentOrderId:parentId,side:1-b.side,size:1,status:1,fillVolume:0};
   state={...state,positions:[{id:99,accountId,contractId,type:b.side===0?1:2,size:(state.positions[0]?.size??0)+1,averagePrice:3700}],orders:[...state.orders,{...row,id:sl,type:4,linkedOrderId:tp,stopPrice:3700-dir*30},{...row,id:tp,type:1,linkedOrderId:sl,limitPrice:3700+dir*30}]};
  }else if(ticket.nativeUnitMove){state={...state,orders:state.orders.map(o=>o.id===b.orderId?{...o,...(o.type===1?{limitPrice:b.limitPrice}:{stopPrice:b.stopPrice})}:o)};}
  else if(ticket.nativeTargetExit){
   const parentId=state.orders.find(o=>o.id===b.orderId).parentOrderId;
   const size=state.positions[0].size-1;
   state={...state,orders:state.orders.filter(o=>o.parentOrderId!==parentId),positions:size?[{...state.positions[0],size}]:[]};
  }else assert.fail('Unexpected route');
  if(alter)state=alter(state,last,mutations.length);
  return {acknowledged:true,orderId,timings:{providerMs:10,stateMs:3,authorizationMs:2}};
 },reconcile:async()=>({locked:false,outcome:{nativeUnitEntry:'native-unit-filled',nativeUnitMove:'native-unit-moved',nativeTargetExit:'native-target-filled'}[last.kind],state})};
 run=createAutomatedScenario({source:src(side,qty),adapter,active:()=>true,mark:()=>3700,nativeAttested:true,trace,clock:()=>at});
 return {run,mutations};
}
test('native scenario compiles and validates real guarded command shapes for one and two units in both directions (mock outcomes)',async()=>{
 for(const side of ['buy','sell'])for(const qty of [1,2]){
  const f=fixture(side,qty),res=await f.run.run();assert.equal(res.status,'passed',JSON.stringify(res));assert.equal(f.mutations.length,2*qty+2);assert.equal(res.steps.at(-1).workingOrders,0);assert.equal(res.steps.at(-1).currentQuantity,0);assert.equal(res.steps[0].authorizationMs,2);
 }
});
test('missing link, wrong parent or unexpected fill halts native scenario before another mutation',async()=>{
 for(const change of [s=>({...s,orders:s.orders.map(o=>({...o,linkedOrderId:null}))}),s=>({...s,orders:s.orders.map(o=>({...o,parentOrderId:987}))}),s=>({...s,orders:s.orders.slice(1)})]){
  const f=fixture('buy',2,(s,a,n)=>n===1?change(s):s);
  assert.equal((await f.run.run()).status,'stopped');assert.equal(f.mutations.length,1);
 }
});
test('native scenario book fence forbids changed child, foreign scope, and direct market close',()=>{
 const p={id:99,accountId,contractId,type:1,size:1,averagePrice:3700};
 const row={accountId,contractId,parentOrderId:20,side:1,size:1,status:1,fillVolume:0};
 const book={...base,positions:[p],orders:[{...row,id:21,type:4,linkedOrderId:22,stopPrice:3670},{...row,id:22,type:1,linkedOrderId:21,limitPrice:3730}]};
 assert.ok(nativeMoveBook(book));assert.ok(scenarioBookKey(book));
 const a=compileStep({op:'nativeMove',exitKind:'target',offsetTicks:150},book,3700,{nativeAttested:true}).action;
 assert.equal(preparePracticeCommand(a,book).nativeUnitMove,true);
 assert.throws(()=>preparePracticeCommand(a,{...book,orders:book.orders.map(o=>o.id===22?{...o,limitPrice:3740}:o)}),/scenario book changed/);
 assert.throws(()=>preparePracticeCommand({kind:'close',positionId:99,scenarioBookKey:scenarioBookKey(book)},book),/Working orders/);
 assert.equal(scenarioBookKey({...book,orders:book.orders.map(o=>({...o,contractId:'CON.F.US.MNQ.Z26'}))}),null);
});


test('acknowledged native exit observes a delayed terminal result without resending; unresolved repriced exit retains stage and timings',async()=>{
 for(const resolves of [2,6,false]){
  const source=JSON.stringify({schema:'rr-practice-automated-v1',name:'Delayed native exit fixture',steps:[{op:'nativeEntry',side:'buy',stopTicks:300,targetTicks:300},{op:'nativeExit'}]});
  let state={...base},action,run,at=0,reads=0,mutations=0,details={};const trace=createTradingRecorder({wall:()=>at,mono:()=>at});
  const adapter={locked:()=>false,canRetry:()=>true,readBook:async()=>state,preview:async a=>{action=a;return preparePracticeCommand({...a,customTag:'rrp-fixture'},state);},submitReviewed:async t=>{mutations++;assert.ok(run.canSend());if(t.nativeUnitEntry){const row={accountId,contractId,parentOrderId:20,side:1,size:1,status:1,fillVolume:0};state={...base,positions:[{id:99,accountId,contractId,type:1,size:1,averagePrice:3700}],orders:[{...row,id:21,type:4,linkedOrderId:22,stopPrice:3670},{...row,id:22,type:1,linkedOrderId:21,limitPrice:3730}]};}return {acknowledged:true,orderId:20,timings:{providerMs:250}};},reconcile:async()=>{
   if(action.kind==='nativeUnitEntry')return {locked:false,outcome:'native-unit-filled',state};
   reads++;if(resolves&&reads===resolves){state={...base};details={};return {locked:false,outcome:'native-target-filled',state};}
   details={targetPendingReason:'target-not-known-working',targetRepricedWorking:true,targetStatus:1,siblingStatus:1,targetFillVolume:0,siblingFillVolume:0,targetLimitOffsetTicks:10};return {locked:true,outcome:null,state};
  },diagnostic:()=>details};
  run=createAutomatedScenario({source,adapter,trace,active:()=>true,mark:()=>3700,nativeAttested:true,clock:()=>at,delay:async ms=>{at+=ms;}});
  const result=await run.run();assert.equal(result.status,resolves?'passed':'stopped');assert.equal(mutations,2);assert.equal(reads,resolves||9);assert.equal(result.steps[1].verificationAttempts,reads);assert.equal(result.steps[1].acknowledged,true);
  if(!resolves){assert.equal(result.steps[1].failureStage,'verification');assert.equal(result.steps[1].targetLimitOffsetTicks,10);assert.equal(result.steps[1].locked,true);assert.equal(trace.isRecording(),true);assert.equal(run.pendingTraceOperation(),2);assert.equal(run.canSend(),false);trace.record('order-event',{statusCode:2,fillVolume:1});run.finishTrace();assert.equal(trace.isRecording(),false);assert.ok(trace.report().events.some(e=>e.event==='order-event'&&e.fillVolume===1));}
 }
});


test('late exact native exit proof annotates stopped scenario without changing status or resuming it',()=>{
 const {pendingScenarioExitKey,lateScenarioResult}=require('./practiceAutomatedScenario');
 const row={step:2,operation:'nativeExit',status:'stopped',acknowledged:true,locked:true,previousQuantity:1};
 const result={status:'stopped',steps:[row]},record={sentAt:1000,orderId:22,acknowledged:true,command:{route:'Order/modify',nativeTargetExit:true,protectedClose:true,body:{orderId:22}},context:{...base,positions:[{size:1}]}};
 const proof={outcome:'native-target-filled',locked:false},diagnostic={nativeTargetExit:true,outcome:proof.outcome,singlePairExitObserved:true,previousQuantity:1,currentQuantity:0,accountWorkingOrders:0,accountOpenPositions:0},key=pendingScenarioExitKey(result,record);assert.ok(key);
 const late=lateScenarioResult(result,key,record,proof,diagnostic,2100);
 assert.deepEqual(late,{...result,lateVerification:{outcome:'native-target-filled',elapsedAfterStopMs:2100,currentQuantity:0,workingOrders:0}});
 assert.equal(result.lateVerification,undefined);assert.equal(late.steps.at(-1).status,'stopped');
 for(const [r,p,d] of [[{...record,sentAt:1001},proof,diagnostic],[record,{...proof,locked:true},diagnostic],[record,proof,{...diagnostic,accountWorkingOrders:1}],[record,{...proof,outcome:'flat-confirmed'},diagnostic],[record,proof,null]])assert.equal(lateScenarioResult(result,key,r,p,d,2100),null);
});

test('coordinated preset runs one selected-pair reduction and one final close; mismatched survivor stops the run',async()=>{
 const {COORDINATED_SAMPLE}=require('./practiceAutomatedScenario');
 const plan=parseAutomatedScenario(COORDINATED_SAMPLE);
 assert.deepEqual(plan.steps.map(s=>s.op),['nativeEntry','nativeEntry','coordinatedReduction','coordinatedClose']);
 assert.throws(()=>parseAutomatedScenario(JSON.stringify({...plan,steps:plan.steps.slice(0,-1)})));
 assert.throws(()=>parseAutomatedScenario(JSON.stringify({...plan,steps:[plan.steps[0],plan.steps[0],...plan.steps.slice(2)]})));
 for(const wrong of [false,true]){
  let state={...base},run,last,at=0,mutations=[],parent=20,readCount=0;
  const trace=createTradingRecorder({wall:()=>at,mono:()=>at});
  const adapter={locked:()=>false,readBook:async()=>{readCount++;return state;},preview:async a=>{last=a;return preparePracticeCommand({...a,customTag:'rrp-fixture'},state);},
   submitReviewed:async ticket=>{
    assert.ok(run.canSend());mutations.push(ticket.route);at+=10;
    const id=parent;parent+=3;const b=ticket.body,dir=b.side===0?1:-1,distance=id===20?20:40;
    const o={accountId,contractId,parentOrderId:id,side:1-b.side,size:1,status:1,fillVolume:0};
    state={...state,positions:[{id:99,accountId,contractId,type:1,size:(state.positions[0]?.size??0)+1,averagePrice:3700}],orders:[...state.orders,{...o,id:id+1,type:4,linkedOrderId:id+2,stopPrice:3700-dir*distance},{...o,id:id+2,type:1,linkedOrderId:id+1,limitPrice:3700+dir*distance}]};
    return {acknowledged:true,orderId:id};
   },coordinatedClose:async request=>{
    assert.ok(run.canSend());assert.equal(request.scenarioBookKey,scenarioBookKey(state));last=request;at+=10;mutations.push(request.kind);
    if(request.kind==='coordinatedReduction'){
     assert.equal(request.retireTargetId,22);
     state={...state,positions:[{...state.positions[0],size:1}],orders:state.orders.filter(o=>o.parentOrderId===(wrong?20:23))};
    }else{assert.equal(request.retireTargetId,undefined);state={...base};}
    return {acknowledged:true,requestResults:['acknowledged','acknowledged','acknowledged']};
   },reconcile:async()=>({locked:false,state,outcome:{nativeUnitEntry:'native-unit-filled',coordinatedReduction:'protected-reduced',coordinatedClose:'protected-flat-confirmed'}[last.kind]})};
  run=createAutomatedScenario({source:COORDINATED_SAMPLE,adapter,trace,active:()=>true,mark:()=>3700,nativeAttested:true,clock:()=>at});
  const result=await run.run();assert.equal(result.status,wrong?'stopped':'passed',JSON.stringify(result));assert.deepEqual(mutations,wrong?['Order/place','Order/place','coordinatedReduction']:['Order/place','Order/place','coordinatedReduction','coordinatedClose']);
  assert.equal(trace.isRecording(),false);assert.equal(readCount,wrong?1:2);
 }
});


test('reviewed two-entry full close scenario compiles exact quantity two and requires flat end',()=>{
 const plan={schema:'rr-practice-automated-v1',name:'Full native close fixture',steps:[{op:'nativeEntry',side:'buy',stopTicks:200,targetTicks:200},{op:'nativeEntry',side:'buy',stopTicks:400,targetTicks:400},{op:'coordinatedClose'}]};
 assert.equal(parseAutomatedScenario(JSON.stringify(plan)).steps.length,3);
 for(const steps of [[plan.steps[0],plan.steps[2]],[plan.steps[0],plan.steps[1],{...plan.steps[2],quantity:2}],[plan.steps[0],{...plan.steps[1],side:'sell'},plan.steps[2]]])assert.throws(()=>parseAutomatedScenario(JSON.stringify({...plan,steps})));
 const pair=(id,parent,stopPrice,limitPrice)=>[{id,accountId,contractId,parentOrderId:parent,side:1,size:1,status:1,fillVolume:0,type:4,linkedOrderId:id+1,stopPrice},{id:id+1,accountId,contractId,parentOrderId:parent,side:1,size:1,status:1,fillVolume:0,type:1,linkedOrderId:id,limitPrice}];
 const book={...base,positions:[{id:99,accountId,contractId,type:1,size:2,averagePrice:3700}],orders:[...pair(21,20,3680,3720),...pair(31,30,3660,3740)]};
 const a=compileStep(plan.steps[2],book,3700,{nativeAttested:true}).action;
 assert.equal(a.quantity,2);assert.equal(a.kind,'coordinatedClose');assert.equal(Object.hasOwn(a,'retireTargetId'),false);assert.equal(a.scenarioBookKey,scenarioBookKey(book));
});

// ORDER-07 discovery plan: one market entry with a native trailing SL and TP.
const trailSrc=(over={})=>JSON.stringify({schema:'rr-practice-automated-v1',name:'Filled trailing bracket',steps:[{op:'bracketFillEntry',side:'buy',stopTicks:200,targetTicks:300,...over}]});
test('filled trailing bracket plan is exactly one market entry with 100–500 tick SL and TP',()=>{
 assert.equal(parseAutomatedScenario(trailSrc()).steps.length,1);
 for(const bad of [{stopTicks:99},{targetTicks:501},{side:'flat'},{extra:1}])assert.throws(()=>parseAutomatedScenario(trailSrc(bad)));
 const two=JSON.parse(trailSrc());two.steps.push({op:'nativeExit'});assert.throws(()=>parseAutomatedScenario(JSON.stringify(two)));
 assert.throws(()=>parseAutomatedScenario(JSON.stringify({...JSON.parse(trailSrc()),steps:[{op:'nativeExit'}]})));
 assert.throws(()=>compileStep(parseAutomatedScenario(trailSrc()).steps[0],base,3700),/attested/);
 const action=compileStep(parseAutomatedScenario(trailSrc()).steps[0],base,3700,{nativeAttested:true}).action;
 const body=preparePracticeCommand(action,base).body;
 assert.equal(body.type,2);assert.equal(body.stopLossBracket.type,5);assert.equal(body.takeProfitBracket.type,1);
});
function trailFixture(alter,source=trailSrc(),endAlter){
 let state={...base},at=0,mutations=0,run,reads=0;
 const trace=createTradingRecorder({wall:()=>at,mono:()=>at});
 const row={accountId,contractId,size:1,status:1,fillVolume:0};
 const adapter={locked:()=>false,readBook:async()=>{reads++;return reads>1&&endAlter?endAlter(state):state;},preview:async a=>preparePracticeCommand(a,state),submitReviewed:async ticket=>{
  assert.ok(run.canSend());at+=10;mutations++;const b=ticket.body,side=1-b.side;
  const orders=[{...row,id:31,type:5,side,parentOrderId:30,trailPrice:-20},{...row,id:32,type:1,side,parentOrderId:30,linkedOrderId:31,limitPrice:3730}];
  state={...state,positions:[{id:55,accountId,contractId,type:b.side===0?1:2,size:1,averagePrice:3700}],orders};
  if(alter)state=alter(state);
  return {acknowledged:true,orderId:30,timings:{providerMs:10,stateMs:3,authorizationMs:2}};
 },reconcile:async()=>({locked:false,outcome:'filled',state})};
 run=createAutomatedScenario({source,adapter,active:()=>true,mark:()=>3700,nativeAttested:true,trace,clock:()=>at});
 return {run,mutations:()=>mutations};
}
test('filled trailing bracket verifies the exact open book, records fixed child evidence and leaves it open without cleanup',async()=>{
 const f=trailFixture();
 const result=await f.run.run();
 assert.equal(result.status,'passed');assert.match(result.message,/still open/);
 assert.equal(f.mutations(),1);
 const step=result.steps[0];
 assert.equal(step.trailChildSign,'negative');assert.equal(step.trailChildTicks,200);assert.equal(step.trailChildHasStopPrice,false);assert.equal(step.trailChildStatus,1);assert.equal(step.targetChildStatus,1);assert.equal(step.stopLinksTarget,false);assert.equal(step.targetLinksStop,true);assert.equal(step.targetChildOffsetTicks,300);assert.equal(step.trailChildStopOffsetTicks,null);
 assert.ok(!JSON.stringify(result).includes('3730'));
});
test('filled trailing bracket stops, with no further mutation, on a wrong child shape or a changed final book',async()=>{
 for(const alter of [s=>({...s,orders:s.orders.map(o=>o.type===5?{...o,type:4,stopPrice:3680,trailPrice:null}:o)}),s=>({...s,orders:s.orders.slice(0,1)}),s=>({...s,orders:s.orders.map(o=>({...o,parentOrderId:99}))}),s=>({...s,positions:[{...s.positions[0],type:2}]})]){
  const f=trailFixture(alter);const result=await f.run.run();
  assert.equal(result.status,'stopped');assert.equal(f.mutations(),1);
 }
 const changed=trailFixture(null,trailSrc(),s=>({...s,orders:[...s.orders,{id:77,accountId,contractId,type:1,side:1,size:1,status:1,fillVolume:0,limitPrice:3800}]}));
 const result=await changed.run.run();assert.equal(result.status,'stopped');assert.equal(changed.mutations(),1);
});

test('when the engine refuses the filled trailing book, the fixed child evidence is still recorded and nothing else is sent',async()=>{
 let state={...base},at=0,mutations=0,run;
 const trace=createTradingRecorder({wall:()=>at,mono:()=>at});
 const row={accountId,contractId,size:1,status:1,fillVolume:0};
 const adapter={locked:()=>false,readBook:async()=>state,preview:async a=>preparePracticeCommand(a,state),submitReviewed:async ticket=>{
  assert.ok(run.canSend());at+=10;mutations++;const side=1-ticket.body.side;
  state={...state,positions:[{id:55,accountId,contractId,type:1,size:1,averagePrice:3700}],orders:[{...row,id:31,type:5,side,parentOrderId:30,trailPrice:null,stopPrice:3680},{...row,id:32,type:1,side,parentOrderId:30,linkedOrderId:31,limitPrice:3730}]};
  return {acknowledged:true,orderId:30,timings:{providerMs:10,stateMs:3,authorizationMs:2}};
 },reconcile:async()=>({locked:true,outcome:null,state})};
 run=createAutomatedScenario({source:trailSrc(),adapter,active:()=>true,mark:()=>3700,nativeAttested:true,trace,clock:()=>at});
 const result=await run.run();const step=result.steps[0];
 assert.equal(result.status,'stopped');assert.equal(mutations,1);
 assert.equal(step.trailChildSign,'missing');assert.equal(step.trailChildHasStopPrice,true);assert.equal(step.trailChildStopOffsetTicks,-200);assert.equal(step.targetChildOffsetTicks,300);assert.equal(step.stopLinksTarget,false);assert.equal(step.targetLinksStop,true);
});
