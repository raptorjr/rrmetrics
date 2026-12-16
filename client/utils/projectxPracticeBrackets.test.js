const {test}=require('node:test');
const assert=require('node:assert/strict');
const {preparePracticeCommand,createGuardedPracticeEntry,validRecoveryRecord}=require('./projectxPracticeExecution');
const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
const {defaultConfirmations}=require('./practiceConfirmationPreferences');
const accountId=7,contractId='CON.F.US.MGC.G27';
const account={id:accountId,name:'PRACTICE',simulated:true,canTrade:true,isVisible:true};
const base={accountId,contractId,tickSize:.1,activeContract:true,accounts:[account],positions:[],orders:[]};
const action={kind:'place',type:'limit',side:'buy',quantity:2,price:3780,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:10,targetTicks:20}};
const prefs={...defaultConfirmations(),pending:false,modify:false,cancel:false,close:false,scale:false};
function fixture({reject=false}={}){
 let at=Date.parse('2026-12-10T13:00:00Z'),mark=3781,orders=[],positions=[],history=new Map(),nonce=0,locked=false,auths=0;
 const calls=[],data=new Map(),stamp=()=>new Date(at).toISOString();
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>{if(locked)return fn(null);locked=true;try{return await fn({});}finally{locked=false;}}};
 const guard=()=>createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++nonce)}),g=guard();
 const row=(id,values)=>({id,accountId,contractId,limitPrice:null,stopPrice:null,trailPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null,creationTimestamp:stamp(),updateTimestamp:stamp(),...values});
 const setOrders=values=>{orders=values;for(const o of orders)history.set(o.id,o);};
 const terminalize=()=>{at+=100;for(const o of orders)history.set(o.id,{...o,status:3,updateTimestamp:stamp()});orders=[];positions=[];};
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],b=JSON.parse(opts.body);calls.push({route,b});
  let payload={'Auth/loginKey':{token:'fixture'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:{id:contractId,tickSize:.1,activeContract:true}},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];
  if(route==='Order/place'){
   assert.equal(locked,true);assert.equal(g.blocked(),true);assert.ok(b.stopLossBracket&&b.takeProfitBracket);at+=100;
   const p=row(42,{type:b.type,side:b.side,size:b.size,limitPrice:b.limitPrice,stopPrice:b.stopPrice,customTag:b.customTag,status:reject?5:b.type===2?2:1,...(b.type===2&&!reject?{filledPrice:3780.2,fillVolume:b.size}:{})});
   history.set(42,p);
   if(reject){payload={success:false,errorCode:2,errorMessage:'Brackets cannot be used with Position Brackets. You must enable Auto OCO Brackets.',orderId:42};}
   else{
    const filled=p.status===2,anchor=filled?p.filledPrice:b.limitPrice??b.stopPrice;
    assert.equal(Math.sign(b.stopLossBracket.ticks),b.side===0?-1:1);assert.equal(Math.sign(b.takeProfitBracket.ticks),b.side===0?1:-1);
    const sl=row(43,{type:b.stopLossBracket.type,side:1-b.side,size:b.size,parentOrderId:42,linkedOrderId:44,status:filled?1:8,...(b.stopLossBracket.type===5?{trailPrice:Math.abs(b.stopLossBracket.ticks)*.1}:{stopPrice:anchor+b.stopLossBracket.ticks*.1})});
    const tp=row(44,{type:1,side:1-b.side,size:b.size,parentOrderId:42,linkedOrderId:43,status:filled?1:8,limitPrice:anchor+b.takeProfitBracket.ticks*.1});
    setOrders(filled?[sl,tp]:[p,sl,tp]);
    if(filled)positions=[{id:55,accountId,contractId,type:b.side===0?1:2,size:b.size,averagePrice:anchor}];
    payload={orderId:42};
   }
  }
  if(route==='Order/modify'){
   assert.equal(locked,true);assert.equal(b.orderId,43);assert.deepEqual(Object.keys(b).sort(),['accountId','orderId','trailPrice'].sort());at+=100;
   setOrders(orders.map(o=>o.id===43?{...o,trailPrice:2,updateTimestamp:stamp()}:o));payload={};
  }
  if(route==='Order/cancel'){assert.equal(locked,true);assert.equal(b.orderId,42);terminalize();payload={};}
  if(route==='Order/searchById')payload={order:history.get(b.orderId)};
  if(!payload)throw Error('unexpected '+route);
  return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const open=(guard=g)=>createGuardedPracticeEntry({guard,management:true,allowChainedPending:true,username:'fixture',apiKey:'fixture',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,authorizeMutation:async()=>{auths++;return true;},getTrailMarketPrice:()=>mark,fetcher,now:()=>at,makeTag:()=> 'rrp-bracket-fixture'});
 return {g,guard,open,now:()=>at,mark:v=>mark=v,orders:()=>orders,positions:()=>positions,setPositions:values=>{positions=values;},setOrders,terminalize,auths:()=>auths,mutations:()=>calls.filter(x=>['Order/place','Order/modify','Order/cancel'].includes(x.route))};
}
test('flat-account attached entry is one native mutation, never independent exits; missing child holds lock and parent cancellation verifies both',async()=>{
 const f=fixture(),s=await f.open();
 await assert.rejects(async()=>s.submitDirect(action,()=>prefs));
 const ticket=await s.preview(action);assert.equal(s.requiresSafetyConfirmation(ticket),false); // preference still requires explicit bracket review
 await s.confirmPracticeCommand(ticket);
 assert.equal(f.mutations().length,1);assert.equal(f.g.recovery().record.command.body.stopLossBracket.type,4);
 assert.equal(validRecoveryRecord(f.g.recovery().record,accountId,contractId,f.now()),true);
 const all=f.orders();f.setOrders(all.slice(0,2));assert.equal((await s.reconcile()).locked,true);
 f.setOrders(all);assert.deepEqual(await s.reconcile(),{outcome:'working',locked:false});
 await assert.rejects(s.preview({kind:'modify',orderId:42,price:3779}),/attached brackets/);
 const cancel=await s.preview({kind:'cancel',orderId:42});assert.equal(s.requiresSafetyConfirmation(cancel),true);
 await s.confirmPracticeCommand(cancel);
 assert.deepEqual(await s.reconcile(),{outcome:'cancelled-with-linked-orders',locked:false});
 assert.deepEqual(f.mutations().map(x=>x.route),['Order/place','Order/cancel']);assert.equal(f.auths(),2);
});
test('filled entry with native trailing protection verifies actual distance and permits guarded linked trail amendment only',async()=>{
 const f=fixture(),s=await f.open();
 const entry={...action,type:'market',brackets:{...action.brackets,stopKind:'trailing'}};
 await s.confirmPracticeCommand(await s.preview(entry));
 assert.deepEqual(await s.reconcile(),{outcome:'filled',locked:false});
 const modify={kind:'modifyTrail',orderId:43,expectedSize:2,expectedTrailDistance:1,price:3779,marketPrice:3781};
 await assert.rejects(s.preview({kind:'protectedClose',positionId:55,nativeBracketConfirmed:true}));
 await assert.rejects(s.preview({...modify,expectedTrailDistance:.9}));
 const ticket=await s.preview(modify);assert.deepEqual(ticket.body,{accountId,orderId:43,trailPrice:3779});
 await s.confirmPracticeCommand(ticket);
 assert.equal(validRecoveryRecord(f.g.recovery().record,accountId,contractId,f.now()),true);
 assert.deepEqual(await s.reconcile(),{outcome:'modified',locked:false});
 assert.equal(s.diagnostic().trailingDistance.actualTicks,20);
 assert.deepEqual(f.mutations().map(x=>x.route),['Order/place','Order/modify']);
});
test('account mode rejection is a rejected tagged order, not an acknowledged bracket or an automatic mode switch',async()=>{
 const f=fixture({reject:true}),s=await f.open();
 await assert.rejects(s.confirmPracticeCommand(await s.preview(action)),/result not confirmed/);
 assert.equal(f.g.recovery().record.acknowledged,false);assert.equal(f.g.recovery().record.orderId,42);
 assert.deepEqual(await s.reconcile(),{outcome:'rejected',locked:false});
 assert.equal(f.mutations().length,1);
});
test('crossed bracket entry price stops before durable marker or provider send; flat recovery can retire exact terminal bracket entry',async()=>{
 const f=fixture(),s=await f.open(),ticket=await s.preview(action);
 f.mark(3779);await assert.rejects(s.confirmPracticeCommand(ticket),/No order sent/);assert.equal(f.g.blocked(),false);assert.equal(f.mutations().length,0);
 f.mark(3781);await s.confirmPracticeCommand(await s.preview(action));
 const other=f.guard(),restored=await f.open(other);assert.equal(restored.recoveryOnly,true);
 await assert.rejects(restored.reviewFlatRecovery(),/not verified flat/);
 f.terminalize();assert.equal(await restored.reviewFlatRecovery(),true);assert.equal(await restored.confirmFlatRecovery(),true);
 assert.equal(other.blocked(),false);assert.equal(f.mutations().length,1);
});
test('native brackets cannot be submitted while other contracts or net exposure exist',()=>{
 assert.throws(()=>preparePracticeCommand(action,{...base,orders:[{id:2,accountId,contractId:'CON.F.US.MNQ.H27'}]}),/flat Practice/);
 assert.throws(()=>preparePracticeCommand(action,{...base,positions:[{id:3,accountId,contractId:'CON.F.US.MNQ.H27'}]}),/flat Practice/);
});

test('filled native bracket requires the exact net average to agree with the parent fill for both sides',async()=>{
 for(const side of ['buy','sell']){
  const f=fixture(),s=await f.open();
  await s.confirmPracticeCommand(await s.preview({...action,type:'market',side}));
  const correct=f.positions();
  f.setPositions([{...correct[0],averagePrice:correct[0].averagePrice+.1}]);
  assert.equal((await s.reconcile()).locked,true);
  assert.equal(f.g.blocked(),true);
  f.setPositions(correct);
  assert.deepEqual(await s.reconcile(),{outcome:'filled',locked:false});
  assert.equal(f.mutations().length,1);
  assert.equal(f.auths(),1);
 }
});
test('short stop entry verifies correctly oriented native stop and target',async()=>{
 const f=fixture(),s=await f.open();
 await s.confirmPracticeCommand(await s.preview({...action,type:'stop',side:'sell'}));
 const all=f.orders(),sl=all.find(o=>o.type===4&&o.parentOrderId===42),tp=all.find(o=>o.type===1&&o.parentOrderId===42);
 assert.ok(Math.abs(sl.stopPrice-3781)<.0001);
 assert.ok(Math.abs(tp.limitPrice-3778)<.0001);
 assert.equal(sl.side,0);assert.equal(tp.side,0);
 f.setOrders(all.map(o=>o.id===sl.id?{...o,stopPrice:3779}:o));
 assert.equal((await s.reconcile()).locked,true);
 f.setOrders(all);
 assert.deepEqual(await s.reconcile(),{outcome:'working',locked:false});
 assert.equal(f.mutations().length,1);
});

// Exercise the real guarded device boundary that previously discarded the
// verified child evidence. Then pass that result to the actual chart adapter.
test('verified 10000-tick Practice entry returns scoped compact proof through guarded reconciliation and enables position handles',async()=>{
 const {projectLiveAccountOverlays,applyReadOnlyAccountOverlay}=require('./liveAccountOverlays');
 const {aggregateNativeUnitOrders,enableNativeUnitDrag,compactNativeUnitOrders,compactPositionMoveIntent}=require('./liveNativeUnitOverlays');
 for(const side of ['buy','sell']){
  const f=fixture(),s=await f.open();
  const entry={kind:'nativeUnitEntry',type:'market',side,quantity:1,nativeBracketConfirmed:true,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:10000,targetTicks:10000}};
  await s.confirmPracticeCommand(await s.preview(entry));
  const rows=f.orders();f.setOrders(rows.slice(0,1));
  const incomplete=await s.reconcile();assert.equal(incomplete.locked,true);assert.equal(incomplete.standbyRecord,undefined);
  f.setOrders(rows);const result=await s.reconcile();assert.equal(result.outcome,'native-unit-filled');assert.equal(result.locked,false);assert.equal(result.state,undefined);
  const sl=rows.find(o=>o.type===4),tp=rows.find(o=>o.type===1);
  assert.deepEqual(result.standbyRecord,{accountId,contractId,positionId:55,parentId:42,stopId:43,stopPrice:sl.stopPrice,targetId:44,targetPrice:tp.limitPrice});
  const snapshot={accountId,orderCoverage:'complete',orders:rows.map(o=>({...o,side:o.side===0?'Buy':'Sell'})),positions:f.positions().map(p=>({...p,side:p.type===1?'Long':'Short'}))};
  const book=projectLiveAccountOverlays({active:true,paperActive:false,state:{selected:String(accountId),accounts:[account],snapshot,sync:'current',stream:'connected'},markets:[{key:contractId,displaySymbol:'MGC'}]}).bySymbol.MGC;
  const aggregate=aggregateNativeUnitOrders({book,snapshot,accountId,tickSize:.1});assert.ok(aggregate);
  const compact=compactNativeUnitOrders(enableNativeUnitDrag(aggregate,true),[result.standbyRecord],3781);assert.equal(compact.nativeCompact,true);assert.equal(compact.orders.length,0);
  const captured={},chart={setFeatures(){},setTradingLocked:v=>captured.locked=v,setTradingConfig:v=>captured.config=v,setOrders:v=>captured.orders=v,setPositions:v=>captured.positions=v};
  const now=f.now(),series={status:'Connected',price:3781,market:{instrument:'MGC'},contract:{id:contractId,tickSize:.1,tickValue:1},livePriceObservation:{contractId,price:3781,receivedAt:now,observedAt:now}};
  applyReadOnlyAccountOverlay(chart,compact,series,'right',[],()=>'',undefined,now);assert.equal(captured.locked,false);assert.equal(captured.config.lineButtons.addStops,true);assert.equal(captured.orders.length,0);
  assert.equal(compactPositionMoveIntent(compact,{positionId:captured.positions[0].id,takeProfit:side==='buy'?3790:3770},3781).previousPrice,tp.limitPrice);
  assert.equal(compactPositionMoveIntent(compact,{positionId:captured.positions[0].id,stopLoss:side==='buy'?3770:3790},3781).previousPrice,sl.stopPrice);
  assert.equal(f.mutations().length,1);assert.equal(f.auths(),1);
 }
});
