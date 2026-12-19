const test=require('node:test'),assert=require('node:assert/strict');
const {parseAutomatedScenario,compileStep,createAutomatedScenario,scenarioBookKey,LEG_SAMPLE,SCENARIO_OPS}=require('./practiceAutomatedScenario');
const {legBook,legOutcome,validLegRecord,prepareLegCommand}=require('./practiceLegDiscovery');
const {createTradingRecorder}=require('./tradingDiagnostics');
const {createPracticeExecution,preparePracticeCommand,validRecoveryRecord}=require('./projectxPracticeExecution');
const accountId=7,contractId='CON.F.US.MGC.G27',accounts=[{id:accountId,name:'PRACTICE',simulated:true,canTrade:true,isVisible:true}];
const base={accountId,contractId,accounts,tickSize:.1,activeContract:true,positions:[],orders:[]};
const plan=(side='buy',over={})=>({schema:'rr-practice-automated-v1',name:'Leg discovery',steps:[{op:'bracketPairEntry',side,stopTicks:300,targetTicks:300,...over},{op:'legResize'},{op:'legExit'}]});
const iso=t=>new Date(t).toISOString();
// A two-contract filled pair: parent 20, stop 21, target 22.
function pairBook(side='buy',{target=2,stop=2,position=2,at=1000}={}){
 const long=side==='buy',exit=long?1:0;
 const o=(id,type,size,price)=>({id,accountId,contractId,type,side:exit,size,status:1,fillVolume:0,parentOrderId:20,linkedOrderId:id===21?22:21,updateTimestamp:iso(at),...(type===1?{limitPrice:price}:{stopPrice:price})});
 return {...base,positions:[{id:9,accountId,contractId,type:long?1:2,size:position,averagePrice:3700}],orders:[o(21,4,stop,long?3670:3730),o(22,1,target,long?3730:3670)]};
}
test('leg plan is exactly entry, resize, exit with bounded distances',()=>{
 for(const op of ['bracketPairEntry','legResize','legExit'])assert.ok(SCENARIO_OPS.includes(op));
 assert.equal(parseAutomatedScenario(LEG_SAMPLE).steps.length,3);
 for(const b of [plan('buy',{stopTicks:99}),plan('buy',{targetTicks:501}),plan('up'),plan('buy',{quantity:3}),{...plan(),steps:plan().steps.slice(0,2)},{...plan(),steps:[...plan().steps,{op:'legExit'}]},{...plan(),steps:[plan().steps[0],{op:'legExit'},{op:'legResize'}]},{...plan(),steps:[plan().steps[0],{op:'legResize',size:1},{op:'legExit'}]}])assert.throws(()=>parseAutomatedScenario(JSON.stringify(b)));
});
test('steps compile only from the attested MGC book they expect',()=>{
 for(const side of ['buy','sell']){
  const [entry,resize,exit]=parseAutomatedScenario(JSON.stringify(plan(side))).steps;
  assert.throws(()=>compileStep(entry,base,3700),/attested/);
  const {action}=compileStep(entry,base,3700,{nativeAttested:true});
  assert.equal(action.quantity,2);
  const c=preparePracticeCommand({...action,customTag:'rrp-fixture'},base);
  assert.equal(c.body.size,2);assert.deepEqual(c.body.stopLossBracket,{type:4,ticks:side==='buy'?-300:300});
  assert.throws(()=>compileStep(resize,base,3700,{nativeAttested:true}),/two-contract/);
  const r=compileStep(resize,pairBook(side),3700,{nativeAttested:true}).action;
  assert.deepEqual(preparePracticeCommand(r,pairBook(side)),{route:'Order/modify',body:{accountId,orderId:22,size:1},legDiscovery:'resize'});
  assert.throws(()=>compileStep(exit,pairBook(side),3700,{nativeAttested:true}),/resized/);
  const resized=pairBook(side,{target:1}),e=compileStep(exit,resized,3700,{nativeAttested:true}).action;
  assert.equal(e.price,side==='buy'?3698:3702);
  assert.deepEqual(preparePracticeCommand(e,resized),{route:'Order/modify',body:{accountId,orderId:22,limitPrice:e.price},legDiscovery:'exit'});
 }
});
test('the size guard stays for every action outside the runner and for other books',()=>{
 const b=pairBook('buy');
 const action={kind:'nativeLegResize',orderId:22,positionId:9,expectedSize:2,quantity:1,scenarioBookKey:scenarioBookKey(b)};
 const {scenarioBookKey:_,...normal}=action;
 assert.throws(()=>preparePracticeCommand(normal,b),/two-contract/);
 assert.throws(()=>preparePracticeCommand({kind:'modify',orderId:22,quantity:1,expectedSize:2,expectedPrice:3730},b));
 assert.throws(()=>preparePracticeCommand({...action,scenarioBookKey:scenarioBookKey({...b,contractId:'CON.F.US.MNQ.Z26'})},{...b,contractId:'CON.F.US.MNQ.Z26',orders:b.orders.map(o=>({...o,contractId:'CON.F.US.MNQ.Z26'})),positions:b.positions.map(p=>({...p,contractId:'CON.F.US.MNQ.Z26'}))}));
 assert.equal(prepareLegCommand({...action,orderId:21},b),null);
 assert.equal(prepareLegCommand({...action,quantity:2},b),null);
 assert.equal(prepareLegCommand(action,pairBook('buy',{target:1})),null);
 // A stale or non-marketable exit price never prepares.
 const resized=pairBook('buy',{target:1}),exit={kind:'nativeLegExit',orderId:22,positionId:9,expectedSize:1,expectedPrice:3730,price:3702,marketPrice:3700,scenarioBookKey:'x'};
 assert.equal(prepareLegCommand(exit,resized),null);
 assert.equal(prepareLegCommand({...exit,price:3690,marketPrice:3700},resized),null);
 assert.equal(prepareLegCommand({...exit,expectedPrice:3731,price:3698},resized),null);
});
test('outcome classes are fixed and anything else keeps the lock',()=>{
 const before=pairBook('buy'),sentAt=100000,row=o=>({...o,updateTimestamp:iso(sentAt+50)});
 const ack={context:before,command:{route:'Order/modify',body:{accountId,orderId:22,size:1},legDiscovery:'resize'},sentAt,orderId:22,acknowledged:true};
 const after=pairBook('buy',{target:1,at:sentAt+50});
 assert.equal(legOutcome(ack,after,row(after.orders[1])),'leg-resized-sibling-unchanged');
 const both=pairBook('buy',{target:1,stop:1,at:sentAt+50});
 assert.equal(legOutcome(ack,both,row(both.orders[1])),'leg-resized-sibling-resized');
 assert.equal(legOutcome({...ack,acknowledged:false},after,row(after.orders[1])),null);
 assert.equal(legOutcome(ack,after,{...row(after.orders[1]),updateTimestamp:iso(1)}),null);
 assert.equal(legOutcome(ack,{...after,orders:[after.orders[1]]},row(after.orders[1])),null);
 const exitBefore=pairBook('buy',{target:1});
 const exitAck={...ack,context:exitBefore,command:{route:'Order/modify',body:{accountId,orderId:22,limitPrice:3698},legDiscovery:'exit'}};
 const filled={...exitBefore.orders[1],status:2,fillVolume:1,updateTimestamp:iso(sentAt+50)};
 const one={...exitBefore,positions:[{...exitBefore.positions[0],size:1}]};
 assert.equal(legOutcome(exitAck,{...one,orders:[{...exitBefore.orders[0],size:1}]},filled),'leg-exit-sibling-reduced');
 assert.equal(legOutcome(exitAck,{...one,orders:[exitBefore.orders[0]]},filled),'leg-exit-sibling-unchanged');
 assert.equal(legOutcome(exitAck,{...one,orders:[]},filled),'leg-exit-sibling-gone');
 assert.equal(legOutcome(exitAck,{...one,orders:[{...exitBefore.orders[0],id:30,size:1,parentOrderId:null,linkedOrderId:null}]},filled),'leg-exit-sibling-replaced');
 assert.equal(legOutcome(exitAck,{...one,orders:[]},{...filled,status:1,fillVolume:0}),null);
 assert.equal(legOutcome(exitAck,{...exitBefore,orders:[exitBefore.orders[0]]},filled),null);
 assert.equal(legOutcome(exitAck,{...one,orders:[{...exitBefore.orders[0],stopPrice:3600}]},filled),null);
 // Durable recovery accepts only the exact stored leg scope.
 assert.equal(validLegRecord(ack),true);assert.equal(validLegRecord(exitAck),true);
 assert.equal(validLegRecord({...ack,command:{...ack.command,body:{...ack.command.body,size:2}}}),false);
 assert.equal(validRecoveryRecord(ack,accountId,contractId,sentAt+1000),true);
 assert.equal(validRecoveryRecord({...ack,command:{...ack.command,legDiscovery:'other'}},accountId,contractId,sentAt+1000),false);
});
// Provider simulator for the whole run. `sibling` decides what TopstepX does
// to the stop when the resized one-contract target fills.
function fixture(side,{sibling='reduce',resize='unchanged',reject=false}={}){
 const long=side==='buy',exit=long?1:0;let state={...base},at=1000,evidence=null,run;const sent=[];
 const trace=createTradingRecorder({wall:()=>at,mono:()=>at}),now=()=>at,mark=()=>3700;
 const read=async()=>{at+=10;return state;};
 const engine=createPracticeExecution({read,now,clock:now,durable:true,getTrailMarketPrice:mark,authorizeMutation:async()=>run.canSend(),readOrderEvidence:async()=>evidence,send:async(route,body)=>{
  at+=10;sent.push([route,{...body}]);const ts=iso(at);
  if(route==='Order/place'){
   const parent={id:20,accountId,contractId,type:2,side:body.side,size:2,status:2,fillVolume:2,filledPrice:3700,customTag:body.customTag,updateTimestamp:ts};
   const child=(id,type,price)=>({id,accountId,contractId,type,side:exit,size:2,status:1,fillVolume:0,parentOrderId:20,linkedOrderId:id===21?22:21,updateTimestamp:ts,...(type===1?{limitPrice:price}:{stopPrice:price})});
   evidence=parent;state={...base,positions:[{id:9,accountId,contractId,type:long?1:2,size:2,averagePrice:3700}],orders:[child(21,4,Number((3700+body.stopLossBracket.ticks*.1).toFixed(1))),child(22,1,Number((3700+body.takeProfitBracket.ticks*.1).toFixed(1)))]};
   return {success:true,errorCode:0,orderId:20};
  }
  if(reject&&body.size!==undefined)return {success:false,errorCode:3,errorMessage:'x'};
  if(body.size!==undefined){
   state={...state,orders:state.orders.map(o=>o.id===22?{...o,size:1,updateTimestamp:ts}:o.id===21&&resize==='both'?{...o,size:1,updateTimestamp:ts}:o)};
   evidence=state.orders.find(o=>o.id===22);return {success:true,errorCode:0};
  }
  const target=state.orders.find(o=>o.id===22);evidence={...target,limitPrice:body.limitPrice,status:2,fillVolume:1,updateTimestamp:ts};
  const stop=state.orders.find(o=>o.id===21);
  const left={reduce:[{...stop,size:1,updateTimestamp:ts}],unchanged:[stop],gone:[],replace:[{...stop,id:30,size:1,parentOrderId:null,linkedOrderId:null,updateTimestamp:ts}]}[sibling];
  state={...state,positions:[{...state.positions[0],size:1}],orders:left};
  return {success:true,errorCode:0};
 }});
 run=createAutomatedScenario({source:JSON.stringify(plan(side)),trace,clock:now,mark,nativeAttested:true,active:()=>true,delay:async ms=>{at+=ms;},adapter:{locked:engine.locked,readBook:read,preview:engine.preview,submitReviewed:engine.confirmPracticeCommand,reconcile:()=>engine.reconcile({release:true}),canRetry:()=>true,diagnostic:engine.diagnostic}});
 return {run,sent,state:()=>state};
}
for(const side of ['buy','sell'])for(const [sibling,outcome,stopSize] of [['reduce','leg-exit-sibling-reduced',1],['unchanged','leg-exit-sibling-unchanged',2],['gone','leg-exit-sibling-gone',0],['replace','leg-exit-sibling-replaced',1]])
 test(`${side} run records the provider reaction: ${sibling}`,async()=>{
  const f=fixture(side,{sibling}),r=await f.run.run();
  assert.equal(r.status,'passed',JSON.stringify(r));
  assert.deepEqual(r.steps.map(s=>s.outcome),['filled','leg-resized-sibling-unchanged',outcome]);
  assert.deepEqual(f.sent.map(s=>s[0]),['Order/place','Order/modify','Order/modify']);
  assert.deepEqual(f.sent[1][1],{accountId,orderId:22,size:1});
  const last=r.steps[2];assert.equal(last.legPositionSize,1);assert.equal(last.legStopSize,stopSize);assert.equal(last.legTargetSize,0);
  assert.ok(Number.isInteger(last.requests));
  assert.match(r.message,sibling==='gone'?/WITHOUT protection/:/remaining protection are/);
  // RR never cleans up: no fourth mutation.
  assert.equal(f.sent.length,3);
 });
test('a resize that also shrinks the stop is recorded, and the exit still runs',async()=>{
 const r=await fixture('buy',{resize:'both'}).run.run();
 assert.equal(r.steps[1].outcome,'leg-resized-sibling-resized');
 assert.equal(r.steps[1].legStopSize,1);
});
test('a rejected resize stops with no exit and no retry',async()=>{
 const f=fixture('buy',{reject:true}),r=await f.run.run();
 assert.equal(r.status,'stopped');assert.equal(r.steps.length,2);assert.equal(r.steps[1].failureStage,'submission');
 assert.equal(f.sent.length,2);
});
test('leg book shape is strict',()=>{
 assert.ok(legBook(pairBook()));
 assert.equal(legBook({...pairBook(),contractId:'CON.F.US.MNQ.Z26'}),null);
 const b=pairBook();assert.equal(legBook({...b,orders:[...b.orders,{...b.orders[0],id:23}]}),null);
 assert.equal(legBook({...b,orders:[{...b.orders[0],parentOrderId:99},b.orders[1]]}),null);
 assert.equal(legBook({...b,orders:[{...b.orders[0],fillVolume:1},b.orders[1]]}),null);
});
