const {test}=require('node:test');
const assert=require('node:assert/strict');
const {nativeMoveBook,selectMove,planMove,MOVE_REJECTIONS,validMove,movePriceValid,assessMove}=require('./practiceNativeUnitMove');
const {preparePracticeCommand,createPracticeExecution,validRecoveryRecord}=require('./projectxPracticeExecution');
const accountId=17,contractId='CON.F.US.MGC.G27',tickSize=.1;
const sentAt=Date.parse('2026-12-11T09:00:00Z'),stamp=new Date(sentAt).toISOString();
function fixture(short=false,count=2,kind='target'){
 const side=short?0:1,sign=short?-1:1,position={id:77,accountId,contractId,type:short?2:1,size:count,averagePrice:3780};
 const orders=Array.from({length:count},(_,i)=>{const parentOrderId=10*(i+1),base={accountId,contractId,parentOrderId,side,size:1,status:1,fillVolume:0,updateTimestamp:stamp};
  // All targets/SLs initially share prices. One selected child can move
  // without needing to change its sibling or the rank pairing.
  return [{...base,id:parentOrderId+1,type:4,stopPrice:3780-sign*20,linkedOrderId:null},{...base,id:parentOrderId+2,type:1,limitPrice:3780+sign*20,linkedOrderId:parentOrderId+1}];
 }).flat();
 const original={accountId,contractId,tickSize,activeContract:true,accounts:[{id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true}],positions:[position],orders};
 const previousPrice=3780+sign*(kind==='target'?20:-20),price=previousPrice+sign*(kind==='target'?5:-5);
 const action={kind:'nativeUnitMove',bookKey:nativeMoveBook(original).key,positionId:77,exitKind:kind,previousPrice,price,quantity:count,moveQuantity:1,marketPrice:3780};
 const command=preparePracticeCommand(action,original),ack={command,context:original,sentAt,orderId:command.body.orderId,acknowledged:true},after={...original,orders:orders.map(o=>o.id===ack.orderId?{...o,[kind==='target'?'limitPrice':'stopPrice']:price}:o)};
 return {original,action,command,ack,after,evidence:after.orders};
}
test('single unit split uses exact existing child ID and price only, for both sides and both exits',()=>{
 for(const short of [false,true])for(const count of [1,2,3])for(const kind of ['target','stop']){
  const f=fixture(short,count,kind);
  assert.deepEqual(f.command,{route:'Order/modify',body:{accountId,orderId:kind==='target'?12:11,[kind==='target'?'limitPrice':'stopPrice']:f.action.price},protectedClose:true,nativeUnitMove:true});
  assert.equal(validRecoveryRecord(f.ack,accountId,contractId,sentAt),true);
  assert.equal(movePriceValid(f.original,f.command.body,3780),true);
  assert.equal(movePriceValid(f.original,f.command.body,3700),false);
  for(const patch of [{bookKey:'stale'},{positionId:99},{quantity:count+1},{moveQuantity:2},{price:3780},{previousPrice:3780},{price:f.action.price+.025}])assert.throws(()=>preparePracticeCommand({...f.action,...patch},f.original));
  assert.throws(()=>preparePracticeCommand(f.action,{...f.original,activeContract:false}));
  assert.throws(()=>preparePracticeCommand(f.action,{...f.original,accounts:[{...f.original.accounts[0],name:'XFA'}]}));
  assert.equal(validMove(f.original,{...f.command.body,size:1}),null);
  assert.deepEqual(assessMove(f.ack,f.after,f.evidence),{groups:count,moved:true});
  assert.equal(assessMove(f.ack,f.original,f.evidence),null);
  assert.equal(assessMove({...f.ack,acknowledged:false},f.after,f.evidence),null);
  assert.equal(assessMove(f.ack,f.after,f.evidence.map(o=>o.id===f.ack.orderId?{...o,linkedOrderId:999}:o)),null);
  assert.equal(assessMove(f.ack,{...f.after,positions:[{...f.after.positions[0],averagePrice:3780.1}]},f.evidence),null);
  assert.equal(assessMove(f.ack,f.after,f.evidence.map(o=>o.id===f.ack.orderId?{...o,status:2,fillVolume:1}:o)),null);
 }
});
test('rank pairing chooses the correct member when splitting a common target and rejects moves requiring rebalance',()=>{
 const f=fixture(),original={...f.original,orders:f.original.orders.map(o=>o.id===21?{...o,stopPrice:3750}:o)};
 const a={...f.action,bookKey:nativeMoveBook(original).key,price:3790};
 // nearer TP must pair with farthest SL, which is the second parent.
 assert.equal(selectMove(original,a).orderId,22);
 const crossed={...original,orders:original.orders.map(o=>o.id===12?{...o,limitPrice:3790}:o)};
 const b={...a,bookKey:nativeMoveBook(crossed).key,previousPrice:3790,quantity:1,price:3795};
 assert.equal(selectMove(crossed,b),null);
});
test('reviewed native split sends once and only unlocks when all existing identities and prices verify',async()=>{
 const f=fixture();let state=f.original,evidence=f.original.orders,market=3780,sends=0,clears=0,checks=0;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,verifyNativeClose:async()=>{checks++;return true;},getTrailMarketPrice:()=>market,readProtectedCloseEvidence:async()=>evidence,send:async(route,body)=>{sends++;assert.equal(route,'Order/modify');assert.deepEqual(body,f.command.body);return {success:true,errorCode:0};},onVerified:()=>clears++});
 const ticket=await engine.preview(f.action);assert.equal(engine.requiresSafetyConfirmation(ticket),true);
 market=3806;await assert.rejects(engine.confirmPracticeCommand(ticket),/market or price changed/);assert.equal(sends,0);
 market=3780;await engine.confirmPracticeCommand(await engine.preview(f.action));assert.equal(checks,4);assert.equal(sends,1);
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state=f.after;evidence=f.evidence;const result=await engine.reconcile({release:true});
 assert.equal(result.outcome,'native-unit-moved');assert.equal(result.locked,false);assert.equal(engine.diagnostic().exactAmendmentVerified,true);assert.equal(sends,1);assert.equal(clears,1);
});
test('interrupted native move recovery checks every original terminal row before clearing flat lock',async()=>{
 const f=fixture();let state={...f.original,positions:[],orders:[]},evidence=f.original.orders,sends=0;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,recovery:{...f.ack,acknowledged:false},readProtectedCloseEvidence:async()=>evidence,readOrderEvidence:async()=>null,send:async()=>{sends++;}});
 await assert.rejects(engine.reviewFlatRecovery());
 evidence=f.original.orders.map(o=>({...o,status:3}));
 await engine.reviewFlatRecovery();await engine.confirmFlatRecovery();assert.equal(engine.locked(),false);assert.equal(sends,0);
});

test('two distinct targets can merge in either direction without changing either native stop',()=>{
 for(const short of [false,true]){
  const f=fixture(short),sign=short?-1:1;
  // Existing correct inverse rank pairing: nearer target, farther stop.
  const original={...f.original,orders:f.original.orders.map(o=>o.id===12?{...o,limitPrice:3780+sign*16}:o.id===21?{...o,stopPrice:3780-sign*16}:o)};
  const key=nativeMoveBook(original).key;
  for(const [source,dest,id] of [[3780+sign*16,3780+sign*20,12],[3780+sign*20,3780+sign*16,22]]){
   const action={...f.action,bookKey:key,previousPrice:source,price:dest,quantity:1};
   const b=selectMove(original,action);assert.deepEqual(b,{accountId,orderId:id,limitPrice:dest});
   const after={...original,orders:original.orders.map(o=>o.id===id?{...o,limitPrice:dest}:o)};
   assert.deepEqual(assessMove({...f.ack,context:original,orderId:id,command:{...f.command,body:b}},after,after.orders),{groups:2,moved:true});
  }
  const overshoot={...f.action,bookKey:key,previousPrice:3780+sign*16,price:3780+sign*20.1,quantity:1};
  assert.equal(planMove(original,overshoot).reason,MOVE_REJECTIONS.pairing);
  assert.equal(planMove(original,{...overshoot,bookKey:'stale'}).reason,MOVE_REJECTIONS.book);
  assert.equal(planMove(original,{...overshoot,price:3780}).reason,MOVE_REJECTIONS.market);
 }
});
