const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMultiMarketReplay,advanceMarketFrame,submitMarketReplayOrder,marketBook,moveMarketReplayOrder,closeMarketReplayPosition,cancelMarketReplayOrder}=require('./multiMarketReplay');
const {createMergedReplayCursor}=require('./mergedReplayCursor');
const {createMarketExecutionCheckpoint,validateMarketExecution,restoreMarketExecution,upgradeMarketExecutionCheckpoint}=require('./multiMarketCheckpoint');
const {validateMarketExecutionTransition}=require('./multiMarketCheckpointTransition');
const clone=x=>JSON.parse(JSON.stringify(x));
const a='MNQ::',b='MGC::';
const source=(instrument,prices)=>({key:instrument+'::',instrument,intervalSeconds:10,loader:{fingerprint:(instrument==='MNQ'?'a':'b').repeat(64),totalBars:prices.length,firstTime:100,lastTime:100+(prices.length-1)*10,readPageAt:async i=>({firstIndex:i,bars:[{time:100+i*10,open:prices[i],high:prices[i],low:prices[i],close:prices[i]}]})}});
const submit=(state,key,direction,quantity,type='market',price)=>{const r=submitMarketReplayOrder(state,key,{direction,type,quantity,price});assert.equal(r.error,undefined);return r.state;};
async function setup(multipleOrders=true){
 const sources=[source('MNQ',[100,98,97,103,105]),source('MGC',[200,201,202,203,204])];
 const merged=createMergedReplayCursor(sources),frame=await merged.nextFrame(merged.initial());
 const state=advanceMarketFrame(createMultiMarketReplay(sources,{multipleOrders}),frame.clock,frame.events).state;
 return {merged,sources,state,cursor:frame.checkpoint};
}
const checkpoint=(s,c)=>createMarketExecutionCheckpoint(s,c);
const verify=(p,pt,n,nt)=>validateMarketExecutionTransition(p,pt,n,nt);
test('V3 checkpoints accept several flat entries filling the same net position after a committed save',async()=>{
 const {merged,state,cursor}=await setup();
 let s=submit(state,a,'long',1,'limit',99);s=submit(s,a,'long',2,'limit',98);s=submit(s,a,'long',1,'limit',96);
 const prior=checkpoint(s,cursor);assert.equal(prior.version,3);assert.equal(verify(null,[],prior,[]),true);
 const restored=await restoreMarketExecution(merged,prior,[]);
 const frame=await merged.nextFrame(cursor),next=advanceMarketFrame(restored.state,frame.clock,frame.events).state;
 const saved=checkpoint(next,frame.checkpoint);
 assert.equal(verify(prior,[],saved,[]),true);
 assert.equal(saved.books[0].position.quantity,3);
 assert.deepEqual(saved.books[0].position.fills.map(f=>f.orderId),['replay-1','replay-2']);
 assert.deepEqual(saved.books[0].pendingOrders.map(o=>o.id),['replay-3']);
 assert.deepEqual((await restoreMarketExecution(merged,saved,[])).state,clone(next));
 const edited=clone(saved);edited.books[0].pendingOrders[0].quantity=2;
 assert.throws(()=>verify(prior,[],edited,[]),/identity changed/);
 const forged=clone(saved);forged.books[0].position.fills[1].orderId='replay-3';forged.books[0].pendingOrders=[];
 assert.throws(()=>verify(prior,[],forged,[]),/identity changed/);
});
test('V3 fills cannot reuse cancelled IDs, omit submitted order identity, or collide with pending orders',async()=>{
 const {state,cursor}=await setup();
 let s=submit(state,a,'long',1,'limit',99);
 const prior=checkpoint(s,cursor);
 s=cancelMarketReplayOrder(s,a,'replay-1').state;
 s=submit(s,a,'long',1);
 const next=checkpoint(s,cursor);
 assert.equal(verify(prior,[],next,[]),true);
 const missing=clone(next);delete missing.books[0].position.fills[0].orderId;
 assert.throws(()=>verify(prior,[],missing,[]),/requires its exact order ID/);
 const reused=clone(next);reused.books[0].position.id='replay-1';reused.books[0].position.fills[0].orderId='replay-1';
 assert.throws(()=>verify(prior,[],reused,[]),/identity changed/);
 const duplicate=clone(next);duplicate.books[1].pendingOrders=[{id:'replay-2',direction:'short',type:'limit',quantity:1,triggerPrice:201,stopPrice:null,targetPrice:null,positionId:null,marketKey:b,instrument:'MGC',intent:'entry'}];
 assert.throws(()=>validateMarketExecution(duplicate,[]),/Duplicate/);
});
test('V2 upgrades preserve legacy fills and working order identity, allow later queued fills, and prohibit downgrade',async()=>{
 const {state,cursor,merged}=await setup(false);
 let s=submit(state,a,'long',2);
 s=submit(s,a,'long',1,'limit',99);
 const old=checkpoint(s,cursor),upgraded=upgradeMarketExecutionCheckpoint(old,[]);
 assert.equal(upgraded.version,3);
 assert.deepEqual(upgraded.books[0].position,old.books[0].position);
 assert.deepEqual(upgraded.books[0].pendingOrders,[{...old.books[0].pendingOrder,intent:'entry'}]);
 assert.equal(verify(old,[],upgraded,[]),true);
 assert.throws(()=>verify(upgraded,[],old,[]),/downgrade/);
 const restored=await restoreMarketExecution(merged,upgraded,[]);
 const next=submit(restored.state,a,'long',1,'limit',98);
 const pending=checkpoint(next,cursor);
 assert.equal(verify(upgraded,[],pending,[]),true);
 const frame=await merged.nextFrame(cursor),advanced=advanceMarketFrame(next,frame.clock,frame.events).state;
 const saved=checkpoint(advanced,frame.checkpoint);
 assert.equal(verify(pending,[],saved,[]),true);
 assert.equal(saved.books[0].position.quantity,4);
 assert.deepEqual(saved.books[0].position.fills[0],old.books[0].position.fills[0]);
 assert.deepEqual(saved.books[0].position.fills.slice(1).map(f=>f.orderId),['replay-2','replay-3']);
 const closed=closeMarketReplayPosition(advanced,a,marketBook(advanced,a).position.id).state;
 assert.equal(verify(saved,[],checkpoint(closed,frame.checkpoint),closed.trades),true);
 const changed=clone(upgraded);changed.books[0].position.fills[0].orderId='replay-1';
 assert.throws(()=>verify(old,[],changed,[]),/history cannot change/);
});
test('V3 queue validation rejects oversized reservations, changed intent, and out-of-order queues',async()=>{
 const {state,cursor}=await setup();
 let s=submit(state,a,'long',3);s=submit(s,a,'short',1,'limit',102);s=submit(s,a,'short',2,'limit',104);
 const cp=checkpoint(s,cursor);
 for(const mutate of [
  c=>{c.books[0].pendingOrders[0].quantity=2;},
  c=>{c.books[0].pendingOrders[0].intent='entry';},
  c=>{c.books[0].pendingOrders.reverse();},
  c=>{c.books[0].pendingOrders[0].positionId=null;},
  c=>{c.books[0].pendingOrder=null;},
 ]){const bad=clone(cp);mutate(bad);assert.throws(()=>validateMarketExecution(bad,[]));}
 const moved=moveMarketReplayOrder(s,a,'replay-2',103).state;
 assert.equal(verify(cp,[],checkpoint(moved,cursor),[]),true);
});
test('committed reduce-only orders must fill their original position and quantity',async()=>{
 const {state,cursor,merged}=await setup();
 let s=submit(state,a,'long',3);
 s=submit(s,a,'short',1,'stop_market',99);s=submit(s,a,'short',2,'stop_market',98);
 const prior=checkpoint(s,cursor);
 const frame=await merged.nextFrame(cursor),closed=advanceMarketFrame(s,frame.clock,frame.events).state;
 const next=checkpoint(closed,frame.checkpoint);
 assert.equal(closed.trades.length,1);assert.equal(verify(prior,[],next,closed.trades),true);
 const forged=clone(closed.trades);forged[0].fills[1].orderId='replay-3';forged[0].fills[2].orderId='replay-2';
 assert.throws(()=>verify(prior,[],next,forged),/identity changed/);
});

test('only a whole-position terminal system exit may omit a new fill order ID',async()=>{
 const {state,cursor}=await setup();
 const s=submit(state,a,'long',3),prior=checkpoint(s,cursor);
 const reduced=submit(s,a,'short',1),next=checkpoint(reduced,cursor);
 const forged=clone(next);delete forged.books[0].position.fills[1].orderId;forged.books[0].position.fills[1].reason='Manual close';
 assert.throws(()=>verify(prior,[],forged,[]),/requires its exact order ID/);
 const closed=closeMarketReplayPosition(s,a,marketBook(s,a).position.id).state;
 assert.equal(verify(prior,[],checkpoint(closed,cursor),closed.trades),true);
});
