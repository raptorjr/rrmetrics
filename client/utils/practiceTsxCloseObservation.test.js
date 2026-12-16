// Synthetic reproduction of E-MARKET-CLOSE-03. Relative receipt order
// preserved; all IDs/prices invented. No provider traffic or credentials.
// A display projection is never an acknowledgement or execution proof.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createOrderProjection}=require('./liveOrderProjection');
const {createPositionProjection}=require('./livePositionProjection');
const {groupShape}=require('./practiceNativeGroupInspector');
const {nativeCloseState,nativeCloseRequest,nativeEntryAction}=require('./practiceNormalNativeEntry');
const {protectedCloseAvailable}=require('./practiceProtectedControls');
const {preparePracticeCommand,createPracticeExecution}=require('./projectxPracticeExecution');
const {assess}=require('./practiceNativeGroupClose');
const accountId=7,contractId='CON.F.US.MGC.G27',tickSize=.1;
const account={id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true};
const scope={accountId,contractId,tickSize,activeContract:true,accounts:[account]};
const at=1000000;
const snapshot=(orders=[],positions=[])=>({accounts:[account],snapshots:[{accountId,orders,positions}],knownMarkets:{}});
const position=size=>size?{id:90,contractId,side:'Short',size,averagePrice:3000}:null;
const common={contractId,size:1,limitPrice:null,stopPrice:null,trailPrice:null,filledPrice:null,fillVolume:0};
function group(n,side){
 const id=10*n,opposite=side==='Sell'?'Buy':'Sell',sign=side==='Sell'?-1:1;
 return {M:{...common,id,side,type:2,parentOrderId:null,linkedOrderId:null},
 T:{...common,id:id+1,side:opposite,type:1,parentOrderId:id,linkedOrderId:id+2,limitPrice:3000+sign*10},
 S:{...common,id:id+2,side:opposite,type:4,parentOrderId:id,linkedOrderId:null,stopPrice:3000-sign*10}};
}
const A=group(1,'Sell'),B=group(2,'Sell'),C=group(3,'Buy'),D=group(4,'Buy');
function orderEvent(row,status,ms){
 const updatedAt=at+ms,order={...row,status,updatedAt,fillVolume:status===2?1:0,filledPrice:status===2?3000:null};
 return {accountId,contractId,id:row.id,status,updatedAt,order:[2,3,4,5].includes(status)?null:order,...([2,3,4,5].includes(status)?{terminalDetails:order}:{})};
}
const posEvent=size=>({accountId,contractId,id:90,createdAt:at,position:position(size)});
function canonical(book){
 return {...scope,positions:book.positions.map(p=>({...p,accountId,type:p.side==='Short'?2:1})),orders:book.orders.map(o=>({...o,accountId,side:o.side==='Buy'?0:1,updateTimestamp:new Date(o.updatedAt).toISOString()}))};
}
const steps=[
 {ms:0,orders:[[A.T,8],[A.M,6]]},
 {ms:25,orders:[[A.S,8],[A.M,2],[A.S,1],[A.T,1]],size:1},
 {ms:55449,orders:[[B.S,8],[B.T,8],[B.M,6]]},
 {ms:55479,orders:[[B.M,2],[B.S,1],[B.T,1]],size:2},
 {ms:99541,orders:[[C.M,6],[C.S,8],[C.T,8]]},
 {ms:99573,orders:[[C.M,2],[C.S,1],[C.T,1]],size:1},
 {ms:134330,orders:[[D.M,6]]},
 {ms:134362,orders:[[D.M,2],[C.S,3],[C.T,3]],size:0},
 {ms:134398,orders:[[B.S,3],[B.T,3],[A.S,3],[A.T,3]]}
];
const replay=(omitLast=false)=>{
 const o=createOrderProjection(),p=createPositionProjection(),base=snapshot(),history=[];
 const apply=step=>{
  const events=step.orders.map(([row,status])=>orderEvent(row,status,step.ms));
  assert.equal(o.apply(base,events,at+step.ms),true);
  if(step.size!==undefined)assert.equal(p.apply(base,[posEvent(step.size)]),true);
  const b=p.project(o.project(base)).snapshots[0];history.push(canonical(b));
 };
 for(const step of omitLast?steps.slice(0,-1):steps)apply(step);
 return {o,p,base,history,apply,current:()=>canonical(p.project(o.project(base)).snapshots[0])};
};
test('TSX receipt replay retains all six children after an opposite bracketed order, then four after the flat event',()=>{
 const f=replay(),h=f.history;
 for(const [index,size,orders] of [[1,1,2],[3,2,4],[5,1,6],[7,0,4],[8,0,0]]){
  assert.equal(h[index].positions[0]?.size??0,size);
  assert.equal(h[index].orders.length,orders);
 }
 assert.equal(groupShape(h[1]).status,'candidate');
 assert.equal(groupShape(h[3]).status,'candidate');
 assert.equal(groupShape(h[5]).status,'incomplete-coverage');
 assert.equal(groupShape(h[7]).status,'unsupported-position');
 assert.equal(groupShape(h[8]).status,'flat');
 assert.equal(f.o.stats().rejected,0);assert.equal(f.p.stats().rejected,0);
 const over=h[5],view=nativeCloseState(over,3000);
 assert.equal(view.orders.filter(o=>o.direction==='short').length,2);
 assert.equal(protectedCloseAvailable(view.position,view.orders),false);
 assert.equal(nativeCloseRequest(view),null);
 assert.equal(nativeEntryAction({...view,entryReady:true,maxQuantity:15,nativeEntryConfirmed:true,nativeEntry:{enabled:true,stopTicks:100,targetTicks:100}},{type:'market',direction:'short',quantity:1}),null);
 for(const kind of ['close','partialClose','protectedClose','protectedReduce','nativeGroupClose','nativeGroupReduce']){
  assert.throws(()=>preparePracticeCommand({kind,positionId:90,quantity:1,nativeBracketConfirmed:true},over));
 }
 assert.throws(()=>preparePracticeCommand({kind:'place',type:'market',side:'buy',quantity:1,positionId:90},over),/Existing working order/);
 assert.throws(()=>preparePracticeCommand({kind:'place',type:'market',side:'sell',quantity:1},h[7]),/Existing working order/);
 // A clean projection is a presentation result only. The inspector and
 // guarded mutation path still need their independent direct provider book.
 assert.equal(f.o.receipt(accountId,A.T.id).receivedAt-f.o.receipt(accountId,C.T.id).receivedAt,36);
});
test('missing, duplicate, reordered and delayed cancellation receipts do not imply a flat order-free account',()=>{
 const f=replay(true);
 assert.equal(f.current().orders.length,4);
 const last=steps.at(-1);
 // Last cancellation is missing. Reorder the other three, repeat one.
 f.apply({...last,orders:[last.orders[2],last.orders[0],last.orders[1],last.orders[2]]});
 assert.deepEqual(f.current().orders.map(o=>o.id),[A.T.id]);
 assert.equal(groupShape(f.current()).status,'unsupported-position');
 assert.throws(()=>preparePracticeCommand({kind:'place',type:'market',side:'sell',quantity:1},f.current()));
 f.apply({...last,orders:[last.orders[3]]});
 assert.equal(f.current().orders.length,0);
 const seen=f.o.stats().applied;
 f.apply(last);assert.equal(f.o.stats().applied,seen);
 // A late active event and a late old net-position update cannot revive
 // terminal IDs in this stream generation.
 f.apply({ms:99573,orders:[[A.T,1]],size:1});
 assert.equal(f.current().orders.length,0);assert.equal(f.current().positions.length,0);
 assert.ok(f.o.stats().rejected>0);assert.ok(f.p.stats().rejected>0);
 // A stream reset must not conceal an authoritative remaining order.
 f.o.reset();f.p.reset();
 const rest=snapshot([orderEvent(A.T,1,99573).order]);
 assert.equal(f.p.project(f.o.project(rest)).snapshots[0].orders.length,1);
});
test('historical native close verifier requires all original zero-fill cancellations plus independently stable flat account',async()=>{
 // Start from the valid two-pair book, not the invalid six-child book.
 // The disabled legacy command is a recovery fixture only; no new sends.
 const f=replay(),original=f.history[3],flat={...original,positions:[],orders:[]};
 const ack={command:{route:'Position/closeContract',body:{accountId,contractId},protectedClose:true,nativeGroupClose:true},context:original,sentAt:at+134330,orderId:null,acknowledged:true};
 const cancelled=original.orders.map(o=>({...o,status:3,updateTimestamp:new Date(at+134398).toISOString()}));
 assert.equal(assess(ack,{...flat,orders:original.orders},cancelled),null);
 assert.equal(assess(ack,flat,cancelled.slice(1)),null);
 assert.equal(assess(ack,flat,[{...cancelled[0],status:2,fillVolume:1,filledPrice:3000},...cancelled.slice(1)]),null);
 assert.equal(assess(ack,flat,[{...cancelled[0],status:4},...cancelled.slice(1)]),null);
 assert.equal(assess({...ack,acknowledged:false},flat,cancelled),null);
 assert.deepEqual(assess(ack,flat,cancelled),{survivingGroups:0,cancelledGroups:2});
 let state={...flat,orders:original.orders},evidence=original.orders,sends=0,reads=0,verified=0,compete=false;
 const engine=createPracticeExecution({read:async()=>{reads++;return compete&&reads%2===0?{...flat,positions:[{...original.positions[0],type:1,size:1}]}:state;},now:()=>at+134400,durable:true,recovery:ack,readProtectedCloseEvidence:async()=>evidence,send:async()=>{sends++;},onVerified:()=>verified++});
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state=flat;evidence=cancelled.slice(1);
 assert.equal((await engine.reconcile({release:true})).locked,true);
 evidence=cancelled;reads=0;compete=true;
 assert.equal((await engine.reconcile({release:true})).locked,true);
 assert.equal(verified,0);assert.equal(sends,0);
 compete=false;
 assert.equal((await engine.reconcile({release:true})).locked,false);
 assert.equal(verified,1);assert.equal(sends,0);
});

test('rejected stop crossing leaves the existing book unchanged; separate manual close is not a native child exit',async()=>{
 const {createNativeGroupInspector}=require('./practiceNativeGroupInspector');
 const {assessTarget}=require('./practiceNativeGroupClose');
 const g=group(5,'Buy'),closing=group(6,'Sell'),o=createOrderProjection(),p=createPositionProjection(),base=snapshot();
 const apply=(rows,ms)=>assert.equal(o.apply(base,rows.map(([r,s])=>orderEvent(r,s,ms)),at+ms),true);
 const current=()=>canonical(p.project(o.project(base)).snapshots[0]);
 apply([[g.S,8]],0);
 apply([[g.T,8],[g.M,6],[g.M,2],[g.S,1],[g.T,1]],31);
 p.apply(base,[{...posEvent(1),position:{...position(1),side:'Long'}}]);
 const original=current();
 assert.equal(groupShape(original).status,'candidate');
 const exact=new Map(original.orders.map(r=>[r.id,r]));
 const parent=orderEvent(g.M,2,31).terminalDetails;
 exact.set(parent.id,{...parent,accountId,side:0,updateTimestamp:new Date(parent.updatedAt).toISOString()});
 const inspect=createNativeGroupInspector({read:async()=>current(),lookup:async id=>exact.get(id)});
 assert.equal((await inspect()).status,'complete-one-contract-groups');
 // A reported UI rejection without accepted provider receipts is not a
 // cancellation, trigger or amendment. Do not synthesize an order event.
 assert.deepEqual(current(),original);
 assert.equal(o.receipt(accountId,g.S.id).status,1);
 assert.equal(o.receipt(accountId,g.S.id).details.stopPrice,g.S.stopPrice);
 assert.equal((await inspect()).transition.singlePairExitObserved,false);
 apply([[closing.M,6]],71837);
 apply([[closing.M,2],[g.S,3],[g.T,3]],71864);
 p.apply(base,[posEvent(0)]);
 for(const old of original.orders)exact.set(old.id,{...old,status:3,fillVolume:0,updateTimestamp:new Date(at+71864).toISOString()});
 const flat=current(),observed=await inspect();
 assert.equal(observed.status,'flat');
 assert.equal(observed.transition.singlePairExitObserved,false);
 assert.deepEqual(observed.transition.terminalPairs,[{group:1,filled:null,siblingCancelled:false}]);
 assert.equal(o.receipt(accountId,closing.M.id).status,2);
 assert.equal(o.receipt(accountId,g.S.id).details.fillVolume,0);
 assert.equal(o.receipt(accountId,g.T.id).details.fillVolume,0);
 const hypothetical={command:{route:'Order/modify',body:{accountId,orderId:g.T.id,limitPrice:2999},protectedClose:true,nativeTargetExit:true},context:original,sentAt:at+71837,orderId:g.T.id,acknowledged:true};
 assert.equal(assessTarget(hypothetical,flat,original.orders.map(r=>exact.get(r.id))),null);
});
