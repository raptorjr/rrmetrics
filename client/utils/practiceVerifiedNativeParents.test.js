const {test}=require('node:test'),assert=require('node:assert/strict');
const {createVerifiedNativeParents}=require('./practiceVerifiedNativeParents');
const {preparePracticeCommand}=require('./projectxPracticeExecution');
const {planCoordinatedClose,coordinatedRecoveryRecord}=require('./practiceCoordinatedCloseExperiment');
const {fingerprint}=require('./practiceNativeGroupInspector');
const accountId=17,contractId='CON.F.US.MGC.G27',at=100000,stamp=new Date(at).toISOString();
const scope={accountId,contractId,tickSize:.1,activeContract:true,accounts:[{id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true}]};
function pair(n){
 const id=n*10,parent={accountId,contractId,id,type:2,side:0,size:1,status:2,fillVolume:1,filledPrice:3000,customTag:'rrp-'+n,updateTimestamp:stamp};
 const child={accountId,contractId,parentOrderId:id,side:1,size:1,status:1,fillVolume:0,updateTimestamp:stamp};
 return {parent,stop:{...child,id:id+1,type:4,stopPrice:2980,linkedOrderId:null},target:{...child,id:id+2,type:1,limitPrice:3020,linkedOrderId:id+1}};
}
const a=pair(1),b=pair(2);
const book=groups=>({...scope,positions:groups.length?[{accountId,contractId,id:77,type:1,size:groups.length,averagePrice:3000}]:[],orders:groups.flatMap(g=>[g.stop,g.target])});
function entry(before,g){
 return {context:before,command:preparePracticeCommand({kind:'nativeUnitEntry',type:'market',side:'buy',quantity:1,...(before.positions.length?{positionId:77}:{}),customTag:g.parent.customTag,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:200,targetTicks:200},nativeBracketConfirmed:true},before),sentAt:at,acknowledged:true,orderId:g.parent.id};
}
test('verified entry parents survive only exact verified add/reduction transitions and expire without renewed proof',async()=>{
 let time=at,reads=0;
 const cache=createVerifiedNativeParents({now:()=>time,load:async id=>{reads++;return [a,b].find(g=>g.parent.id===id)?.parent;}});
 const flat=book([]),one=book([a]),two=book([a,b]),left=book([b]);
 const first=entry(flat,a);cache.begin(first);cache.observe(one);cache.finish(first,one,{entry:a.parent,protection:[]},'native-unit-filled');
 assert.deepEqual(await cache.lookup(one,10),a.parent);assert.equal(reads,0);
 const second=entry(one,b);cache.begin(second);cache.observe(two);cache.finish(second,two,{entry:b.parent,protection:one.orders},'native-unit-filled');
 assert.deepEqual(await cache.lookup(two,10),a.parent);assert.deepEqual(await cache.lookup(two,20),b.parent);assert.equal(reads,0);
 const plan=planCoordinatedClose(two,fingerprint(two),12),ack=coordinatedRecoveryRecord({...plan,sentAt:at+1,results:['acknowledged','acknowledged','acknowledged']});
 cache.begin(ack);cache.observe(left);cache.finish(ack,left,null,'protected-reduced');
 assert.deepEqual(await cache.lookup(left,20),b.parent);assert.equal(reads,0);
 time+=60001;assert.deepEqual(await cache.lookup(left,20),b.parent);assert.equal(reads,1);
});
test('cache cannot cross changed topology, unknown mutation, scope or failed verification',async()=>{
 let reads=0;
 const one=book([a]),cache=createVerifiedNativeParents({now:()=>at,load:async()=>{reads++;return a.parent;}});
 await cache.lookup(one,10);assert.equal(reads,1);
 const copy=await cache.lookup(one,10);copy.fillVolume=0;assert.equal((await cache.lookup(one,10)).fillVolume,1);assert.equal(reads,1);
 const changed={...one,orders:one.orders.map(o=>({...o,linkedOrderId:null}))};cache.observe(changed);await cache.lookup(one,10);assert.equal(reads,2);
 cache.observe({...one,positions:[{...one.positions[0],id:99}]});await cache.lookup(one,10);assert.equal(reads,3);
 cache.begin({context:one,command:{route:'Order/cancel'},sentAt:at});await cache.lookup(one,10);assert.equal(reads,4);
 const add=entry(one,b);cache.begin(add);cache.finish(add,book([a,b]),{entry:{...b.parent,fillVolume:0},protection:one.orders},'native-unit-filled');await cache.lookup(one,10);assert.equal(reads,5);
 cache.observe({...one,accountId:99});await cache.lookup(one,10);assert.equal(reads,6);
});
