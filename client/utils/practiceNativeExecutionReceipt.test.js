const {test}=require('node:test'),assert=require('node:assert/strict');
const {nativeExecutionReceipt}=require('./practiceNativeExecutionReceipt');
const {preparePracticeCommand,createPracticeExecution}=require('./projectxPracticeExecution');
const {captureOrderWatermark}=require('./practiceStreamReceipt');
const {planCoordinatedClose,coordinatedRecoveryRecord}=require('./practiceCoordinatedCloseExperiment');
const {fingerprint}=require('./practiceNativeGroupInspector');
const {nativeCloseState,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
const accountId=7,contractId='CON.F.US.MGC.G27',sentAt=100000,now=()=>sentAt+500,stamp=new Date(sentAt).toISOString();
const account={id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true};
const scope={accountId,contractId,tickSize:.1,activeContract:true,accounts:[account]},flat={...scope,orders:[],positions:[]};
function pair(i,side){
 const parentId=10*i,sign=side===0?1:-1,filledPrice=3700+i*sign;
 const parent={accountId,contractId,id:parentId,type:2,side,size:1,status:2,fillVolume:1,filledPrice,customTag:'rrp-fixture-'+i,updateTimestamp:stamp};
 const base={accountId,contractId,parentOrderId:parentId,side:1-side,size:1,status:1,fillVolume:0,updateTimestamp:stamp};
 return {parent,stop:{...base,id:parentId+1,type:4,stopPrice:filledPrice-sign*20,linkedOrderId:null},target:{...base,id:parentId+2,type:1,limitPrice:filledPrice+sign*20,linkedOrderId:parentId+1}};
}
function book(groups,side){
 return {...scope,orders:groups.flatMap(g=>[g.stop,g.target]),positions:groups.length?[{accountId,contractId,id:99,type:side===0?1:2,size:groups.length,averagePrice:groups.reduce((n,g)=>n+g.parent.filledPrice,0)/groups.length}]:[]};
}
function observations(ack,state,rows){
 const receipts=rows.map((o,i)=>({id:o.id,accountId,contractId,status:o.status,seq:11+i,updatedAt:Date.parse(o.updateTimestamp),receivedAt:sentAt+200,details:{...o,side:o.side===0?'Buy':'Sell'}}));
 const generation={},before={mode:'websocket',userStream:'User WebSocket connected',stale:false,baselineReady:true,unsafe:false,generation,orderBarrier:10,orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0,diagnostics:{rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0,counts:{position:4,account:8},subscribedAccountCount:1,lastRelayAt:sentAt}};
 const view={...before,orderBarrier:10+receipts.length,diagnostics:{...before.diagnostics,counts:{position:5,account:9}},snapshot:{accounts:[account],accountReceivedAt:sentAt,snapshots:[{accountId,receivedAt:sentAt,orderCoverage:'complete',orders:state.orders.map(o=>({...o,side:o.side===0?'Buy':'Sell'})),positions:state.positions.map(p=>({...p,side:p.type===1?'Long':'Short'}))}]},getOrderReceiptsAfter:()=>receipts};
 return {view,receipts,watermark:captureOrderWatermark(before,ack)};
}
function entry(side,count){
 const prior=count?[pair(1,side)]:[],added=pair(count+1,side),context=book(prior,side),state=book([...prior,added],side);
 const action={kind:'nativeUnitEntry',type:'market',quantity:1,side:side===0?'buy':'sell',...(count?{positionId:99}:{}),customTag:added.parent.customTag,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:200,targetTicks:200},nativeBracketConfirmed:true};
 const ack={command:preparePracticeCommand(action,context),context,sentAt,orderId:added.parent.id,acknowledged:true};
 const evidence={entry:added.parent,protection:context.orders};
 return {ack,context,state,evidence,action,...observations(ack,state,[added.parent,added.stop,added.target])};
}
function close(side,count){
 const context=book(Array.from({length:count},(_,i)=>pair(i+1,side)),side);
 const plan=planCoordinatedClose(context,fingerprint(context),null,count),record={...plan,sentAt,results:plan.requests.map(()=> 'acknowledged')};
 const ack=coordinatedRecoveryRecord(record),state=flat,evidence=context.orders.map(o=>({...o,status:3}));
 const market={accountId,contractId,id:80,type:2,side:1-side,size:count,status:2,fillVolume:count,updateTimestamp:stamp};
 const v=nativeCloseState(context,null),request={positionId:99,quantity:count,bookKey:nativeCloseBookKey(v.position,v.orders)};
 return {ack,context,state,evidence,request,...observations(ack,state,[...evidence,market])};
}
function check(f,view=f.view,ack=f.ack,state=f.state,evidence=f.evidence){return nativeExecutionReceipt(view,f.watermark,ack,state,evidence,now()).status;}
test('complete exact post-send receipts corroborate independent direct entry and close for both sides',()=>{
 for(const side of [0,1])for(const f of [entry(side,0),entry(side,1),close(side,1),close(side,2)]){
  assert.equal(check(f),'matched');
  const rows=f.receipts.map(r=>({...r,details:{...r.details}})),stop=rows.find(r=>r.details.type===4);
  delete stop.details.linkedOrderId;
  const projected=f.view.snapshot.snapshots[0],orders=projected.orders.map(o=>{if(o.id!==stop.id)return o;const row={...o};delete row.linkedOrderId;return row;});
  assert.equal(check(f,{...f.view,getOrderReceiptsAfter:()=>rows,snapshot:{...f.view.snapshot,snapshots:[{...projected,orders}]}}),'matched');
 }
});
test('late, incomplete, conflicting, foreign or stale event evidence cannot replace the final REST book',()=>{
 for(const f of [entry(0,0),entry(1,1),close(0,1),close(1,2)]){
  const r=f.receipts[0],v=f.view,rows=v.snapshot.snapshots;
  const bad=[
   {...v,generation:{}},{...v,baselineReady:false},{...v,unsafe:true},{...v,orderRejected:1},
   {...v,diagnostics:{...v.diagnostics,counts:{account:9,position:4}}},
   {...v,diagnostics:{...v.diagnostics,counts:{account:9,position:6}}},
   {...v,diagnostics:{...v.diagnostics,lastRelayAt:0}},
   {...v,snapshot:{...v.snapshot,accountReceivedAt:0}},
   {...v,snapshot:{...v.snapshot,snapshots:[{...rows[0],orderCoverage:'open-only'}]}},
   {...v,snapshot:{...v.snapshot,snapshots:[{...rows[0],orders:[...rows[0].orders,{...pair(5,0).target,side:'Sell'}]}]}},
   {...v,getOrderReceiptsAfter:()=>f.receipts.slice(1)},
   {...v,getOrderReceiptsAfter:()=>[r,...f.receipts]},
   {...v,getOrderReceiptsAfter:()=>[{...r,receivedAt:sentAt-1},...f.receipts.slice(1)]},
   {...v,getOrderReceiptsAfter:()=>[{...r,updatedAt:r.updatedAt-1},...f.receipts.slice(1)]},
   {...v,getOrderReceiptsAfter:()=>[{...r,contractId:'other'},...f.receipts.slice(1)]},
   {...v,getOrderReceiptsAfter:()=>[{...r,details:{...r.details,fillVolume:9}},...f.receipts.slice(1)]},
   {...v,getOrderReceiptsAfter:()=>[{...r,details:{...r.details,parentOrderId:999}},...f.receipts.slice(1)]},
   {...v,orderBarrier:v.orderBarrier+1}
  ];
  for(const b of bad)assert.notEqual(check(f,b),'matched');
  assert.notEqual(check(f,v,{...f.ack,acknowledged:false}),'matched');
  assert.notEqual(check(f,v,f.ack,{...f.state,accounts:[{...account,canTrade:false}]}),'matched');
  assert.notEqual(check(f,v,f.ack,f.state,null),'matched');
 }
 const f=close(0,2),market=f.receipts.at(-1);
 for(const edit of [{size:1},{side:'Buy'},{fillVolume:1},{parentOrderId:10}]){
  assert.notEqual(check(f,{...f.view,getOrderReceiptsAfter:()=>[...f.receipts.slice(0,-1),{...market,details:{...market.details,...edit}}]}),'matched');
 }
});
test('guarded first verification uses one book only with complete proof, otherwise preserves direct recheck and recovery',async()=>{
 for(const kind of ['entry','close'])for(const mode of ['matched','unavailable','different','throw','changed-final','recovery']){
  const f=kind==='entry'?entry(0,1):close(0,2);let verifying=mode==='recovery',reads=0,sends=0,checks=0,clears=0;
  const engine=createPracticeExecution({durable:true,nativeSnapshotEvidence:true,now:()=>sentAt,
   read:async()=>{if(!verifying)return f.context;reads++;return mode==='changed-final'&&reads===2?f.context:f.state;},
   verifyNativeUnit:async()=>true,verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3700,
   readNativeEntryParent:async()=>f.evidence.entry,readNativeUnitEvidence:async()=>f.evidence,
   readCoordinatedTerminalEvidence:async()=>f.evidence,readProtectedCloseEvidence:async()=>f.evidence,
   verifyNativeExecutionStream:(ack,state,evidence)=>{checks++;if(mode==='throw')throw Error('fixture unavailable');return mode==='matched'?nativeExecutionReceipt(f.view,f.watermark,ack,state,evidence,now()):{status:mode==='different'?'different':'unavailable'};},
   authorizeMutation:async()=>true,beforeSend:()=>{},onAcknowledged:()=>{},onVerified:()=>clears++,send:async()=>{sends++;return {success:true,errorCode:0,orderId:f.ack.orderId};},
   ...(mode==='recovery'?{recovery:f.ack}:{})});
  if(mode!=='recovery'){
   if(kind==='entry')await engine.confirmPracticeCommand(await engine.preview(f.action));
   else await engine.coordinatedCloseExperiment(f.request);
   verifying=true;
  }
  const result=await engine.reconcile({release:true}),passed=mode!=='changed-final';
  assert.equal(result.locked,!passed,kind+' '+mode);assert.equal(reads,mode==='matched'?1:2,kind+' '+mode);
  assert.equal(checks,mode==='recovery'?0:1);assert.equal(sends,mode==='recovery'?0:kind==='entry'?1:5);assert.equal(clears,passed?1:0);
 }
});


function reduction(side){
 const groups=[pair(1,side),pair(2,side)],context=book(groups,side),state=book([groups[0]],side);
 const plan=planCoordinatedClose(context,fingerprint(context),groups[1].target.id),record={...plan,sentAt,results:plan.requests.map(()=> 'acknowledged')};
 const ack=coordinatedRecoveryRecord(record),retired=[groups[1].stop,groups[1].target].map(o=>({...o,status:3}));
 const evidence=[...retired,...state.orders],market={accountId,contractId,id:80,type:2,side:1-side,size:1,status:2,fillVolume:1,filledPrice:3700,updateTimestamp:stamp};
 const v=nativeCloseState(context,null),request={positionId:99,retireTargetId:groups[1].target.id,bookKey:nativeCloseBookKey(v.position,v.orders)};
 const observed=observations(ack,state,[...retired,market]);
 return {ack,context,state,evidence,market,retired,request,...observed};
}
test('partial reduction requires the exact independently read market receipt and both cancelled children, unchanged survivor and one position change',async()=>{
 const {verifyCoordinatedReductionReceipt}=require('./practiceStreamReceipt');
 for(const side of [0,1]){
  const f=reduction(side),proof=await verifyCoordinatedReductionReceipt({getView:()=>f.view,watermark:f.watermark,ack:f.ack,lookup:async()=>f.market,now,returnProof:true});
  assert.equal(proof.status,'matched');
  const check=(view=f.view,evidence=f.evidence,p=proof,state=f.state)=>nativeExecutionReceipt(view,f.watermark,f.ack,state,evidence,now(),p).status;
  assert.equal(check(),'matched');
  for(const p of [null,'matched',{...proof,orderId:81},{...proof,sequence:99},{...proof,updatedAt:sentAt-1},{...proof,filledPrice:0},{...proof,filledPrice:999}])assert.notEqual(check(f.view,f.evidence,p),'matched');
  assert.notEqual(check({...f.view,getOrderReceiptsAfter:()=>f.receipts.slice(1)}),'matched');
  assert.notEqual(check(f.view,[{...f.evidence[0],fillVolume:1},...f.evidence.slice(1)]),'matched');
  assert.notEqual(check(f.view,f.evidence,proof,{...f.state,orders:f.state.orders.slice(1)}),'matched');
  assert.notEqual(check({...f.view,generation:{}}),'matched');
  const wrong=await verifyCoordinatedReductionReceipt({getView:()=>f.view,watermark:f.watermark,ack:f.ack,lookup:async()=>({...f.market,id:81}),now,returnProof:true});
  assert.equal(wrong,'conflict');
 }
});
test('partial reduction first verification omits duplicate book only after bound early exact read and complete stream corroboration',async()=>{
 const {verifyCoordinatedReductionReceipt}=require('./practiceStreamReceipt');
 for(const mode of ['matched','unavailable','different','legacy','conflict','changed-final']){
  const f=reduction(0);let verifying=false,reads=0,checks=0,sends=0,clears=0,late=0;
  const proof=await verifyCoordinatedReductionReceipt({getView:()=>f.view,watermark:f.watermark,ack:f.ack,lookup:async()=>f.market,now,returnProof:true});
  assert.equal(proof.status,'matched');
  const engine=createPracticeExecution({durable:true,nativeSnapshotEvidence:true,now:()=>sentAt,
   read:async()=>{if(!verifying)return f.context;reads++;return mode==='changed-final'&&reads===2?f.context:f.state;},
   verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3700,
   readCoordinatedTerminalEvidence:async()=>f.retired,
   readEarlyReductionEvidence:async()=>mode==='legacy'?'matched':mode==='conflict'?'conflict':proof,
   readReductionEvidence:async()=>{late++;return true;},
   verifyNativeExecutionStream:(ack,state,evidence,p)=>{checks++;return mode==='matched'?nativeExecutionReceipt(f.view,f.watermark,ack,state,evidence,now(),p):{status:mode==='different'?'different':'unavailable'};},
   authorizeMutation:async()=>true,beforeSend:()=>{},onAcknowledged:()=>{},onVerified:()=>clears++,send:async()=>{sends++;return {success:true,errorCode:0};}});
  await engine.coordinatedCloseExperiment(f.request);verifying=true;
  const r=await engine.reconcile({release:true}),passed=!['conflict','changed-final'].includes(mode);
  assert.equal(r.locked,!passed,mode);assert.equal(reads,['matched','conflict'].includes(mode)?1:2,mode);assert.equal(checks,['legacy','conflict'].includes(mode)?0:1,mode);assert.equal(late,0);assert.equal(sends,3);assert.equal(clears,passed?1:0);
 }
});


test('late partial terminal burst inside bounded local observation overlaps book and starts exactly one provider lookup',async()=>{
 const {awaitCoordinatedReductionProof}=require('./practiceStreamReceipt');
 for(const mode of ['immediate','late','absent','generation','conflict','revoked','timer-stall','lookup-conflict']){
  const f=reduction(0);let elapsed=0,lookups=0,delays=0,lookupAt=null;
  const pending=f.receipts.map(r=>r.id===f.market.id?{...r,status:6,details:{...r.details,fillVolume:0}}:r);
  const getView=()=>{
   if(mode==='generation'&&elapsed>=60)return {...f.view,generation:{}};
   if(mode==='conflict'&&elapsed>=60)return {...f.view,orderBarrier:f.view.orderBarrier+1,getOrderReceiptsAfter:()=>[...f.receipts,{...f.receipts.at(-1),id:81,seq:f.view.orderBarrier+1}]};
   const complete=mode==='immediate'||!['absent','timer-stall'].includes(mode)&&elapsed>=75;
   return {...f.view,getOrderReceiptsAfter:()=>complete?f.receipts:pending};
  };
  const run=()=>awaitCoordinatedReductionProof({getView,watermark:f.watermark,ack:f.ack,now:()=>now()+elapsed,clock:()=>elapsed,delay:async ms=>{delays++;elapsed+=mode==='timer-stall'?1000:ms;},assertReady:()=>{if(mode==='revoked'&&elapsed>=60)throw Error('scope revoked');},lookup:async id=>{lookups++;lookupAt=elapsed;assert.equal(id,f.market.id);return mode==='lookup-conflict'?{...f.market,fillVolume:0}:f.market;}});
  if(mode==='revoked'){await assert.rejects(run(),/scope revoked/);assert.equal(lookups,0);continue;}
  const proof=await run();
  const expected=['immediate','late'].includes(mode)?'matched':['conflict','lookup-conflict'].includes(mode)?'conflict':mode==='generation'?'unavailable':'awaiting';
  assert.equal(proof?.status??proof,expected,mode);
  assert.equal(lookups,['immediate','late','lookup-conflict'].includes(mode)?1:0,mode);
  if(mode==='late'){assert.equal(lookupAt,75);assert.equal(nativeExecutionReceipt(f.view,f.watermark,f.ack,f.state,f.evidence,now()+elapsed,proof).status,'matched');}
  if(mode==='absent'){assert.equal(elapsed,150);assert.equal(delays,10);}
  if(mode==='timer-stall')assert.equal(delays,1);
 }
});

// Stream-first coordinated close and reduction (owner decision 2026-12-21).
const {coordinatedStreamOnly}=require('./practiceStreamOnlyCoordinated');
const oneSided=f=>{
 const strip=o=>{if(o.linkedOrderId!==null||o.parentOrderId==null)return o;const c={...o};delete c.linkedOrderId;return c;};
 const rows=f.receipts.map(r=>({...r,details:strip(r.details)})),snap=f.view.snapshot.snapshots[0];
 return {...f.view,getOrderReceiptsAfter:()=>rows,snapshot:{...f.view.snapshot,snapshots:[{...snap,orders:snap.orders.map(strip)}]}};
};
const streamRun=(f,view=f.view,extra={})=>coordinatedStreamOnly({getView:()=>view,watermark:f.watermark,ack:f.ack,accounts:[account],now,waitMs:0,...extra});
test('stream-first coordinated close and reduction verify from exact receipts and the matching stream book, both sides, one-sided links',async()=>{
 for(const side of [0,1])for(const f of [close(side,1),close(side,2),reduction(side)]){
  for(const view of [f.view,oneSided(f)]){
   const r=await streamRun(f,view);
   assert.equal(r?.status,'matched');
   assert.equal(r.state.orders.length,f.state.orders.length);assert.equal(r.state.positions.length,f.state.positions.length);
   assert.equal(nativeExecutionReceipt(view,f.watermark,f.ack,r.state,r.evidence,now(),r.reductionProof).status,'matched');
   if(f.market){assert.equal(r.reductionProof.filledPrice,3700);assert.equal(r.state.positions[0].size,1);}
  }
 }
});
test('stream-first coordinated verification refuses anything it cannot prove',async()=>{
 for(const f of [close(0,2),reduction(1)]){
  const v=f.view,snap=v.snapshot.snapshots[0],market=f.receipts.at(-1);
  const bad=[
   {...v,getOrderReceiptsAfter:()=>f.receipts.slice(1)},
   {...v,getOrderReceiptsAfter:()=>[...f.receipts.slice(0,-1),{...market,status:1}]},
   {...v,getOrderReceiptsAfter:()=>[{...f.receipts[0],status:1},...f.receipts.slice(1)]},
   {...v,snapshot:{...v.snapshot,snapshots:[{...snap,orders:[...snap.orders,{...pair(5,0).target,side:'Sell'}]}]}},
   {...v,snapshot:{...v.snapshot,snapshots:[{...snap,positions:[{id:99,accountId,contractId,side:'Long',size:2,averagePrice:3701}]}]}}
  ];
  for(const b of bad)assert.notEqual((await streamRun(f,b))?.status,'matched');
  assert.equal(await streamRun(f,v,{active:()=>false}),null);
 }
 const f=reduction(0),noPrice=f.receipts.map(r=>r.id===80?{...r,details:{...r.details,filledPrice:undefined}}:r);
 assert.notEqual((await streamRun(f,{...f.view,getOrderReceiptsAfter:()=>noPrice}))?.status,'matched');
});
test('engine: a corroborated stream proof replaces the terminal lookups and REST books for coordinated exits; otherwise REST decides',async()=>{
 for(const kind of ['close','reduction'])for(const mode of ['stream','off','not-corroborated']){
  const f=kind==='close'?close(0,2):reduction(0);let verifying=false,reads=0,terminal=0,clears=0;
  const proof=kind==='close'?null:await require('./practiceStreamReceipt').verifyCoordinatedReductionReceipt({getView:()=>f.view,watermark:f.watermark,ack:f.ack,lookup:async()=>f.market,now,returnProof:true});
  const engine=createPracticeExecution({durable:true,nativeSnapshotEvidence:true,now:()=>sentAt,
   read:async()=>{if(!verifying)return f.context;reads++;return f.state;},
   verifyNativeClose:async()=>true,getTrailMarketPrice:()=>3700,
   readCoordinatedTerminalEvidence:async()=>{terminal++;return kind==='close'?f.evidence:f.retired;},
   readEarlyReductionEvidence:async()=>proof,readReductionEvidence:async()=>true,
   verifyCoordinatedStreamOnly:async (ack,accounts)=>mode==='off'?{status:'authority off'}:await coordinatedStreamOnly({getView:()=>f.view,watermark:f.watermark,ack,accounts,now,waitMs:0}),
   verifyNativeExecutionStream:(ack,state,evidence,p)=>mode==='not-corroborated'&&state!==f.state&&reads===0?{status:'different'}:nativeExecutionReceipt(f.view,f.watermark,ack,state,evidence,now(),p),
   authorizeMutation:async()=>true,beforeSend:()=>{},onAcknowledged:()=>{},onVerified:()=>clears++,send:async()=>({success:true,errorCode:0})});
  await engine.coordinatedCloseExperiment(f.request);verifying=true;
  const r=await engine.reconcile({release:true});
  assert.equal(r.locked,false,kind+' '+mode);assert.equal(clears,1);
  assert.equal(r.outcome,kind==='close'?'protected-flat-confirmed':'protected-reduced');
  if(mode==='stream'){assert.equal(reads,0);assert.equal(terminal,0);assert.equal(r.verificationSource,'stream');assert.equal(r.streamCheck,'matched');}
  else{assert.ok(reads>=1);assert.equal(terminal,1);assert.equal(r.streamCheck,mode==='off'?'authority-off':'not-corroborated');}
 }
});
