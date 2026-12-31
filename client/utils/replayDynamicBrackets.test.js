const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMultiMarketReplay,marketBook,advanceMarketFrame,submitMarketReplayOrder,changeMarketProtection,moveMarketBracketOrder,moveMarketReplayOrder,closeMarketReplayPosition}=require('./multiMarketReplay');
const {chartBracketOrders}=require('./replayDynamicBrackets');
const {createMarketExecutionCheckpoint,validateMarketExecution,restoreMarketExecution}=require('./multiMarketCheckpoint');
const {validateMarketExecutionTransition}=require('./multiMarketCheckpointTransition');
const {createMergedReplayCursor}=require('./mergedReplayCursor');
const {INSTRUMENT_SPECS}=require('./backtestingReplay');
const key='MNQ::',spec=INSTRUMENT_SPECS.MNQ,source={key,instrument:'MNQ',intervalSeconds:60};
const bar=(time,close,low=close,high=close)=>({time,open:close,close,low,high,volume:1});
const result=r=>{assert.equal(r.error,undefined);return r.state;};
const p=s=>marketBook(s,key).position;
function step(s,b){return result(advanceMarketFrame(s,b.time+60,[{marketKey:key,bar:b}]));}
function market(s,direction,quantity){return result(submitMarketReplayOrder(s,key,{direction,quantity,type:'market'}));}
function start(direction='long'){
 let s=step(createMultiMarketReplay([source],{multipleOrders:true}),bar(60,100));
 s=market(s,direction,5);
 return result(changeMarketProtection(s,key,p(s).id,{stopPrice:direction==='long'?90:110,targetPrice:direction==='long'?110:90}));
}
const overlay=(s,kind,price)=>chartBracketOrders(p(s),spec).find(o=>o.meta.kind===kind&&o.price===price);
const move=(s,kind,price,dest,n)=>{const o=overlay(s,kind,price);return result(moveMarketBracketOrder(s,key,{orderId:o.id,quantity:o.quantity,previousPrice:o.price,newPrice:dest,moveQuantity:n}));};
const levels=(s,kind)=>chartBracketOrders(p(s),spec).filter(o=>o.meta.kind===kind).map(o=>[o.price,o.quantity]);
test('V3 split and merge preserves the initial risk, validates old display quantity and scopes order IDs',()=>{
 let s=start();
 const original=p(s),old=overlay(s,'target',110);
 s=move(s,'target',110,105,2);
 assert.deepEqual(levels(s,'target'),[[105,2],[110,3]]);
 assert.deepEqual(levels(s,'stop'),[[90,5]]);
 assert.equal(p(s).riskBudgetPoints,original.riskBudgetPoints);
 assert.ok(moveMarketBracketOrder(s,key,{orderId:old.id,newPrice:106,moveQuantity:1}).error);
 assert.ok(moveMarketBracketOrder(s,'other',{orderId:old.id,newPrice:106}).error);
 assert.ok(moveMarketBracketOrder(s,key,{orderId:overlay(s,'target',105).id,newPrice:99}).error);
 s=result(moveMarketReplayOrder(s,key,overlay(s,'target',105).id,110));
 assert.deepEqual(levels(s,'target'),[[110,5]]);
 assert.equal(p(s).quantity,5);
});
test('long and short dynamic fills remove farthest opposite levels and preserve exact realized P/L',()=>{
 for(const direction of ['long','short']){
  const at=n=>direction==='long'?n:200-n;
  let s=start(direction);
  s=move(s,'target',at(110),at(105),1);
  s=move(s,'target',at(110),at(120),1);
  s=move(s,'stop',at(90),at(95),1);
  s=step(s,bar(120,at(105),Math.min(100,at(105)),Math.max(100,at(105))));
  assert.equal(p(s).quantity,4);assert.equal(p(s).realizedPnl,10);
  assert.deepEqual(levels(s,'stop').sort((a,b)=>a[0]-b[0]),[[at(90),3],[at(95),1]].sort((a,b)=>a[0]-b[0]));
  s=step(s,bar(180,at(95),Math.min(100,at(95)),Math.max(100,at(95))));
  assert.equal(p(s).quantity,3);assert.equal(p(s).realizedPnl,0);
  assert.deepEqual(levels(s,'target'),[[at(110),3]]);
  assert.equal(new Set(p(s).fills.map(f=>f.orderId)).size,3);
  s=result(closeMarketReplayPosition(s,key,p(s).id));
  assert.equal(p(s),null);assert.equal(s.trades.length,1);assert.equal(s.trades[0].pnl,-30);
 }
});
test('OHLC ambiguity processes nearest stops first, then only surviving targets',()=>{
 let s=start();
 s=move(s,'target',110,105,1);s=move(s,'target',110,120,1);s=move(s,'stop',90,95,1);
 s=step(s,bar(120,100,95,110));
 assert.equal(p(s),null);
 assert.deepEqual(s.trades[0].fills.slice(1).map(f=>[f.quantity,f.price]),[[1,95],[1,105],[3,110]]);
 assert.equal(s.trades[0].pnl,60);
});
test('manual scale-out shrinks farthest exits on both sides; scale-in adds to outer levels and BE preserves tighter stops',()=>{
 let s=start();s=move(s,'target',110,105,2);s=move(s,'stop',90,95,2);
 s=market(s,'short',1);assert.deepEqual(levels(s,'target'),[[105,2],[110,2]]);assert.deepEqual(levels(s,'stop'),[[90,2],[95,2]]);
 s=market(s,'long',2);assert.deepEqual(levels(s,'target'),[[105,2],[110,4]]);assert.deepEqual(levels(s,'stop'),[[90,4],[95,2]]);
 s=step(s,bar(120,102));
 s=move(s,'stop',95,101,2);
 s=result(changeMarketProtection(s,key,p(s).id,{stopPrice:100,preserveTighterStops:true}));
 assert.deepEqual(levels(s,'stop'),[[100,4],[101,2]]);
 s=result(changeMarketProtection(s,key,p(s).id,{targetPrice:null}));
 assert.deepEqual(levels(s,'target'),[]);assert.deepEqual(levels(s,'stop'),[[100,4],[101,2]],'the split SL stays when the TP goes');
});
test('checkpoint round trip validates split coverage, persists partial fill IDs and retains legacy compatibility',async()=>{
 const bars=[bar(60,100),bar(120,105,100,105),bar(180,106)];
 const src={...source,loader:{fingerprint:'a'.repeat(64),totalBars:bars.length,firstTime:60,lastTime:180,readPageAt:async i=>({firstIndex:i,bars:[bars[i]]})}};
 const merged=createMergedReplayCursor([src]);let cursor=merged.initial();
 const f=await merged.nextFrame(cursor);cursor=f.checkpoint;
 let s=result(advanceMarketFrame(createMultiMarketReplay([src],{multipleOrders:true}),f.clock,f.events));
 s=market(s,'long',5);s=result(changeMarketProtection(s,key,p(s).id,{stopPrice:90,targetPrice:110}));s=move(s,'target',110,105,2);
 const prior=createMarketExecutionCheckpoint(s,cursor);
 assert.equal(prior.version,3);
 assert.equal(validateMarketExecutionTransition(null,[],prior,[]),true);
 const restored=await restoreMarketExecution(createMergedReplayCursor([src]),prior,[]);
 assert.deepEqual(restored.state,s);
 const frame=await merged.nextFrame(cursor);cursor=frame.checkpoint;s=result(advanceMarketFrame(restored.state,frame.clock,frame.events));
 const cp=createMarketExecutionCheckpoint(s,cursor);
 assert.equal(validateMarketExecutionTransition(prior,[],cp,[]),true);
 assert.equal(p(s).quantity,3);assert.equal(p(s).realizedPnl,20);
 assert.equal(p(s).dynamicBracket,undefined,'one line per side is a plain SL and TP again');assert.deepEqual([p(s).stopPrice,p(s).targetPrice],[90,110]);
 assert.equal(validateMarketExecution(prior,[]),true);
 for(const change of [c=>{c.books[0].position.dynamicBracket.targets[0].quantity+=1;},c=>{c.books[0].position.stopPrice=89;},c=>{c.books[0].position.dynamicBracket.side='short';}]){
  const bad=JSON.parse(JSON.stringify(prior));change(bad);assert.throws(()=>validateMarketExecution(bad,[]));
 }
});
const {trailMarketStops}=require('./multiMarketReplay');
test('V3 Trail moves every split SL the same ticks, keeps gaps and TP, and skips a move that reaches the mark',()=>{
 let s=start();
 s=move(s,'stop',90,94,2);s=move(s,'stop',90,92,1);
 assert.deepEqual(levels(s,'stop'),[[90,2],[92,1],[94,2]]);
 const ticks=4/spec.tickSize;
 s=result(trailMarketStops(s,key,p(s).id,ticks));
 assert.deepEqual(levels(s,'stop'),[[94,2],[96,1],[98,2]]);
 assert.deepEqual(levels(s,'target'),[[110,5]]);
 assert.equal(p(s).stopPrice,94,'the scalar SL stays the farthest level');
 // The nearest line would reach the market at 100: nothing changes.
 assert.deepEqual(trailMarketStops(s,key,p(s).id,2/spec.tickSize),{skip:true});
 assert.equal(trailMarketStops(s,key,'other',1).code,'closed');
});
test('V3 Trail on a short moves the SL down, and a plain stop moves too',()=>{
 let s=start('short');
 s=result(trailMarketStops(s,key,p(s).id,5/spec.tickSize));
 assert.deepEqual(levels(s,'stop'),[[105,5]]);
 assert.deepEqual(levels(s,'target'),[[90,5]]);
 s=step(createMultiMarketReplay([source],{multipleOrders:true}),bar(60,100));
 s=market(s,'long',1);
 s=result(changeMarketProtection(s,key,p(s).id,{stopPrice:95}));
 assert.equal(p(s).dynamicBracket,undefined);
 s=result(trailMarketStops(s,key,p(s).id,2/spec.tickSize));
 assert.equal(p(s).stopPrice,97);
 // Not at the current completed mark: nothing is done.
 assert.deepEqual(trailMarketStops({...s,clock:s.clock+60},key,p(s).id,1),{skip:true});
});
test('V3 Trail with no SL says so',()=>{
 let s=step(createMultiMarketReplay([source],{multipleOrders:true}),bar(60,100));
 s=market(s,'long',1);
 assert.equal(trailMarketStops(s,key,p(s).id,1).code,'no-stop');
});
test('a trailed split bracket saves, restores and passes the checkpoint transition check',async()=>{
 const bars=[bar(60,100),bar(120,103),bar(180,104)];
 const src={...source,loader:{fingerprint:'a'.repeat(64),totalBars:bars.length,firstTime:60,lastTime:180,readPageAt:async i=>({firstIndex:i,bars:[bars[i]]})}};
 const merged=createMergedReplayCursor([src]);let cursor=merged.initial();
 let f=await merged.nextFrame(cursor);cursor=f.checkpoint;
 let s=result(advanceMarketFrame(createMultiMarketReplay([src],{multipleOrders:true}),f.clock,f.events));
 s=market(s,'long',5);s=result(changeMarketProtection(s,key,p(s).id,{stopPrice:90,targetPrice:110}));s=move(s,'stop',90,95,2);
 const prior=createMarketExecutionCheckpoint(s,cursor);
 f=await merged.nextFrame(cursor);cursor=f.checkpoint;s=result(advanceMarketFrame(s,f.clock,f.events));
 s=result(trailMarketStops(s,key,p(s).id,3/spec.tickSize));
 assert.deepEqual(levels(s,'stop'),[[93,3],[98,2]]);
 const cp=createMarketExecutionCheckpoint(s,cursor);
 assert.equal(validateMarketExecution(cp,[]),true);
 assert.equal(validateMarketExecutionTransition(prior,[],cp,[]),true);
 assert.deepEqual((await restoreMarketExecution(createMergedReplayCursor([src]),cp,[])).state.books[0].position.dynamicBracket.stops,p(s).dynamicBracket.stops);
});
