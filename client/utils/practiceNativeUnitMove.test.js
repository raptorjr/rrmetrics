const {test}=require('node:test');
const assert=require('node:assert/strict');
const {nativeMoveBook,selectMove,planMove,planBatchMove,batchMarketValid,MOVE_REJECTIONS,validMove,movePriceValid,assessMove,chartTargetExitRequested,planChartTargetExit,CHART_TARGET_REJECTIONS}=require('./practiceNativeUnitMove');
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
 const ticket=await engine.preview(f.action);assert.equal(engine.requiresSafetyConfirmation(ticket),false);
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

const {desiredPairs}=require('./dynamicPositionBrackets');
const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
function applyStep(context,body){
 return {...context,orders:context.orders.map(o=>o.id===body.orderId?{...o,...(body.limitPrice!==undefined?{limitPrice:body.limitPrice}:{stopPrice:body.stopPrice})}:o)};
}
function pairKey(rows){return rows.map(g=>g.targetTicks+':'+g.stopTicks).sort();}
test('bounded planner handles whole and partial multi-unit moves on either side without touching opposite prices or links',()=>{
 for(const short of [false,true])for(const count of [2,3])for(const kind of ['target','stop'])for(const moveQuantity of [2,count]){
  const f=fixture(short,count,kind),a={...f.action,moveQuantity},plan=planBatchMove(f.original,a);
  assert.equal(plan.steps.length,moveQuantity);
  assert.deepEqual(plan,planBatchMove(f.original,a));
  let state=f.original;
  for(const step of plan.steps){
   assert.equal(step.action.bookKey,nativeMoveBook(state).key);
   assert.equal(step.action.expectedOrderId,step.body.orderId);
   assert.equal(step.action.moveQuantity,1);
   assert.ok(validMove(state,step.body));
   assert.ok(movePriceValid(state,step.body,3780));
   const ack={...f.ack,context:state,command:preparePracticeCommand(step.action,state),orderId:step.body.orderId};
   state=applyStep(state,step.body);
   assert.equal(nativeMoveBook(state).key,step.afterKey);
   assert.deepEqual(assessMove(ack,state,state.orders),{groups:count,moved:true});
   assert.deepEqual(pairKey(nativeMoveBook(state).units),pairKey(desiredPairs(nativeMoveBook(state).allocation).flatMap(g=>Array.from({length:g.quantity},()=>g))));
  }
  assert.deepEqual(nativeMoveBook(state).allocation,plan.allocation);
  assert.equal(state.orders.filter(o=>o[kind==='target'?'limitPrice':'stopPrice']===a.price).length,moveQuantity);
  assert.deepEqual(state.orders.filter(o=>o.type===(kind==='target'?4:1)),f.original.orders.filter(o=>o.type===(kind==='target'?4:1)));
  assert.deepEqual(state.orders.map(o=>[o.id,o.parentOrderId,o.linkedOrderId,o.size]),f.original.orders.map(o=>[o.id,o.parentOrderId,o.linkedOrderId,o.size]));
  assert.equal(planBatchMove(f.original,{...a,bookKey:'old'}).steps,null);
  assert.equal(planBatchMove(f.original,{...a,moveQuantity:count+1}).steps,null);
  assert.equal(planBatchMove(f.original,{...a,price:3780}).steps,null);
  assert.equal(batchMarketValid(plan,3780,tickSize),true);
  assert.equal(batchMarketValid(plan,3900,tickSize),false);
 }
});
test('crossing a rank preserves the opposite allocation through a verified two-step reassignment',()=>{
 for(const short of [false,true])for(const kind of ['target','stop']){
  const f=fixture(short,2,kind),dir=short?-1:1,field=kind==='target'?'limitPrice':'stopPrice',sign=kind==='target'?dir:-dir;
  const original={...f.original,orders:f.original.orders.map(o=>o.id===12?{...o,limitPrice:3780+dir*16}:o.id===21?{...o,stopPrice:3780-dir*16}:o)};
  // Move the near exit beyond the far exit. Native pair ranks require
  // moving the other child as well, but not changing the opposite side.
  const action={...f.action,bookKey:nativeMoveBook(original).key,previousPrice:3780+sign*16,price:3780+sign*25,quantity:1,moveQuantity:1};
  assert.equal(selectMove(original,action),null);
  const plan=planBatchMove(original,action);assert.equal(plan.steps.length,2);
  let state=original;
  for(const step of plan.steps){assert.ok(validMove(state,step.body));assert.ok(Object.hasOwn(step.body,field));state=applyStep(state,step.body);}
  assert.deepEqual(nativeMoveBook(state).allocation,plan.allocation);
  assert.deepEqual(state.orders.filter(o=>o.type===(kind==='target'?4:1)),original.orders.filter(o=>o.type===(kind==='target'?4:1)));
 }
});
function batchFixture({count=3,mode='success'}={}){
 const f=fixture(false,count),action={...f.action,moveQuantity:count};let state=f.original,market=3780,at=sentAt,sends=0,clears=0,checks=0,reads=0,lock=false,serial=0;
 const data=new Map(),signal=new AbortController();
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>{if(lock)return fn(null);lock=true;try{return await fn({name:'fixture'});}finally{lock=false;}}};
 const guard=createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++serial)}),other=createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++serial)});
 const engine=createPracticeExecution({read:async()=>{reads++;if(lock)await assert.rejects(other.runNew(()=>assert.fail('interleaved browser send')));if(mode==='rate-before'&&reads===2||mode==='rate-after'&&sends===1&&clears===0||
   mode==='rate-between'&&clears===1&&sends===1||mode==='rate-second-read'&&clears===1&&sends===2)throw Error('HTTP 429');return state;},now:()=>at,durable:true,signal:signal.signal,
  verifyNativeClose:async()=>{checks++;return true;},getTrailMarketPrice:()=>market,readProtectedCloseEvidence:async()=>state.orders,
  beforeSend:attempt=>guard.mark(attempt),onAcknowledged:attempt=>guard.updateRecord(attempt),onVerified:()=>{
   clears++;guard.clearVerified();
   if(clears===1&&mode==='market')market=3900;
   if(clears===1&&mode==='disconnect')signal.abort();
   if(clears===1&&mode==='external')state={...state,orders:state.orders.map(o=>o.id===11?{...o,stopPrice:o.stopPrice-.1}:o)};
   if(clears===1&&mode==='expiry')at+=46000;
  },
  send:async(route,body)=>{
   assert.equal(route,'Order/modify');assert.equal(guard.owns(),true);assert.ok(validMove(state,body));sends++;
   if(mode==='uncertain'&&sends===2)return {success:true,errorCode:0};
   if(mode==='rejected'&&sends===2)return {success:false,errorCode:2};
   state=applyStep(state,body);return {success:true,errorCode:0};
  }});
 return {f,action,engine,guard,other,get:()=>({state,sends,clears,checks,reads,market,at}),changeState:s=>{state=s;},advance:ms=>{at+=ms;}};
}
test('one reviewed batch uses the existing durable interlock and verifies each child before the next',async()=>{
 const f=batchFixture(),ticket=await f.engine.previewNativeMove(f.action);
 assert.equal(ticket.nativeBatchMove,true);assert.equal(ticket.steps.length,3);assert.equal(f.engine.requiresSafetyConfirmation(ticket),false);
 assert.equal(f.get().sends,0);assert.equal(f.guard.blocked(),false);
 const result=await f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket));
 assert.deepEqual(result,{outcome:'native-batch-moved',completedSteps:3,totalSteps:3,locked:false,reason:null});
 assert.equal(f.get().sends,3);assert.equal(f.get().clears,3);assert.equal(f.get().checks,4);assert.equal(f.get().reads,10); // initial review, then one confirmation and two reconciliation reads per step
 assert.equal(f.guard.blocked(),false);assert.equal(f.engine.diagnostic().exactAmendmentVerified,true);
 await assert.rejects(f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket)));
 assert.equal(f.get().sends,3);
});
test('batch stops at the first unverified or rejected request and retains its exact durable record',async()=>{
 for(const mode of ['uncertain','rejected']){
  const f=batchFixture({mode}),ticket=await f.engine.previewNativeMove(f.action);
  const result=await f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket));
  assert.equal(result.outcome,null);assert.equal(result.completedSteps,1);assert.equal(result.totalSteps,3);assert.equal(result.locked,true);assert.equal(result.reason,'unverified-step');
  assert.equal(f.get().sends,2);assert.equal(f.get().clears,1);
  const record=f.guard.recovery().record;assert.equal(validRecoveryRecord(record,accountId,contractId,sentAt),true);
  assert.equal(record.orderId,ticket.steps[1].orderId);assert.equal(record.acknowledged,mode==='uncertain');
  await assert.rejects(f.other.runNew(()=>assert.fail('replayed')));
  await assert.rejects(f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket)));
  assert.equal(f.get().sends,2);
 }
});
test('batch never proceeds after market change, disconnect, external book change or expiry',async()=>{
 for(const mode of ['market','disconnect','external','expiry']){
  const f=batchFixture({mode}),ticket=await f.engine.previewNativeMove(f.action);
  const result=await f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket));
  assert.equal(result.outcome,null);assert.equal(result.completedSteps,1);assert.equal(result.totalSteps,3);
  assert.equal(f.get().sends,1);assert.equal(f.get().clears,1);assert.equal(f.guard.blocked(),false);
  assert.equal(f.engine.diagnostic().exactAmendmentVerified,false);
 }
});
test('whole-batch review is single-use, exact snapshot bound and expires without sending',async()=>{
 for(const mode of ['changed','expired']){
  const f=batchFixture(),ticket=await f.engine.previewNativeMove(f.action);
  if(mode==='changed')f.changeState({...f.f.original,orders:f.f.original.orders.map(o=>o.id===11?{...o,stopPrice:o.stopPrice-.1}:o)});
  else f.advance(15000);
  if(mode==='expired')await assert.rejects(f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket)));
  else assert.equal((await f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket))).outcome,null);
  assert.equal(f.get().sends,0);assert.equal(f.guard.blocked(),false);
 }
});

test('batch rate-limit failure never retries or sends the next amendment',async()=>{
 for(const mode of ['rate-before','rate-after']){
  const f=batchFixture({mode}),ticket=await f.engine.previewNativeMove(f.action);
  const result=await f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket));
  const sent=mode==='rate-after'?1:0;
  assert.equal(result.outcome,null);assert.equal(result.completedSteps,0);assert.equal(f.get().sends,sent);assert.equal(f.get().clears,0);
  assert.equal(result.locked,!!sent);assert.equal(f.guard.blocked(),!!sent);
  if(sent)assert.equal(f.guard.recovery().record.orderId,ticket.steps[0].orderId);
  await assert.rejects(f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket)));
  assert.equal(f.get().sends,sent);
 }
});

const {readNativeOrderSet,createPracticeRequestTrace}=require('./practiceNativeOrderReads');
test('native bulk reads preserve exact identities and require complete scoped results',async()=>{
 const f=fixture(false,3),c={...f.original,orders:f.original.orders.map(o=>({...o,creationTimestamp:new Date(sentAt-1000).toISOString()}))};
 const parents=[10,20,30].map(id=>({id,accountId,contractId,status:2}));
 for(const parentMode of [true,false]){
  const rows=parentMode?parents:c.orders,ids=rows.map(r=>r.id);let queries=0,lookups=0;
  const options={context:c,ids,parents:parentMode,now:()=>sentAt,lookup:async id=>{lookups++;return rows.find(r=>r.id===id);},query:async body=>{queries++;assert.equal(body.filter.accountId,accountId);assert.equal(body.filter.contractId,contractId);assert.deepEqual(body.filter.statuses,parentMode?[2]:undefined);assert.equal(body.includeTotalCount,true);return {orders:rows.slice().reverse(),totalCount:rows.length};}};
  assert.deepEqual(await readNativeOrderSet(options),rows);assert.equal(queries,1);assert.equal(lookups,0);
  assert.deepEqual(await readNativeOrderSet({...options,query:async()=>({orders:rows.slice(1),totalCount:rows.length})}),rows);assert.equal(lookups,ids.length);
  await assert.rejects(readNativeOrderSet({...options,query:async()=>({orders:[...rows,{...rows[0]}],totalCount:rows.length+1})}));
  await assert.rejects(readNativeOrderSet({...options,query:async()=>({orders:rows.map(r=>({...r,accountId:accountId+1})),totalCount:rows.length})}));
  await assert.rejects(readNativeOrderSet({...options,query:async()=>{throw Error('HTTP 429');}}));assert.equal(lookups,ids.length);
  assert.deepEqual(await readNativeOrderSet({...options,context:f.original}),rows);assert.equal(lookups,ids.length*2);assert.equal(queries,1);
 }
});
test('direct request trace counts attempts by allowlisted route and expires without leaking bodies',async()=>{
 let at=sentAt;const trace=createPracticeRequestTrace(async url=>{if(url.endsWith('Order/searchById'))throw Error('offline');return {status:url.endsWith('Account/search')?429:200};},()=>at);
 const request=route=>trace.fetch('https://api.topstepx.com/api/'+route,{headers:{Authorization:'secret'},body:'secret account'});
 await request('Account/search');await request('Order/modify');await assert.rejects(request('Order/searchById'));await request('unknown');
 assert.deepEqual(trace.report(),{windowSeconds:60,attempts:3,byRoute:{'Account/search':1,'Order/modify':1,'Order/searchById':1},lastRateLimit:'Account/search'});
 at+=60000;assert.deepEqual(trace.report(),{windowSeconds:60,attempts:0,byRoute:{},lastRateLimit:null});
});

const {readVerifiedNativeCloseState}=require('./practiceNativeGroupClose');
test('native confirmation reads filled parents then exactly one current whole book',async()=>{
 const f=fixture(false,3),c=f.original,events=[];
 const parents=[10,20,30].map(id=>({id,accountId,contractId,status:2,type:2,side:0,size:1,fillVolume:1,filledPrice:3780}));
 const options={lookupMany:async ids=>{events.push('parents');assert.deepEqual(ids,[10,20,30]);return parents;},read:async()=>{events.push('snapshot');return c;}};
 assert.equal(await readVerifiedNativeCloseState(c,options),c);assert.deepEqual(events,['parents','snapshot']);
 assert.equal(await readVerifiedNativeCloseState(c,{...options,read:async()=>f.after}),null);
 assert.equal(await readVerifiedNativeCloseState(c,{...options,lookupMany:async()=>parents.map(p=>({...p,fillVolume:0})),read:async()=>assert.fail('invalid parents must stop')}),null);
});
test('first native move reconciliation needs one exact complete post-send book; exceptions retain recovery',async()=>{
 for(const mode of ['success','changed','incomplete','recovery-read']){
  const f=fixture(),reads=[],evidenceReads=[];let state=f.original,afterReads=0,sent=false,clears=0;
  const engine=createPracticeExecution({read:async purpose=>{reads.push(purpose??'preflight');if(sent&&purpose==='reconcile'){afterReads++;if(mode==='changed'&&afterReads===1)return {...state,positions:[{...state.positions[0],averagePrice:3780.1}]};if((mode==='incomplete'||mode==='recovery-read')&&afterReads===1)return {...state,orders:state.orders.slice(1)};}return state;},now:()=>sentAt,durable:true,nativeSnapshotEvidence:true,
   verifyNativeClose:async()=>true,confirmNativeMoveState:async c=>{assert.equal(c,f.original);reads.push('parent-then-snapshot');return state;},getTrailMarketPrice:()=>3780,readProtectedCloseEvidence:async()=>{evidenceReads.push('exact');return state.orders;},send:async()=>{sent=true;state=f.after;return {success:true,errorCode:0};},onVerified:()=>{clears++;}});
  const ticket=await engine.previewNativeMove(f.action);await engine.confirmPracticeCommand(ticket);
  const result=await engine.reconcile({release:true});assert.equal(result.outcome,mode==='success'?'native-unit-moved':null);assert.equal(result.locked,mode!=='success');assert.equal(evidenceReads.length,0);assert.equal(clears,mode==='success'?1:0);assert.equal(afterReads,1);assert.equal(reads.includes('parent-then-snapshot'),true);
  if(mode==='recovery-read'){const verified=await engine.reconcile({release:true});assert.equal(verified.outcome,'native-unit-moved');assert.equal(evidenceReads.length,1);assert.equal(clears,1);}
 }
});

const {createPracticeFastPreflight}=require('./practiceFastPreflight');
const {captureNativeMoveWatermark,nativeMoveReceipt}=require('./practiceNativeMoveReceipt');
function nativeView(c,at=sentAt,generation={},barrier=10,receipt=null){
 const row={accountId:c.accountId,receivedAt:at,orderCoverage:'complete',orders:c.orders.map(o=>({...o,side:o.side===0?'Buy':'Sell'})),positions:c.positions.map(p=>({...p,side:p.type===1?'Long':'Short'}))};
 return {mode:'websocket',userStream:'User WebSocket connected',stale:false,baselineReady:true,unsafe:false,generation,orderBarrier:barrier,getOrderReceipt:()=>receipt,snapshot:{accounts:c.accounts,accountReceivedAt:at,snapshots:[row]},diagnostics:{lastRelayAt:at,counts:{account:0,position:0},subscribedAccountCount:1,rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0},orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0};
}
test('native fast preflight needs stable exact account-wide direct anchor and barriers',()=>{
 const f=fixture(false,3);let at=sentAt,v=nativeView(f.original),base=v;
 const fast=createPracticeFastPreflight({getView:()=>v,now:()=>at});
 fast.capture(f.original,at,v,{...v,orderBarrier:11});assert.equal(fast.nativeCandidate(f.original,f.action),null);
 fast.capture(f.original,at,v,v);const c=fast.nativeCandidate(f.original,f.action);assert.ok(c);assert.equal(c.valid(),true);
 for(const patch of [{orderBarrier:11},{generation:{}},{stale:true},{diagnostics:{...v.diagnostics,counts:{account:0,position:1}}},{snapshot:nativeView(f.after).snapshot},{orderConflicts:1}]){v={...base,...patch};assert.equal(c.valid(),false);assert.equal(fast.nativeCandidate(f.original,f.action),null);}
 v=base;at+=15001;assert.equal(c.valid(),false);
});
test('native stream proof requires exact post-send amended child and complete matching direct book',()=>{
 const f=fixture(false,3),before=nativeView(f.original),w=captureNativeMoveWatermark(before,f.ack,sentAt);assert.ok(w);
 const row=f.after.orders.find(o=>o.id===f.ack.orderId),r={id:row.id,accountId,contractId,status:row.status,seq:11,receivedAt:sentAt+100,updatedAt:sentAt,details:{...row,side:'Sell'}},at=sentAt+150;
 const v=nativeView(f.after,at,before.generation,11,r);
 assert.deepEqual(nativeMoveReceipt(v,w,f.ack,f.after,at),{status:'matched',receiptMs:100});
 for(const patch of [{seq:10},{receivedAt:sentAt-1},{updatedAt:sentAt+1},{status:2},{id:999},{details:{...r.details,fillVolume:1}},{details:{...r.details,parentOrderId:999}},{details:{...r.details,limitPrice:row.limitPrice+1}}])assert.notEqual(nativeMoveReceipt({...v,getOrderReceipt:()=>({...r,...patch})},w,f.ack,f.after,at).status,'matched');
 const missing={...r.details};delete missing.linkedOrderId;
 assert.notEqual(nativeMoveReceipt({...v,getOrderReceipt:()=>({...r,details:missing})},w,f.ack,f.after,at).status,'matched');
 for(const patch of [{generation:{}},{orderBarrier:12},{positionConflicts:1},{diagnostics:{...v.diagnostics,counts:{account:1,position:0}}},{snapshot:before.snapshot}])assert.notEqual(nativeMoveReceipt({...v,...patch},w,f.ack,f.after,at).status,'matched');
 assert.notEqual(nativeMoveReceipt(v,w,f.ack,{...f.after,orders:f.after.orders.slice(1)},at).status,'matched');
 assert.equal(captureNativeMoveWatermark({...before,orderConflicts:1},f.ack,sentAt),null);
});
test('native stream confirmation rechecks parent evidence and authorization; loss falls back before a single send',async()=>{
 for(const mode of ['fast','lost','parent-rejected']){
  const f=fixture();let state=f.original,valid=true,sends=0,parentReads=0,restConfirm=0,authCalls=0,postReads=0;
  const engine=createPracticeExecution({read:async purpose=>{if(purpose==='reconcile')postReads++;return state;},now:()=>sentAt,durable:true,nativeSnapshotEvidence:true,verifyNativeClose:async()=>true,
   confirmNativeMoveState:async()=>{restConfirm++;return state;},nativeFastPreflight:()=>({context:f.original,valid:()=>valid}),verifyNativeMoveParents:async()=>{parentReads++;return mode!=='parent-rejected';},authorizeMutation:async()=>{authCalls++;if(mode==='lost'&&authCalls===1)valid=false;return true;},getTrailMarketPrice:()=>3780,
   verifyNativeMoveStream:()=>({status:mode==='fast'?'matched':'unavailable'}),send:async()=>{sends++;state=f.after;return {success:true,errorCode:0};}});
  const ticket=await engine.previewNativeMove(f.action);
  if(mode==='parent-rejected'){await assert.rejects(engine.confirmPracticeCommand(ticket));assert.equal(sends,0);assert.equal(restConfirm,0);continue;}
  const result=await engine.confirmPracticeCommand(ticket);assert.equal(sends,1);assert.equal(parentReads,1);assert.equal(restConfirm,mode==='fast'?0:1);
  if(mode==='fast')assert.equal(result.preflightSource,'websocket-anchored');
  const verified=await engine.reconcile({release:true});assert.equal(verified.outcome,'native-unit-moved');assert.equal(verified.verificationSource,mode==='fast'?'stream+rest':'rest-book');assert.equal(postReads,1);
 }
});

const {createPracticeDeviceExecution,readPracticeNativeBook}=require('./projectxPracticeExecution');
function nativeDeviceFixture({stream=false,authority=null,tamper=null}={}){
 const f=fixture(false,3);let at=sentAt,barrier=10,receipt=null;const generation={},calls=[];
 let state={...f.original,orders:f.original.orders.map(o=>({...o,creationTimestamp:new Date(sentAt-1000).toISOString()}))};
 const parents=[10,20,30].map(id=>({id,accountId,contractId,status:2,type:2,side:0,size:1,fillVolume:1,filledPrice:3780}));
 const fetcher=async(url,options)=>{
  const route=url.split('/api/')[1],body=JSON.parse(options.body);calls.push(route);let data;
  if(route==='Account/search')data={accounts:state.accounts};
  else if(route==='Contract/searchById')data={contract:{id:contractId,activeContract:true,tickSize}};
  else if(route==='Position/searchOpen')data={positions:state.positions};
  else if(route==='Order/v2/query'){
   const rows=body.filter.statuses?.length===1&&body.filter.statuses[0]===2?parents:state.orders;
   data={orders:rows,totalCount:rows.length};
  }else if(route==='Order/modify'){
   assert.ok(validMove(state,body));at+=10;
   state={...state,orders:state.orders.map(o=>o.id===body.orderId?{...o,...(body.limitPrice!==undefined?{limitPrice:body.limitPrice}:{stopPrice:body.stopPrice}),updateTimestamp:new Date(at).toISOString()}:o)};
   const row=state.orders.find(o=>o.id===body.orderId);receipt={id:row.id,accountId,contractId,status:row.status,seq:++barrier,receivedAt:at,updatedAt:at,details:{...row,side:'Sell'}};data={};
  }else if(route==='Order/searchById')data={order:[...parents,...state.orders].find(o=>o.id===body.orderId)};
  else assert.fail('Unexpected request '+route);
  return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...data})};
 };
 const connect=()=>createPracticeDeviceExecution({getDeviceToken:async()=>'fixture-token',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,durable:true,includeSuspended:true,now:()=>at,fetcher,getTrailMarketPrice:()=>3780,...(stream?{getFastView:()=>{const v=nativeView(state,at,generation,barrier,receipt);return tamper?tamper(v,state):v;}}:{}),...(authority?{streamAuthority:authority}:{})});
 return {connect,calls,get:()=>state,advance:ms=>{at+=ms;}};
}
test('integrated direct transport moves three native exits repeatedly within measured request counts',async()=>{
 for(const stream of [true,false]){
  const f=nativeDeviceFixture({stream}),session=await f.connect();assert.equal(f.calls.length,4);
  const repeats=stream?5:3;
  for(let i=0;i<repeats;i++){
   const state=f.get(),from=i%2===0?3800:3805,to=i%2===0?3805:3800;
   const action={kind:'nativeUnitMove',bookKey:nativeMoveBook(state).key,positionId:77,exitKind:'target',previousPrice:from,price:to,quantity:3,moveQuantity:3,marketPrice:3780};
   const start=f.calls.length,ticket=await session.previewNativeMove(action),result=await session.confirmNativeMoveBatch(ticket);
   assert.equal(result.outcome,'native-batch-moved');assert.equal(result.completedSteps,3);assert.equal(session.locked(),false);
   const calls=f.calls.slice(start);assert.equal(calls.filter(r=>r==='Order/modify').length,3);assert.equal(calls.length,(stream?12:21)+(i===0?1:0));assert.equal(calls.includes('Contract/searchById'),false);/* exact contract metadata cached per session */assert.equal(calls.includes('Order/searchById'),false);
   assert.equal(session.diagnostic().streamPreflightSteps,stream?3:0);assert.equal(session.diagnostic().streamVerifiedSteps,stream?3:0);
   assert.equal(f.get().orders.filter(o=>o.type===1).every(o=>o.limitPrice===to),true);assert.equal(f.get().positions[0].size,3);
  }
  assert.equal(f.calls.length,5+repeats*(stream?12:21));
 }
});
test('native comparison read refreshes both complete books, never stale metadata or truncated rows',async()=>{
 const f=fixture(false,3),calls=[];let at=sentAt,truncate=false;
 const fetcher=async url=>{const route=url.split('/api/')[1];calls.push(route);return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...(route==='Order/v2/query'?{orders:f.original.orders,totalCount:f.original.orders.length+(truncate?1:0)}:{positions:f.original.positions})})};};
 const options={token:'fixture',baseline:f.original,startedAt:sentAt,signal:new AbortController().signal,fetcher,now:()=>at};
 assert.deepEqual(await readPracticeNativeBook(options),f.original);assert.deepEqual(calls,['Order/v2/query','Position/searchOpen']);
 truncate=true;await assert.rejects(readPracticeNativeBook(options));
 at+=15001;const before=calls.length;await assert.rejects(readPracticeNativeBook(options));assert.equal(calls.length,before);
});

const {nativeBatchCapacity}=require('./practiceNativeBatchCapacity');
test('known request budget leaves room for all steps including conservative fallback',()=>{
 const scope={steps:3,groups:3,direct:{attempts:80},shared:{attempts:100,providerCooldownMs:0}};
 assert.deepEqual(nativeBatchCapacity(scope),{allowed:true,knownAttempts:100,estimatedRemaining:39,ceiling:190,scope:'shared-observed',reason:null});
 assert.equal(nativeBatchCapacity({...scope,shared:{attempts:152}}).allowed,false);
 assert.equal(nativeBatchCapacity({...scope,shared:{attempts:0,providerCooldownMs:60000}}).reason,'provider-cooldown');
 assert.equal(nativeBatchCapacity({...scope,shared:null,direct:{attempts:152}}).allowed,false);
 assert.equal(nativeBatchCapacity({...scope,direct:{attempts:1,lastRateLimit:'Order/modify'}}).reason,'provider-cooldown');
});
test('multi-amendment capacity denial happens before the first provider mutation or durable marker',async()=>{
 const f=fixture(false,3);let sends=0,markers=0;
 const engine=createPracticeExecution({read:async()=>f.original,now:()=>sentAt,durable:true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3780,
  admitNativeBatch:async scope=>nativeBatchCapacity({...scope,direct:{attempts:152}}),send:async()=>{sends++;return {success:true,errorCode:0};},beforeSend:()=>{markers++;}});
 const ticket=await engine.previewNativeMove({...f.action,moveQuantity:3});
 const result=await engine.confirmNativeMoveBatch(ticket);assert.deepEqual(result,{outcome:null,completedSteps:0,totalSteps:3,locked:false,reason:'request-budget'});
 assert.equal(sends,0);assert.equal(markers,0);assert.equal(engine.locked(),false);assert.equal(engine.diagnostic().budgetAdmission.allowed,false);
 await assert.rejects(engine.confirmNativeMoveBatch(ticket));
});

const {createNativeParentLookup}=require('./practiceNativeGroupClose');
const {skipPracticeConfirmation,defaultConfirmations}=require('./practiceConfirmationPreferences');
test('filled parent evidence survives price-only changes but not new topology, expiry or invalid provider evidence',async()=>{
 const f=fixture(false,3),ids=[10,20,30];let at=sentAt,reads=0,invalid=false;
 const parents=ids.map(id=>({id,accountId,contractId,status:2,type:2,side:0,size:1,fillVolume:1,filledPrice:3780}));
 const cache=createNativeParentLookup({now:()=>at,load:async()=>{reads++;return parents.map(p=>({...p,fillVolume:invalid?0:1}));}});
 const rows=await cache.lookup(f.original,ids);rows[0].status=3;
 cache.observe(f.after);assert.equal((await cache.lookup(f.after,ids))[0].status,2);assert.equal(reads,1);
 const changed={...f.after,positions:[{...f.after.positions[0],id:78}]};cache.observe(changed);await cache.lookup(changed,ids);assert.equal(reads,2);
 at+=60001;invalid=true;await cache.lookup(changed,ids);await cache.lookup(changed,ids);assert.equal(reads,4);
 invalid=false;await cache.lookup(changed,ids);cache.clear();await cache.lookup(changed,ids);assert.equal(reads,6);
});
test('native preview can use a recent exact book without provider checks, and saved Modify preference controls both review sizes',async()=>{
 for(const moveQuantity of [1,3]){
  const f=fixture(false,3);let reads=0,checks=0;
  const engine=createPracticeExecution({read:async()=>{reads++;return f.original;},now:()=>sentAt,durable:true,nativePreviewBaseline:()=>f.original,confirmNativeMoveState:async c=>{checks++;return c;},getTrailMarketPrice:()=>3780,send:async()=>({success:true,errorCode:0})});
  const a={...f.action,moveQuantity},ticket=await engine.previewNativeMove(a);
  assert.equal(reads,0);assert.equal(checks,0);assert.equal(engine.requiresSafetyConfirmation(ticket),false);
  assert.equal(engine.requiresSafetyConfirmation({...ticket}),true);
  assert.equal(skipPracticeConfirmation(a,{...defaultConfirmations(),modify:false},engine.requiresSafetyConfirmation(ticket)),true);
  assert.equal(skipPracticeConfirmation(a,defaultConfirmations(),engine.requiresSafetyConfirmation(ticket)),false);
  for(const kind of ['nativeUnitEntry','nativeGroupClose','nativeTargetExit'])assert.equal(skipPracticeConfirmation({kind},{...defaultConfirmations(),modify:false},false),false);
 }
});

test('429 after one verified amendment preserves progress and locks only an unresolved send',async()=>{
 for(const count of [2,3])for(const mode of ['rate-between','rate-second-read']){
  const f=batchFixture({mode,count}),ticket=await f.engine.previewNativeMove(f.action);
  const result=await f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket));
  const unresolved=mode==='rate-second-read',sent=unresolved?2:1;
  assert.deepEqual(result,{outcome:null,completedSteps:1,totalSteps:count,locked:unresolved,
   reason:unresolved?'unverified-step':'preflight-stopped'});
  assert.equal(f.get().clears,1);
  assert.equal(f.guard.blocked(),unresolved);
  assert.equal(f.engine.diagnostic().exactAmendmentVerified,false);
  if(unresolved)assert.equal(f.guard.recovery().record.orderId,ticket.steps[1].orderId);
  const expected=ticket.steps.slice(0,sent).reduce((state,step)=>
   applyStep(state,{orderId:step.orderId,limitPrice:step.newPrice}),f.f.original);
  assert.deepEqual(f.get().state,expected);
  await assert.rejects(f.guard.runNew(()=>f.engine.confirmNativeMoveBatch(ticket)));
  assert.equal(f.get().sends,sent);
 }
});

test('chart cross-market target dispatch selects an exact farthest-stop-linked TP without changing other children',()=>{
 for(const short of [false,true])for(const count of [1,2,3]){
  const f=fixture(short,count),dir=short?-1:1;
  const original={...f.original,orders:f.original.orders.map(o=>o.id===10*count+1?{...o,stopPrice:3780-dir*25}:o)};
  const a={...f.action,kind:'nativeTargetExit',bookKey:nativeMoveBook(original).key,price:3780-dir*.5,nativeBracketConfirmed:true};
  assert.equal(chartTargetExitRequested(a,short?'short':'long',3780),true);
  assert.equal(chartTargetExitRequested({...a,exitKind:'stop'},short?'short':'long',3780),false);
  assert.equal(chartTargetExitRequested({...a,price:f.action.price},short?'short':'long',3780),false);
  const command=preparePracticeCommand(a,original);
  assert.deepEqual(command,{route:'Order/modify',body:{accountId,orderId:10*count+2,limitPrice:a.price},protectedClose:true,nativeTargetExit:true});
  assert.equal(planBatchMove(original,{...a,kind:'nativeUnitMove'}).steps,null);
  for(const patch of [{bookKey:'stale'},{positionId:99},{quantity:count+1},{moveQuantity:2},{exitKind:'stop'},{price:3780},{price:3780-dir*3},{nativeBracketConfirmed:false}]){
   assert.throws(()=>preparePracticeCommand({...a,...patch},original));
  }
  assert.throws(()=>preparePracticeCommand(a,{...original,activeContract:false}));
  assert.throws(()=>preparePracticeCommand(a,{...original,accounts:[{...original.accounts[0],name:'XFA'}]}));
 }
});
test('marketable drag does not silently substitute a different target level',()=>{
 const f=fixture(),c={...f.original,orders:f.original.orders.map(o=>o.id===21?{...o,stopPrice:3750}:o.id===22?{...o,limitPrice:3790}:o)};
 const a={...f.action,kind:'nativeTargetExit',bookKey:nativeMoveBook(c).key,quantity:1,price:3779.5,nativeBracketConfirmed:true};
 assert.equal(planChartTargetExit(c,a).reason,CHART_TARGET_REJECTIONS.pairing);
});
test('chart target review is explicit and reuses the verified terminal exit path, no transmission before confirmation',async()=>{
 const f=fixture(),c=f.original,a={...f.action,kind:'nativeTargetExit',price:3779.5,nativeBracketConfirmed:true};
 const b=preparePracticeCommand(a,c).body;
 let state=c,evidence=c.orders,sends=0,mark=3780;
 const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>mark,readProtectedCloseEvidence:async()=>evidence,send:async(route,body)=>{sends++;assert.equal(route,'Order/modify');assert.deepEqual(body,b);return {success:true,errorCode:0};}});
 const review=await engine.preview(a);
 assert.equal(sends,0);assert.equal(engine.requiresSafetyConfirmation(review),true);
 mark=3779;await assert.rejects(engine.confirmPracticeCommand(review),/market changed/);assert.equal(sends,0);
 mark=3780;await engine.confirmPracticeCommand(await engine.preview(a));assert.equal(sends,1);
 assert.equal((await engine.reconcile({release:true})).locked,true);
 const group=c.orders.filter(o=>o.parentOrderId===10);
 state={...c,positions:[{...c.positions[0],size:1}],orders:c.orders.filter(o=>o.parentOrderId!==10)};
 evidence=[...state.orders,...group.map(o=>o.type===1?{...o,status:2,fillVolume:1,limitPrice:a.price,filledPrice:3780}:{...o,status:3})];
 assert.equal((await engine.reconcile({release:true})).outcome,'native-target-filled');assert.equal(sends,1);
});


test('cross-market chart exit preserves exact valid drop at any distance rather than applying automatic close bounds',()=>{
 for(const short of [false,true]){
  const f=fixture(short,2),dir=short?-1:1;
  const a={...f.action,kind:'nativeTargetExit',nativeBracketConfirmed:true,dragMarketPrice:3780,marketPrice:3780};
  for(const distance of [0,.1,1,5,50,500]){
   const drop=Number((3780-dir*distance).toFixed(1));
   const action={...a,dragPrice:drop,price:drop};
   const cmd=preparePracticeCommand(action,f.original);
   assert.deepEqual(cmd,{route:'Order/modify',body:{accountId,orderId:12,limitPrice:drop},protectedClose:true,nativeTargetExit:true});
   const record={command:cmd,context:f.original,sentAt,orderId:12,acknowledged:true};
   assert.equal(validRecoveryRecord(record,accountId,contractId,sentAt),true);
  }
  const drop=Number((3780-dir*.1).toFixed(1));
  const moved={...a,dragPrice:drop,marketPrice:3780-dir*.2};
  assert.equal(preparePracticeCommand(moved,f.original).body.limitPrice,drop);
  for(const changed of [{dragPrice:3780+dir*.1},{dragPrice:3780-dir*.05},{dragPrice:NaN},{dragPrice:-1},{dragPrice:3780-dir*500,moveQuantity:2},{dragPrice:3780-dir*500,bookKey:'old'}])
   assert.throws(()=>preparePracticeCommand({...a,...changed},f.original));
  const tight={...f.original,orders:f.original.orders.map(o=>o.type===4?{...o,stopPrice:3780-dir*.4}:o)};
  const beyond=3780-dir*500;
  assert.equal(preparePracticeCommand({...a,bookKey:nativeMoveBook(tight).key,dragPrice:beyond},tight).body.limitPrice,beyond);
 }
});

test('fixed chart drop sends the reviewed price even when market moves before authorization and verifies exact pair',async()=>{
 for(const short of [false,true]){
  const f=fixture(short),dir=short?-1:1,drop=3780-dir*5;
  const a={...f.action,kind:'nativeTargetExit',nativeBracketConfirmed:true,dragPrice:drop,dragMarketPrice:3780};
  let mark=3780,sends=0,state=f.original,evidence=[];
  const engine=createPracticeExecution({read:async()=>state,now:()=>sentAt,durable:true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>mark,authorizeMutation:async()=>{mark=3780-dir*6;return true;},readProtectedCloseEvidence:async()=>evidence,send:async(route,body)=>{
   sends++;assert.equal(route,'Order/modify');assert.equal(body.limitPrice,drop);
   const pair=state.orders.filter(o=>o.parentOrderId===10);
   state={...state,positions:[{...state.positions[0],size:1}],orders:state.orders.filter(o=>o.parentOrderId!==10)};
   evidence=[...state.orders,...pair.map(o=>o.type===1?{...o,status:2,fillVolume:1,limitPrice:drop,filledPrice:drop+dir*.1}:{...o,status:3})];
   return {success:true,errorCode:0};}});
  const reviewed=await engine.preview(a);assert.equal(reviewed.body.limitPrice,drop);assert.equal(sends,0);
  await engine.confirmPracticeCommand(reviewed);assert.equal(sends,1);
  assert.equal((await engine.reconcile({release:true})).outcome,'native-target-filled');
 }
});

test('explicit chart release executes the prepared native target ticket without a popup and never uses the generic direct submit',async()=>{
 const {executeChartTargetRelease}=require('./practiceNativeUnitMove');
 for(const short of [false,true]){
  const f=fixture(short),dir=short?-1:1;
  const a={...f.action,kind:'nativeTargetExit',nativeBracketConfirmed:true,dragPrice:3780-dir*500,dragMarketPrice:3780};
  let sends=0,active=true,mark=3780,authorizations=0,records=0;
  const engine=createPracticeExecution({read:async()=>f.original,now:()=>sentAt,durable:true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>mark,authorizeMutation:async()=>{authorizations++;return true;},beforeSend:()=>{records++;},send:async(route,body)=>{sends++;assert.equal(route,'Order/modify');assert.equal(body.limitPrice,a.dragPrice);return {success:true,errorCode:0};}});
  const options={active:()=>active,execute:ticket=>engine.confirmPracticeCommand(ticket)};
  const reviewed=await engine.preview(a);
  for(const changed of [{kind:'modify'},{moveQuantity:2},{dragPrice:undefined},{nativeBracketConfirmed:false}]){
   await assert.rejects(executeChartTargetRelease({...a,...changed},reviewed,options));
  }
  await assert.rejects(executeChartTargetRelease(a,{...reviewed,nativeTargetExit:false},options));
  active=false;await assert.rejects(executeChartTargetRelease(a,reviewed,options));assert.equal(sends,0);
  active=true;mark=3780-dir*2;
  await assert.rejects(executeChartTargetRelease({...a,dragPrice:a.dragPrice+dir},reviewed,options));assert.equal(sends,0);assert.equal(records,0);
  await executeChartTargetRelease(a,reviewed,options);assert.equal(sends,1);assert.equal(records,1);assert.ok(authorizations>=1);
  await assert.rejects(executeChartTargetRelease(a,reviewed,options));assert.equal(sends,1);
 }
});

test('stream verification (owner decision 2026-12-21): exact event + matching stream book replaces the per-step REST book; anything else falls back',async()=>{
 const run=async(opts)=>{
  const f=nativeDeviceFixture({stream:true,...opts}),session=await f.connect();
  const state=f.get(),action={kind:'nativeUnitMove',bookKey:nativeMoveBook(state).key,positionId:77,exitKind:'target',previousPrice:3800,price:3805,quantity:3,moveQuantity:3,marketPrice:3780};
  const start=f.calls.length,result=await session.confirmNativeMoveBatch(await session.previewNativeMove(action));
  return {f,session,result,calls:f.calls.slice(start)};
 };
 // On: three amendments, no REST book after any of them.
 const on=await run({authority:()=>true});
 assert.equal(on.result.outcome,'native-batch-moved');assert.equal(on.result.completedSteps,3);assert.equal(on.session.locked(),false);
 assert.equal(on.calls.filter(r=>r==='Order/modify').length,3);
 assert.equal(on.session.diagnostic().streamOnlySteps,3);
 const off=await run({authority:()=>false});
 assert.equal(off.result.outcome,'native-batch-moved');assert.equal(off.session.diagnostic().streamOnlySteps,0);
 assert.ok(on.calls.length<off.calls.length,'stream verification saves requests: '+on.calls.length+' vs '+off.calls.length);
 // 13 → 4: one reviewed order read, then only the three amendments; the next
 // step is anchored on the stream-verified book inside the last REST book's 15 s.
 assert.deepEqual(on.calls,['Order/v2/query','Order/modify','Order/modify','Order/modify']);assert.equal(off.calls.length,13);
 // Stepped back mid-way: remaining steps read REST.
 let n=0;const mid=await run({authority:()=>++n<=1});
 assert.equal(mid.result.outcome,'native-batch-moved');assert.ok(mid.session.diagnostic().streamOnlySteps<3);
 // Real TopstepX stream: the stop child omits its link field (REST: explicit null).
 const oneSided=await run({authority:()=>true,tamper:v=>({...v,snapshot:{...v.snapshot,snapshots:v.snapshot.snapshots.map(r=>({...r,orders:r.orders.map(o=>{if(o.linkedOrderId!==null)return o;const c={...o};delete c.linkedOrderId;return c;})}))}})});
 assert.equal(oneSided.result.outcome,'native-batch-moved');assert.equal(oneSided.session.locked(),false);
 assert.equal(oneSided.session.diagnostic().streamOnlySteps,3,'one-sided links are the normal provider shape');
 assert.deepEqual(oneSided.calls,['Order/v2/query','Order/modify','Order/modify','Order/modify']);
 // A stream book that differs from the expected post-move book (e.g. a missed
 // fill elsewhere) never releases from the stream: REST decides.
 const differs=await run({authority:()=>true,tamper:(v)=>({...v,snapshot:{...v.snapshot,snapshots:v.snapshot.snapshots.map(r=>({...r,positions:r.positions.map(p=>({...p,size:p.size-1}))}))}})});
 assert.equal(differs.session.diagnostic().streamOnlySteps,0);
 assert.equal(differs.result.outcome,'native-batch-moved');
});
