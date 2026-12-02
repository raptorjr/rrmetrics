const test=require('node:test');
const assert=require('node:assert/strict');
const {createMergedReplayCursor}=require('./mergedReplayCursor');
const {createMultiMarketReplay,advanceMarketFrame,submitMarketReplayOrder,changeMarketProtection,marketBook,multiMarketTotals}=require('./multiMarketReplay');
const {createMarketExecutionCheckpoint,validateMarketExecution,restoreMarketExecution}=require('./multiMarketCheckpoint');
const clone=x=>JSON.parse(JSON.stringify(x));
const source=(instrument,prices)=>({key:instrument+'::',instrument,intervalSeconds:10,loader:{fingerprint:(instrument==='MNQ'?'a':'b').repeat(64),totalBars:prices.length,firstTime:100,lastTime:100+(prices.length-1)*10,readPageAt:async i=>({firstIndex:i,bars:[{time:100+i*10,open:prices[i],high:prices[i],low:prices[i],close:prices[i]}]})}});
async function fixture(){
 const sources=[source('MNQ',[100,102,104,106,108]),source('MGC',[200,201,202,203,204])];
 const merged=createMergedReplayCursor(sources);
 let cursor=merged.initial(),state=createMultiMarketReplay(sources);
 const step=async()=>{const f=await merged.nextFrame(cursor);cursor=f.checkpoint;state=advanceMarketFrame(state,f.clock,f.events).state;};
 await step();
 state=submitMarketReplayOrder(state,'MNQ::',{type:'market',direction:'long',quantity:2}).state;
 state=submitMarketReplayOrder(state,'MGC::',{type:'market',direction:'short',quantity:1}).state;
 await step();
 state=submitMarketReplayOrder(state,'MNQ::',{type:'market',direction:'short',quantity:1}).state;
 state=submitMarketReplayOrder(state,'MGC::',{type:'market',direction:'long',quantity:1}).state;
 state=submitMarketReplayOrder(state,'MGC::',{type:'stop_market',direction:'long',quantity:1,price:203}).state;
 state=changeMarketProtection(state,'MNQ::',marketBook(state,'MNQ::').position.id,{stopPrice:99}).state;
 return {merged,sources,cursor,state};
}
test('versioned checkpoint restores all positions, partial exits, working orders and global sequence without processing old fills',async()=>{
 const {sources,merged,cursor,state}=await fixture();
 const cp=createMarketExecutionCheckpoint(state,cursor);
 assert.equal(cp.version,2);assert.equal(cp.books.length,2);
 assert.ok(cp.books.every(b=>!Object.hasOwn(b,'lastBar')));
 assert.equal(cp.books[0].position.realizedPnl,4);
 const restored=await restoreMarketExecution(createMergedReplayCursor(sources),clone(cp),clone(state.trades));
 assert.deepEqual(restored.state,clone(state));
 const direct=await merged.nextFrame(cursor),resumed=await createMergedReplayCursor(sources).nextFrame(restored.cursor);
 assert.deepEqual(direct,resumed);
 const a=advanceMarketFrame(state,direct.clock,direct.events).state,b=advanceMarketFrame(restored.state,resumed.clock,resumed.events).state;
 assert.deepEqual(clone(a),clone(b));assert.deepEqual(multiMarketTotals(a,10000),multiMarketTotals(b,10000));
});
test('rejects incorrect market attribution, changed realized P/L, ID collision and unrevealed fills',async()=>{
 const {cursor,state}=await fixture(),cp=createMarketExecutionCheckpoint(state,cursor);
 for(const mutate of [
  c=>{c.books[0].position.instrument='MGC'},
  c=>{c.books[0].position.realizedPnl+=1},
  c=>{c.books[1].pendingOrder.id=c.books[0].position.id},
  c=>{c.books[0].position.fills[0].time=1000},
  c=>{c.books[0].position=null;c.books[1].key='MNQ::'}
 ]){
  const bad=clone(cp);mutate(bad);assert.throws(()=>validateMarketExecution(bad,state.trades));
 }
 const trades=clone(state.trades);trades[0].pnl=0;
 assert.throws(()=>validateMarketExecution(cp,trades),/reconcile/);
});
test('restore rejects altered source fingerprint and mismatched absolute cursor boundary',async()=>{
 const {merged,cursor,state}=await fixture(),cp=createMarketExecutionCheckpoint(state,cursor);
 const hash=clone(cp);hash.cursor.sources[1].fingerprint='c'.repeat(64);
 await assert.rejects(restoreMarketExecution(merged,hash,state.trades),/identity or fingerprint/);
 const boundary=clone(cp);boundary.cursor.sources[1].nextIndex=3;
 await assert.rejects(restoreMarketExecution(merged,boundary,state.trades),/boundary/);
});

const {validateMarketExecutionTransition}=require('./multiMarketCheckpointTransition');
const {closeMarketReplayPosition,moveMarketReplayOrder}=require('./multiMarketReplay');
test('normal checkpoint transition accepts identical saves, new fills and completed prior positions',async()=>{
 const {cursor,state,merged}=await fixture(),prior=createMarketExecutionCheckpoint(state,cursor);
 assert.equal(validateMarketExecutionTransition(null,[],prior,state.trades),true);
 assert.equal(validateMarketExecutionTransition(prior,state.trades,clone(prior),clone(state.trades)),true);
 const frame=await merged.nextFrame(cursor);
 let next=advanceMarketFrame(state,frame.clock,frame.events).state;
 next=closeMarketReplayPosition(next,'MNQ::',marketBook(next,'MNQ::').position.id).state;
 const cp=createMarketExecutionCheckpoint(next,frame.checkpoint);
 assert.equal(validateMarketExecutionTransition(prior,state.trades,cp,next.trades),true);
});
test('checkpoint transition accepts a previously saved pending entry becoming a position',async()=>{
 const {cursor,state,merged}=await fixture(),prior=createMarketExecutionCheckpoint(state,cursor);
 let next=state,c=cursor;
 for(let i=0;i<2;i++){
  const frame=await merged.nextFrame(c);c=frame.checkpoint;
  next=advanceMarketFrame(next,frame.clock,frame.events).state;
 }
 assert.equal(marketBook(next,'MGC::').position.id,prior.books[1].pendingOrder.id);
 assert.equal(validateMarketExecutionTransition(prior,state.trades,createMarketExecutionCheckpoint(next,c),next.trades),true);
});
test('normal save cannot erase or rewrite an open position or its entry evidence',async()=>{
 const {cursor,state}=await fixture(),prior=createMarketExecutionCheckpoint(state,cursor);
 for(const change of [
  c=>{c.books[0].position=null},
  c=>{c.books[0].position.fills[0].strategyEvidence={changed:true}},
 ]){
  const next=clone(prior);change(next);
  assert.equal(validateMarketExecution(next,state.trades),true);
  assert.throws(()=>validateMarketExecutionTransition(prior,state.trades,next,state.trades),/open position/);
 }
});
test('normal save cannot rewrite or remove completed history',async()=>{
 const {cursor,state}=await fixture(),prior=createMarketExecutionCheckpoint(state,cursor);
 const modified=clone(state.trades);modified[0].reason='rewritten';
 assert.throws(()=>validateMarketExecutionTransition(prior,state.trades,prior,modified),/completed trade history/);
 assert.throws(()=>validateMarketExecutionTransition(prior,state.trades,prior,[]),/completed trade history/);
});
test('normal save protects source identity, order sequence and allocated IDs',async()=>{
 const {cursor,state}=await fixture(),prior=createMarketExecutionCheckpoint(state,cursor);
 const identity=clone(prior);identity.cursor.sources[1].fingerprint='c'.repeat(64);
 assert.throws(()=>validateMarketExecutionTransition(prior,state.trades,identity,state.trades),/source identity/);
 const reused=clone(prior);reused.books[1].pendingOrder.id='replay-3';
 assert.throws(()=>validateMarketExecutionTransition(prior,state.trades,reused,state.trades),/allocated order ID/);
 const lower=clone(reused);lower.orderSequence=4;
 assert.throws(()=>validateMarketExecutionTransition(prior,state.trades,lower,state.trades),/cannot rewind/);
});
test('working order can move but cannot change its immutable identity during a save',async()=>{
 const {cursor,state}=await fixture(),prior=createMarketExecutionCheckpoint(state,cursor);
 const moved=moveMarketReplayOrder(state,'MGC::',prior.books[1].pendingOrder.id,204).state;
 assert.equal(validateMarketExecutionTransition(prior,state.trades,createMarketExecutionCheckpoint(moved,cursor),moved.trades),true);
 const bad=clone(prior);bad.books[1].pendingOrder.quantity=2;
 assert.throws(()=>validateMarketExecutionTransition(prior,state.trades,bad,state.trades),/working order identity/);
});
