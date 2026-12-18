const test=require('node:test'),assert=require('node:assert/strict');
const {parseAutomatedScenario,compileStep,createAutomatedScenario,SCENARIO_OPS}=require('./practiceAutomatedScenario');
const {createTradingRecorder}=require('./tradingDiagnostics');
const {preparePracticeCommand}=require('./projectxPracticeExecution');
const accountId=7,contractId='CON.F.US.MGC.G27',accounts=[{id:accountId,name:'PRACTICE',simulated:true,canTrade:true,isVisible:true}];
const base={accountId,contractId,accounts,tickSize:.1,activeContract:true,positions:[],orders:[]};
const plan=(side='buy',over={})=>({schema:'rr-practice-automated-v1',name:'Filled native bracket',steps:[{op:'nativeFillEntry',side,offsetTicks:50,stopTicks:200,targetTicks:300,...over},{op:'nativeExit'}]});
test('filled bracket scenario is one marketable fixed-SL entry followed by one native exit, and nothing else',()=>{
 assert.ok(SCENARIO_OPS.includes('nativeFillEntry'));
 const p=parseAutomatedScenario(JSON.stringify(plan()));assert.equal(p.steps.length,2);
 const bad=[plan('buy',{offsetTicks:49}),plan('buy',{offsetTicks:201}),plan('buy',{stopTicks:99}),plan('buy',{targetTicks:501}),plan('up'),plan('buy',{extra:1}),plan('buy',{stopKind:'trailing'})];
 for(const b of bad)assert.throws(()=>parseAutomatedScenario(JSON.stringify(b)));
 const good=plan();
 for(const steps of [[good.steps[0]],[good.steps[1],good.steps[0]],[good.steps[0],good.steps[0],good.steps[1]],[good.steps[0],good.steps[1],good.steps[1]],[good.steps[0],{op:'marketClose'}],[good.steps[0],{op:'bracketCancel'}],[{op:'nativeEntry',side:'buy',stopTicks:200,targetTicks:300},...good.steps]])assert.throws(()=>parseAutomatedScenario(JSON.stringify({...good,steps})));
});
test('entry compiles to a limit through the market with fixed native brackets, from a flat attested MGC book only',()=>{
 for(const side of ['buy','sell']){
  const step=parseAutomatedScenario(JSON.stringify(plan(side))).steps[0];
  assert.throws(()=>compileStep(step,base,3700),/attested/);
  assert.throws(()=>compileStep(step,{...base,contractId:'CON.F.US.MNQ.Z26'},3700,{nativeAttested:true}),/attested/);
  assert.throws(()=>compileStep(step,{...base,positions:[{id:1,accountId,contractId,type:side==='buy'?1:2,size:1,averagePrice:3700}]},3700,{nativeAttested:true}));
  const {action,limit}=compileStep(step,base,3700,{nativeAttested:true});
  assert.equal(limit,null);assert.equal(action.type,'limit');assert.equal(action.price,side==='buy'?3705:3695);
  const c=preparePracticeCommand({...action,customTag:'rrp-fixture'},base);
  assert.equal(c.nativeUnitEntry,true);assert.equal(c.body.type,1);assert.equal(c.body.limitPrice,action.price);assert.equal(c.body.side,side==='buy'?0:1);
  assert.deepEqual(c.body.stopLossBracket,{type:4,ticks:side==='buy'?-200:200});assert.deepEqual(c.body.takeProfitBracket,{type:1,ticks:side==='buy'?300:-300});
 }
});
function fixture(side,alter,{marks}={}){
 let state={...base},nextId=20,at=0,run,last,mutations=[],sent=[],mark=3700,canSendAfterMove=null;
 const trace=createTradingRecorder({wall:()=>at,mono:()=>at});
 const adapter={locked:()=>false,readBook:async()=>state,preview:async a=>{last=a;return preparePracticeCommand({...a,customTag:'rrp-fixture'},state);},submitReviewed:async ticket=>{
  assert.ok(run.canSend());at+=10;mutations.push(ticket.route);sent.push(ticket.body);const b=ticket.body;let orderId;
  if(ticket.nativeUnitEntry){
   const move=mark;mark=side==='buy'?b.limitPrice+10:b.limitPrice-10;canSendAfterMove=run.canSend();mark=move;
   const parentId=nextId++,sl=nextId++,tp=nextId++,dir=b.side===0?1:-1;orderId=parentId;
   const row={accountId,contractId,parentOrderId:parentId,side:1-b.side,size:1,status:1,fillVolume:0};
   state={...state,positions:[{id:99,accountId,contractId,type:b.side===0?1:2,size:1,averagePrice:3700}],orders:[{...row,id:sl,type:4,linkedOrderId:tp,stopPrice:3700-dir*20},{...row,id:tp,type:1,linkedOrderId:sl,limitPrice:3700+dir*30}]};
  }else if(ticket.nativeTargetExit){state={...state,orders:[],positions:[]};}
  else assert.fail('Unexpected route');
  if(alter)state=alter(state,last,mutations.length);
  return {acknowledged:true,orderId,timings:{providerMs:10,stateMs:3,authorizationMs:2}};
 },reconcile:async()=>({locked:false,outcome:{nativeUnitEntry:'native-unit-filled',nativeTargetExit:'native-target-filled'}[last.kind],state})};
 run=createAutomatedScenario({source:JSON.stringify(plan(side)),adapter,active:()=>true,mark:()=>mark,nativeAttested:true,trace,clock:()=>at});
 return {run,mutations,sent,canSendAfterMove:()=>canSendAfterMove};
}
test('a filled resting bracket parent verifies live linked children, then exits flat; a limit no longer marketable cannot be sent',async()=>{
 for(const side of ['buy','sell']){
  const f=fixture(side),r=await f.run.run();
  assert.equal(r.status,'passed',side+JSON.stringify(r.steps));
  assert.equal(f.mutations.length,2);assert.equal(f.sent[0].type,1);assert.equal(r.steps[0].outcome,'native-unit-filled');
  assert.equal(r.steps[0].currentQuantity,1);assert.equal(r.steps[1].workingOrders,0);assert.equal(r.steps[1].currentQuantity,0);
  assert.equal(f.canSendAfterMove(),false);
 }
});
test('missing or unlinked child, wrong parent, or extra order after the fill halts before any exit',async()=>{
 const faults=[s=>({...s,orders:s.orders.slice(1)}),s=>({...s,orders:s.orders.map(o=>({...o,linkedOrderId:null}))}),s=>({...s,orders:s.orders.map(o=>({...o,parentOrderId:987}))}),s=>({...s,orders:[...s.orders,{...s.orders[0],id:500,type:1,limitPrice:3800}]}),s=>({...s,positions:[{...s.positions[0],size:2}]})];
 for(const side of ['buy','sell'])for(const fault of faults){
  const f=fixture(side,(s,a,n)=>n===1?fault(s):s),r=await f.run.run();
  assert.equal(r.status,'stopped',side);assert.equal(f.mutations.length,1,side);
 }
});
