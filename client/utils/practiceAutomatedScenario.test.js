const test=require('node:test'),assert=require('node:assert/strict');
const {parseAutomatedScenario,scenarioBookKey,createAutomatedScenario,SAMPLE}=require('./practiceAutomatedScenario');
const {createTradingRecorder}=require('./tradingDiagnostics');
const {createPracticeExecution,preparePracticeCommand}=require('./projectxPracticeExecution');
const accountId=17,contractId='CON.F.US.MGC.G27',account={id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true};
const empty=()=>({accountId,contractId,accounts:[account],activeContract:true,tickSize:.1,orders:[],positions:[]});
const pending=JSON.stringify({schema:'rr-practice-automated-v1',name:'Limit lifecycle',steps:[{op:'limitEntry',side:'buy',offsetTicks:100},{op:'limitMove',offsetTicks:150},{op:'limitCancel'}]});
function fixture(source=SAMPLE,{onSend,onPreview,onRead,foreign=false,mark=()=>3700,trailDelta=0,nativeAttested=false,bracketFault=null}={}){
 let state=empty(),evidence=null,at=1000,runner,auth=true,operation=null;
 const sent=[],trace=createTradingRecorder({wall:()=>at,mono:()=>at}),now=()=>at;
 if(foreign)state={...state,positions:[{id:1,accountId,contractId:'CON.F.US.MNQ.Z26',type:1,size:1,averagePrice:3700}]};
 const read=async()=>{at+=10;onRead?.({state,sent,at,setState:v=>{state=v;}});return state;};
 const engine=createPracticeExecution({read,now,clock:now,durable:true,getTrailMarketPrice:mark,authorizeMutation:async()=>auth&&runner.canSend(),readOrderEvidence:async()=>evidence,send:async(route,body)=>{
  at+=10;sent.push(route);
  const reportedTrail=body.trailPrice==null?null:Number((Math.abs(body.trailPrice-mark())+trailDelta*.1).toPrecision(12));
  const row={id:42,accountId,contractId,type:body.type??1,side:body.side??0,size:body.size??1,fillVolume:0,status:1,limitPrice:body.limitPrice,stopPrice:body.stopPrice,trailPrice:reportedTrail,updateTimestamp:new Date(at).toISOString()};
  if(route==='Order/place'){
   if(body.type===2){evidence={...row,status:2,fillVolume:1,filledPrice:3700,customTag:body.customTag};state={...empty(),positions:[{id:8,accountId,contractId,type:body.side===0?1:2,size:1,averagePrice:3700}]};}
   else if(body.stopLossBracket){
    evidence=row;const price=body.type===1?body.limitPrice:body.stopPrice,sl=body.stopLossBracket,target=body.takeProfitBracket;
    const child=(id,type)=>({id,accountId,contractId,type,side:1-row.side,size:1,fillVolume:0,status:8,parentOrderId:row.id,updateTimestamp:row.updateTimestamp});
    const children=[{...child(43,sl.type),linkedOrderId:44,...(sl.type===5?{trailPrice:(row.side===0?-1:1)*Math.abs(sl.ticks*.1)}:{stopPrice:Number((price+sl.ticks*.1).toFixed(1))})},{...child(44,1),linkedOrderId:43,limitPrice:Number((price+target.ticks*.1).toFixed(1))}];
    if(bracketFault==='missing')children.pop();if(bracketFault==='unpriced')children[1].limitPrice=null;if(bracketFault==='unreported'){for(const c of children){delete c.limitPrice;delete c.stopPrice;delete c.trailPrice;}}if(bracketFault==='wrongReported')children[1].limitPrice+=1;if(bracketFault==='negative')children[1].limitPrice=-1;if(bracketFault==='trailLevel')children[0].trailPrice=Number((price+(row.side===0?-1:1)*Math.abs(sl.ticks)*.1).toFixed(1));if(bracketFault==='trailWrongSign')children[0].trailPrice=-children[0].trailPrice;if(bracketFault==='trailTicks')children[0].trailPrice=Math.abs(sl.ticks);
    state={...empty(),orders:[row,...children]};
    if(bracketFault==='activate'){evidence={...row,status:2,fillVolume:1,filledPrice:price};state={...empty(),positions:[{id:8,accountId,contractId,type:row.side===0?1:2,size:1,averagePrice:price}],orders:children.map(o=>({...o,status:1}))};}
   }
   else{evidence=row;state={...empty(),orders:[row]};}
  }else if(route==='Order/modify'){evidence={...evidence,...(body.limitPrice!==undefined?{limitPrice:body.limitPrice}:{}),...(body.stopPrice!==undefined?{stopPrice:body.stopPrice}:{}),...(body.trailPrice!==undefined?{trailPrice:reportedTrail}:{}),...(body.size!==undefined?{size:body.size}:{}),updateTimestamp:row.updateTimestamp};state={...empty(),orders:[evidence]};}
  else if(route==='Order/cancel'){const children=state.orders.filter(o=>o.parentOrderId===evidence.id);evidence={...evidence,status:3,updateTimestamp:row.updateTimestamp,...(children.length?{relatedEvidence:children.slice(0,bracketFault==='missingTerminal'?1:children.length).map(o=>({...o,status:3,updateTimestamp:row.updateTimestamp}))}:{})};state=bracketFault==='orphan'?{...empty(),orders:children.slice(0,1)}:empty();}
  else if(route==='Position/closeContract')state=empty();
  await onSend?.({runner,route,body,state,setState:v=>{state=v;}});
  return {success:true,errorCode:0,orderId:42};
 }});
 runner=createAutomatedScenario({source,trace,clock:now,mark,nativeAttested,active:()=>auth,setOperation:x=>{operation=x;},adapter:{locked:engine.locked,readBook:read,preview:async action=>{const ticket=await engine.preview(action);onPreview?.({runner,setState:v=>{state=v;}});return ticket;},submitReviewed:engine.confirmPracticeCommand,reconcile:()=>engine.reconcile({release:true}),diagnostic:engine.diagnostic}});
 return {runner,sent,trace,engine,revoke:()=>{auth=false;},state:()=>state};
}
test('automated plan is finite immutable data, starts and ends flat and rejects extra fields',()=>{
 const p=parseAutomatedScenario(SAMPLE);assert.ok(Object.isFrozen(p.steps[0]));
 for(const source of [SAMPLE.replace('"buy"','"XFA"'),SAMPLE.replace('"buy"','"buy","quantity":2'),SAMPLE.replace('"marketClose"','"nativeGroupClose"'),JSON.stringify({...p,steps:[p.steps[0],p.steps[0]]}),pending.replace('100','1'),JSON.stringify({...p,accountId:17})])assert.throws(()=>parseAutomatedScenario(source));
});
test('one-button market and pending lifecycle run through real preview, confirmation and reconciliation with mock transport',async()=>{
 for(const [source,expected] of [[SAMPLE,['Order/place','Position/closeContract']],[pending,['Order/place','Order/modify','Order/cancel']]]){
  const f=fixture(source);assert.equal(f.sent.length,0);
  const result=await f.runner.run();assert.equal(result.status,'passed',JSON.stringify(result));assert.deepEqual(f.sent,expected);assert.equal(f.state().orders.length+f.state().positions.length,0);
  assert.equal(f.trace.isRecording(),false);await assert.rejects(f.runner.run(),/only start once/);
 }
});
test('foreign exposure, changed book and stop before confirmation block every send',async()=>{
 for(const f of [fixture(SAMPLE,{foreign:true}),fixture(SAMPLE,{onPreview:({setState})=>setState({...empty(),positions:[{id:3,accountId,contractId,type:1,size:1,averagePrice:3700}]})}),fixture(SAMPLE,{onPreview:({runner})=>runner.stop()})]){
  assert.equal((await f.runner.run()).status,'stopped');assert.equal(f.sent.length,0);
 }
});
test('stop during acknowledgement still reconciles, unexpected exposure and ambiguous send never continue',async()=>{
 const stopped=fixture(SAMPLE,{onSend:({runner})=>runner.stop()});assert.equal((await stopped.runner.run()).status,'stopped');assert.equal(stopped.sent.length,1);assert.equal(stopped.engine.locked(),false);
 const changed=fixture(SAMPLE,{onSend:({setState,state})=>setState({...state,orders:[{id:55,accountId,contractId,type:1,side:1,size:1,status:1,fillVolume:0,limitPrice:3800}]})});assert.equal((await changed.runner.run()).status,'stopped');assert.equal(changed.sent.length,1);
 const uncertain=fixture(SAMPLE,{onSend:()=>{throw Error('fixture network');}});assert.equal((await uncertain.runner.run()).status,'stopped');assert.equal(uncertain.sent.length,1);assert.equal(uncertain.engine.locked(),true);
});
test('whole-account book fence is checked again in command preparation',()=>{
 const action={kind:'place',type:'market',side:'buy',quantity:1,scenarioBookKey:scenarioBookKey(empty())};
 assert.equal(preparePracticeCommand(action,empty()).route,'Order/place');
 assert.throws(()=>preparePracticeCommand(action,{...empty(),positions:[{id:8,accountId,contractId,type:1,size:1,averagePrice:3700}]}),/scenario book changed/);
 assert.throws(()=>preparePracticeCommand(action,{...empty(),accounts:[{...account,simulated:false}]}),/unavailable/);
});


test('compile failure exports only a fixed local reason and never sends or cleans up',async()=>{
 const {COORDINATED_SAMPLE}=require('./practiceAutomatedScenario');const trace=createTradingRecorder({wall:()=>1000,mono:()=>1000});
 const runner=createAutomatedScenario({source:COORDINATED_SAMPLE,trace,clock:()=>1000,mark:()=>null,nativeAttested:true,active:()=>true,adapter:{locked:()=>false,readBook:async()=>empty(),preview:()=>assert.fail('no preview'),submitReviewed:()=>assert.fail('no send'),coordinatedClose:()=>assert.fail('no cleanup')}});
 const r=await runner.run();assert.equal(r.status,'stopped');assert.equal(r.steps[0].failureStage,'compile');assert.equal(r.steps[0].failureReason,'native-readiness');assert.equal(r.steps[0].requests,0);
});

const stopPlan=side=>JSON.stringify({schema:'rr-practice-automated-v1',name:'Stop Market lifecycle',steps:[{op:'stopEntry',side,offsetTicks:100},{op:'stopMove',offsetTicks:150},{op:'stopCancel'}]});
test('reviewed Stop Market lifecycle uses the real guarded engine for both sides',async()=>{
 for(const side of ['buy','sell']){
  const prices=[],f=fixture(stopPlan(side),{onSend:({route,state})=>{if(route!=='Order/cancel'){assert.equal(state.orders[0].type,4);prices.push(state.orders[0].stopPrice);}}});
  const result=await f.runner.run();assert.equal(result.status,'passed',JSON.stringify(result));
  assert.deepEqual(prices,side==='buy'?[3710,3715]:[3690,3685]);
  assert.deepEqual(f.sent,['Order/place','Order/modify','Order/cancel']);assert.equal(f.state().orders.length+f.state().positions.length,0);
 }
});
test('Stop Market scenario rejects mixed operations and changed trigger price before send',async()=>{
 const source=stopPlan('buy');
 for(const bad of [source.replace('stopMove','limitMove'),source.replace('stopCancel','marketClose'),source.replace('"offsetTicks":100','"offsetTicks":1')])assert.throws(()=>parseAutomatedScenario(bad));
 let price=3700;
 const f=fixture(source,{mark:()=>price,onPreview:()=>{price=3711;}});
 assert.equal((await f.runner.run()).status,'stopped');assert.deepEqual(f.sent,[]);
});
test('Stop Market book identity includes exact stop price and rejects wrong order kind at move',()=>{
 const {compileStep}=require('./practiceAutomatedScenario');
 const o={id:42,accountId,contractId,type:4,side:0,size:1,status:1,fillVolume:0,stopPrice:3710},book={...empty(),orders:[o]};
 assert.notEqual(scenarioBookKey(book),scenarioBookKey({...book,orders:[{...o,stopPrice:3711}]}));
 assert.throws(()=>compileStep({op:'limitMove',offsetTicks:150},book,3700),/Expected one unfilled test limit/);
 assert.throws(()=>compileStep({op:'stopMove',offsetTicks:150},{...book,orders:[{...o,type:1,limitPrice:3690}]},3700),/Expected one unfilled test stop/);
});

const quantityPlan=(kind,side='buy')=>JSON.stringify({schema:'rr-practice-automated-v1',name:kind+' price and quantity lifecycle',steps:[{op:kind+'Entry',side,offsetTicks:100},{op:kind+'Move',offsetTicks:150},{op:kind+'Increase'},{op:kind+'Decrease'},{op:kind+'Cancel'}]});
const trailPlan=(side='buy')=>JSON.stringify({schema:'rr-practice-automated-v1',name:'Trailing entry lifecycle',steps:[{op:'trailEntry',side,offsetTicks:100},{op:'trailMove',offsetTicks:150},{op:'trailCancel'}]});
test('pending limit/stop quantity lifecycle retains order identity and price and sends size-only amendments',async()=>{
 for(const kind of ['limit','stop'])for(const side of ['buy','sell']){
  const payloads=[],books=[],f=fixture(quantityPlan(kind,side),{onSend:({body,state})=>{payloads.push(body);books.push(state);}});
  const result=await f.runner.run();assert.equal(result.status,'passed',JSON.stringify(result));
  assert.deepEqual(f.sent,['Order/place','Order/modify','Order/modify','Order/modify','Order/cancel']);
  assert.deepEqual(books.slice(0,4).map(b=>b.orders[0].size),[1,1,2,1]);
  assert.deepEqual(books.slice(0,4).map(b=>b.orders[0].id),[42,42,42,42]);
  const field=kind==='limit'?'limitPrice':'stopPrice',dir=(kind==='limit'?-1:1)*(side==='buy'?1:-1);
  assert.deepEqual(books.slice(0,4).map(b=>b.orders[0][field]),[3700+dir*10,3700+dir*15,3700+dir*15,3700+dir*15]);
  assert.deepEqual(payloads.slice(2,4),[{accountId,orderId:42,size:2},{accountId,orderId:42,size:1}]);
  assert.deepEqual(result.steps.map(r=>r.currentOrderQuantity),[1,1,2,1,0]);
  assert.equal(f.state().orders.length+f.state().positions.length,0);
 }
});
test('bounded quantity JSON rejects altered size, wrong sequence and mixing orders',()=>{
 const p=JSON.parse(quantityPlan('limit'));
 for(const steps of [[...p.steps.slice(0,2),{op:'limitIncrease',quantity:3},...p.steps.slice(3)],p.steps.filter(s=>s.op!=='limitDecrease'),[...p.steps.slice(0,2),{op:'stopIncrease'},...p.steps.slice(3)],[p.steps[0],p.steps[2],p.steps[1],...p.steps.slice(3)]])assert.throws(()=>parseAutomatedScenario(JSON.stringify({...p,steps})));
});
test('quantity resize book fence and crossed pending price stop without a follow-up mutation',async()=>{
 const {compileStep}=require('./practiceAutomatedScenario');
 const o={id:42,accountId,contractId,type:1,side:0,size:1,status:1,fillVolume:0,limitPrice:3685},book={...empty(),orders:[o]};
 const a=compileStep({op:'limitIncrease'},book,3700).action;
 assert.throws(()=>preparePracticeCommand(a,{...book,orders:[{...o,size:2}]}),/scenario book changed/);
 assert.throws(()=>compileStep({op:'limitIncrease'},book,3684),/non-marketable limit/);
 let mark=3700;
 const f=fixture(quantityPlan('limit'),{mark:()=>mark,onPreview:()=>{if(f.sent.length===2)mark=3684;}});
 assert.equal((await f.runner.run()).status,'stopped');assert.deepEqual(f.sent,['Order/place','Order/modify']);
});
test('unexpected resize evidence or a partial fill stops without decreasing or cancelling',async()=>{
 for(const change of [o=>({...o,size:1}),o=>({...o,fillVolume:1}),o=>({...o,id:43}),o=>({...o,limitPrice:3684})]){
  let count=0;
  const f=fixture(quantityPlan('limit'),{onSend:({state,setState})=>{if(++count===3)setState({...state,orders:[change(state.orders[0])]});}});
  assert.equal((await f.runner.run()).status,'stopped');assert.equal(f.sent.length,3);
 }
});
test('trailing entry and distance move use guarded level requests but verify actual provider distance in both directions',async()=>{
 for(const side of ['buy','sell']){
  const payloads=[],distances=[],f=fixture(trailPlan(side),{trailDelta:1,onSend:({body,state})=>{payloads.push(body);if(state.orders.length)distances.push(state.orders[0].trailPrice);}});
  const result=await f.runner.run();assert.equal(result.status,'passed',JSON.stringify(result));
  assert.deepEqual(f.sent,['Order/place','Order/modify','Order/cancel']);
  assert.equal(payloads[0].type,5);assert.deepEqual(payloads.slice(0,2).map(b=>b.trailPrice),side==='buy'?[3710,3715]:[3690,3685]);
  assert.deepEqual(distances,[10.1,15.1]);
  assert.deepEqual(result.steps.slice(0,2).map(r=>[r.expectedTrailTicks,r.actualTrailTicks]),[[100,101],[150,151]]);
  assert.equal(f.state().orders.length+f.state().positions.length,0);
 }
});
test('trailing plan, book, distance and market guard reject unsafe variants before dispatch',async()=>{
 const {compileStep}=require('./practiceAutomatedScenario');
 const p=JSON.parse(trailPlan());
 for(const steps of [[p.steps[0],{op:'trailMove',offsetTicks:5},p.steps[2]],[p.steps[0],{op:'limitMove',offsetTicks:150},p.steps[2]],[p.steps[0],p.steps[2]]])assert.throws(()=>parseAutomatedScenario(JSON.stringify({...p,steps})));
 const o={id:42,accountId,contractId,type:5,side:0,size:1,status:1,fillVolume:0,trailPrice:10},book={...empty(),orders:[o]};
 const a=compileStep({op:'trailMove',offsetTicks:150},book,3700).action;
 assert.equal(preparePracticeCommand(a,book).body.trailPrice,3715);
 assert.throws(()=>preparePracticeCommand(a,{...book,orders:[{...o,trailPrice:11}]}),/scenario book changed/);
 assert.throws(()=>compileStep({op:'trailMove',offsetTicks:100},book,3700),/distinct trailing level/);
 assert.equal(scenarioBookKey({...book,orders:[{...o,trailPrice:100.1}]}),null);
 let price=3700;const f=fixture(trailPlan(),{mark:()=>price,onPreview:()=>{price=3711;}});
 assert.equal((await f.runner.run()).status,'stopped');assert.deepEqual(f.sent,[]);
});

const attachedPlan=(kind='Limit',stopKind='fixed',side='buy')=>JSON.stringify({schema:'rr-practice-automated-v1',name:'Pending attached '+kind+' '+stopKind,steps:[{op:'bracket'+kind+'Entry',side,offsetTicks:100,stopKind,stopTicks:200,targetTicks:300},{op:'bracketCancel'}]});
test('attached pending bracket lifecycle verifies priced suspended children and cancels only the parent for fixed and trailing SL, both entry types and sides',async()=>{
 for(const kind of ['Limit','Stop'])for(const stopKind of ['fixed','trailing'])for(const side of ['buy','sell']){
  const requests=[],f=fixture(attachedPlan(kind,stopKind,side),{nativeAttested:true,onSend:({body})=>requests.push(body)});
  const result=await f.runner.run();assert.equal(result.status,'passed',JSON.stringify(result));
  assert.deepEqual(f.sent,['Order/place','Order/cancel']);assert.equal(requests[0].type,kind==='Limit'?1:4);assert.equal(requests[0].size,1);
  const dir=side==='buy'?1:-1;assert.deepEqual(requests[0].stopLossBracket,{type:stopKind==='fixed'?4:5,ticks:-dir*200});assert.deepEqual(requests[0].takeProfitBracket,{type:1,ticks:dir*300});
  assert.deepEqual(requests[1],{accountId,orderId:42});
  assert.deepEqual(result.steps.map(r=>r.suspendedChildOrders),[2,0]);assert.deepEqual(result.steps.map(r=>r.currentOrderQuantity),[1,0]);
 }
});
test('pending attached plan requires native attestation, exact scope and finite place-then-cancel sequence',async()=>{
 const {usesNativeScenario}=require('./practiceAutomatedScenario');const p=parseAutomatedScenario(attachedPlan());
 assert.equal(usesNativeScenario(p),true);assert.equal(usesNativeScenario(parseAutomatedScenario(pending)),false);
 const f=fixture(attachedPlan());assert.equal((await f.runner.run()).status,'stopped');assert.equal(f.sent.length,0);
 for(const steps of [[{...p.steps[0],quantity:2},p.steps[1]],[{...p.steps[0],stopTicks:5},p.steps[1]],[p.steps[0],{op:'limitMove',offsetTicks:150},p.steps[1]],[p.steps[0],{op:'limitCancel'}]])assert.throws(()=>parseAutomatedScenario(JSON.stringify({...p,steps})));
});
test('missing or unpriced suspended child or unexpected activation stops without sending parent cancellation',async()=>{
 for(const bracketFault of ['missing','wrongReported','negative','activate']){
  const f=fixture(attachedPlan(),{nativeAttested:true,bracketFault});
  assert.equal((await f.runner.run()).status,'stopped');assert.deepEqual(f.sent,['Order/place']);
 }
});
test('changed suspended child book stops before cancellation; missing terminal proof or orphan prevents a pass',async()=>{
 const f=fixture(attachedPlan(),{nativeAttested:true,onPreview:({setState})=>{if(f.sent.length===1){const b=f.state();setState({...b,orders:b.orders.map(o=>o.id===44?{...o,limitPrice:o.limitPrice+1}:o)});}}});
 assert.equal((await f.runner.run()).status,'stopped');assert.deepEqual(f.sent,['Order/place']);
 for(const bracketFault of ['missingTerminal','orphan']){
  const g=fixture(attachedPlan(),{nativeAttested:true,bracketFault});
  assert.equal((await g.runner.run()).status,'stopped');assert.deepEqual(g.sent,['Order/place','Order/cancel']);
 }
});

test('provider-owned trailing stop level and timestamp can move through every reviewed read without blocking the unchanged trailing entry amendment and cancellation',async()=>{
 for(const side of ['buy','sell']){
  let movements=0;
  const f=fixture(trailPlan(side),{trailDelta:2,onRead:({state,at,setState})=>{
   if(state.orders.length===1&&state.orders[0].type===5){
    const o=state.orders[0];movements++;
    setState({...state,orders:[{...o,stopPrice:3700+(side==='buy'?-1:1)*movements*.1,updateTimestamp:new Date(at).toISOString()}]});
   }
  }});
  const result=await f.runner.run();assert.equal(result.status,'passed',JSON.stringify(result));assert.ok(movements>=4);
  assert.deepEqual(f.sent,['Order/place','Order/modify','Order/cancel']);assert.deepEqual(result.steps.slice(0,2).map(r=>r.actualTrailTicks),[102,152]);
  assert.equal(f.state().orders.length+f.state().positions.length,0);
 }
});
test('moving trigger exception cannot permit a changed trailing entry distance, identity, size, status, side, fill, link, creation or other exposure',async()=>{
 const {compileStep}=require('./practiceAutomatedScenario');
 const o={id:42,accountId,contractId,type:5,side:0,size:1,status:1,fillVolume:0,trailPrice:10.2,stopPrice:3710,creationTimestamp:new Date(1).toISOString(),updateTimestamp:new Date(2).toISOString(),customTag:'rrp-fixture'},book={...empty(),orders:[o]};
 const changed={...book,orders:[{...o,stopPrice:3709.8,updateTimestamp:new Date(3).toISOString()}]};
 assert.equal(scenarioBookKey(book),scenarioBookKey(changed));
 const action=compileStep({op:'trailMove',offsetTicks:150},book,3700).action;
 assert.equal(preparePracticeCommand(action,changed).body.trailPrice,3715);
 const mutations=[{trailPrice:10.3},{id:43},{size:2},{status:6},{side:1},{fillVolume:1},{parentOrderId:43},{linkedOrderId:44},{creationTimestamp:new Date(4).toISOString()},{customTag:'rrp-other'}];
 for(const mutation of mutations){
  const next={...book,orders:[{...o,...mutation}]};
  assert.notEqual(scenarioBookKey(book),scenarioBookKey(next));
  assert.throws(()=>preparePracticeCommand(action,next),/scenario book changed/);
  const f=fixture(trailPlan(),{onPreview:({setState})=>{if(f.sent.length===1){const b=f.state();setState({...b,orders:[{...b.orders[0],...mutation}]});}}});
  // A fixture order has no original creation/tag; the mutation introduces one.
  const result=await f.runner.run();assert.equal(result.status,'stopped',JSON.stringify(mutation));assert.equal(result.steps[1].failureReason,'scenario-book-changed');assert.ok(f.trace.report().events.some(e=>e.event==='submit-error'&&e.reason==='scenario-book-changed'));assert.deepEqual(f.sent,['Order/place']);
 }
 const f=fixture(trailPlan(),{onPreview:({setState})=>{if(f.sent.length===1){const b=f.state();setState({...b,positions:[{id:8,accountId,contractId,type:1,size:1,averagePrice:3700}]});}}});
 const result=await f.runner.run();assert.equal(result.status,'stopped');assert.deepEqual(f.sent,['Order/place']);
});
test('ordinary reviewed trailing controls also keep stable facts exact without requiring a stationary trigger',async()=>{
 const o={id:42,accountId,contractId,type:5,side:0,size:1,status:1,fillVolume:0,trailPrice:10,stopPrice:3710,updateTimestamp:new Date(10).toISOString()};
 for(const kind of ['modifyTrail','cancel']){
  const action={kind,orderId:o.id,expectedSize:1,expectedTrailDistance:10,...(kind==='modifyTrail'?{price:3715,marketPrice:3700}:{})};
  for(const changed of [{stopPrice:3709.8,updateTimestamp:new Date(11).toISOString()},{trailPrice:11},{side:1},{size:2},{status:6},{fillVolume:1}]){
   let state={...empty(),orders:[o]},writes=0;
   const engine=createPracticeExecution({read:async()=>state,send:async()=>{writes++;return {success:true,errorCode:0,orderId:o.id};},authorizeMutation:async()=>true,getTrailMarketPrice:()=>3700});
   const ticket=await engine.preview(action);state={...state,orders:[{...o,...changed}]};
   if(Object.hasOwn(changed,'stopPrice')){await engine.confirmPracticeCommand(ticket);assert.equal(writes,1);}
   else{await assert.rejects(engine.confirmPracticeCommand(ticket));assert.equal(writes,0);}
  }
 }
});

test('a stopped bracket verification reports a fixed gate for the failed check, never provider data',async()=>{
 const {pendingBracketCheck,VERIFY_REASONS,BRACKET_GATES}=require('./practiceAutomatedScenario');
 const expected={missing:['verify-locked','bracket-book-shape'],wrongReported:['verify-locked','bracket-book-valid'],negative:['verify-locked','bracket-child-price-invalid'],activate:['verify-outcome-mismatch','bracket-book-shape']};
 for(const [bracketFault,[reason,detail]] of Object.entries(expected)){
  const f=fixture(attachedPlan(),{nativeAttested:true,bracketFault});
  const result=await f.runner.run(),row=result.steps.at(-1);
  assert.equal(result.status,'stopped');assert.equal(row.failureStage,'verification');
  assert.ok(VERIFY_REASONS.includes(row.failureReason));assert.ok(BRACKET_GATES.includes(row.failureDetail));
  assert.equal(row.failureReason,reason,bracketFault);assert.equal(row.failureDetail,detail,bracketFault);
  const trace=f.trace.report().events.find(e=>e.event==='verify-failure');
  assert.equal(trace.reason,'unverified-step');assert.equal(trace.cause,reason);assert.equal(trace.gate,detail);
  assert.deepEqual(f.sent,['Order/place']);
 }
 // The reported gate comes from the same check that admits the book.
 assert.equal(pendingBracketCheck({accountId,contractId,activeContract:true,tickSize:.1,positions:[],orders:[]}).gate,'bracket-book-shape');
});
test('a verification read that throws is reported by its sanitized category and route, not as a bare unverified step',async()=>{
 const f=fixture(attachedPlan(),{nativeAttested:true,onRead:({sent})=>{if(sent.length===1)throw Object.assign(Error('Practice order state unavailable.'),{providerReadRoute:'Order/v2/query',secret:'BEARER abc'});}});
 const result=await f.runner.run(),row=result.steps.at(-1);
 assert.equal(result.status,'stopped');assert.equal(row.failureStage,'verification');
 assert.equal(row.failureReason,'invalid-order');assert.equal(row.failureRoute,'Order/v2/query');assert.equal(row.failureDetail,undefined);
 const text=JSON.stringify([result,f.trace.report()]);assert.ok(!text.includes('BEARER')&&!text.includes('abc'));
 const t=f.trace.report().events.find(e=>e.event==='verify-failure');assert.equal(t.cause,'invalid-order');assert.equal(t.route,'Order/v2/query');
 assert.deepEqual(f.sent,['Order/place']);
});

test('resting bracket children without provider prices verify structurally, but a reported wrong price still stops',async()=>{
 for(const [kind,side,stopKind] of [['Limit','buy','fixed'],['Limit','sell','trailing'],['Stop','buy','fixed'],['Stop','sell','trailing']]){
  const f=fixture(attachedPlan(kind,stopKind,side),{nativeAttested:true,bracketFault:'unreported'});
  const result=await f.runner.run();
  assert.equal(result.status,'passed',kind+side+stopKind+JSON.stringify(result.steps.at(-1)));
  assert.equal(result.steps[0].childPriceEvidence,'unreported');assert.equal(result.steps[0].suspendedChildOrders,2);
  assert.deepEqual(f.sent,['Order/place','Order/cancel']);
 }
 const ok=fixture(attachedPlan(),{nativeAttested:true});const r=await ok.runner.run();
 assert.equal(r.status,'passed');assert.equal(r.steps[0].childPriceEvidence,'matched');
 const bad=fixture(attachedPlan(),{nativeAttested:true,bracketFault:'wrongReported'});
 const b=await bad.runner.run();assert.equal(b.status,'stopped');assert.deepEqual(bad.sent,['Order/place']);
 assert.equal(b.steps[0].failureReason,'verify-locked');
});

test('a resting trailing child reported as a direction-signed distance verifies, but the wrong sign stops',async()=>{
 for(const side of ['buy','sell']){
  const ok=fixture(attachedPlan('Stop','trailing',side),{nativeAttested:true});
  const r=await ok.runner.run();assert.equal(r.status,'passed',side+JSON.stringify(r.steps.at(-1)));
  assert.equal(r.steps[0].childPriceEvidence,'matched');assert.deepEqual(ok.sent,['Order/place','Order/cancel']);
  const bad=fixture(attachedPlan('Stop','trailing',side),{nativeAttested:true,bracketFault:'trailWrongSign'});
  const b=await bad.runner.run();assert.equal(b.status,'stopped',side);assert.equal(b.steps[0].failureDetail,'bracket-child-price-invalid',side);
  assert.deepEqual(bad.sent,['Order/place']);
 }
});

test('a trailing child price in an unexpected encoding stops and is classified without exporting its value',async()=>{
 for(const [bracketFault,encoding] of [['trailLevel','level'],['trailTicks','distance-ticks']]){
  for(const side of ['buy','sell']){
   const f=fixture(attachedPlan('Stop','trailing',side),{nativeAttested:true,bracketFault});
   const result=await f.runner.run(),row=result.steps.at(-1);
   assert.equal(result.status,'stopped',bracketFault+side);assert.equal(row.failureReason,'verify-locked');
   assert.equal(row.failureDetail,'bracket-child-price-invalid');assert.equal(row.failureTrailEncoding,encoding,bracketFault+side);
   assert.equal(Number.isSafeInteger(row.trailOffsetTicks),true);assert.equal(typeof row.trailOnTick,'boolean');if(encoding==='level'){assert.equal(row.trailOffsetTicks,side==='buy'?-200:200,bracketFault+side);assert.equal(row.trailOnTick,true);}
   assert.equal(JSON.stringify(result).includes('trailPrice'),false);
   assert.deepEqual(f.sent,['Order/place']);
  }
 }
 const ok=fixture(attachedPlan('Stop','trailing','buy'),{nativeAttested:true});
 assert.equal((await ok.runner.run()).status,'passed');
});
