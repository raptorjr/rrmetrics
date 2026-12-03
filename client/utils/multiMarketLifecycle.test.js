const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMergedReplayCursor}=require('./mergedReplayCursor');
const {createMultiMarketReplay,marketBook,changeMarketProtection,multiMarketTotals}=require('./multiMarketReplay');
const {createMarketExecutionCheckpoint,restoreMarketExecution}=require('./multiMarketCheckpoint');
const {advanceLifecycleFrame,submitLifecycleOrder,capitalExhausted}=require('./multiMarketLifecycle');
const t=Date.parse('2026-01-05T15:00:00Z')/1000;
const a='MNQ::',b='MGC::';
function source(instrument,interval,offsets,prices){
 const bars=offsets.map((o,i)=>({time:t+o,open:prices[i],high:prices[i],low:prices[i],close:prices[i]}));
 return {key:instrument+'::',instrument,intervalSeconds:interval,loader:{fingerprint:(instrument==='MNQ'?'a':'b').repeat(64),totalBars:bars.length,firstTime:bars[0].time,lastTime:bars.at(-1).time,readPageAt:async i=>({firstIndex:i,bars:[bars[i]]})}};
}
const context={profile:null,events:[],session:{startingBalance:10000}};
test('mixed intervals settle on each last eligible candle before the common end; restore cannot reopen the finished market',async()=>{
 const sources=[source('MNQ',10,[0,10,20,30,40,70],[100,101,102,103,104,999]),source('MGC',30,[0,30],[200,202])];
 const merged=createMergedReplayCursor(sources);
 let cursor=merged.initial(),state=createMultiMarketReplay(sources);
 const step=async()=>{const r=await advanceLifecycleFrame(merged,state,cursor,context);assert.equal(r.error,undefined);state=r.state;cursor=r.cursor;return r;};
 while(cursor.clock===null||cursor.clock<merged.firstClock)await step();
 state=(await submitLifecycleOrder(merged,state,cursor,a,{type:'market',direction:'long',quantity:1},context)).state;
 state=(await submitLifecycleOrder(merged,state,cursor,b,{type:'market',direction:'short',quantity:1},context)).state;
 state=(await submitLifecycleOrder(merged,state,cursor,a,{type:'limit',direction:'long',quantity:1,price:101},context)).state;
 await step();
 const settled=await step();
 assert.equal(cursor.clock,t+50);assert.deepEqual(settled.endedMarkets,[a]);assert.equal(settled.finished,false);
 assert.equal(marketBook(state,a).position,null);assert.equal(marketBook(state,a).pendingOrder,null);
 assert.equal(state.trades[0].reason,'End of period');assert.equal(state.trades[0].exitTime,t+40);
 assert.equal(state.trades[0].pnl,4);assert.ok(marketBook(state,b).position);
 const restored=await restoreMarketExecution(createMergedReplayCursor(sources),createMarketExecutionCheckpoint(state,cursor),state.trades);
 assert.deepEqual(restored.state,JSON.parse(JSON.stringify(state)));
 assert.match((await submitLifecycleOrder(merged,restored.state,restored.cursor,a,{type:'market',direction:'long',quantity:1},context)).error,/final eligible/);
 const final=await step();
 assert.equal(final.finished,true);assert.equal(state.trades[1].pnl,-20);
 assert.deepEqual(state.trades.map(t=>t.revealedAt),[t+50,t+60]);
 assert.deepEqual(multiMarketTotals(state,10000),{realized:-16,unrealized:0,balance:9984,equity:9984});
 assert.ok(state.books.every(b=>!b.position&&!b.pendingOrder));
 assert.match((await advanceLifecycleFrame(merged,state,cursor,context)).error,/completed/);
});
test('flat capital exhaustion prevents another market from filling at the same instant',async()=>{
 const sources=[source('MNQ',60,[0,60,120],[100,98,97]),source('MGC',60,[0,60,120],[200,196,195])];
 const merged=createMergedReplayCursor(sources),ctx={...context,session:{startingBalance:30}};
 let r=await advanceLifecycleFrame(merged,createMultiMarketReplay(sources),merged.initial(),ctx);
 let state=(await submitLifecycleOrder(merged,r.state,r.cursor,b,{type:'market',direction:'long',quantity:1},ctx)).state;
 state=changeMarketProtection(state,b,marketBook(state,b).position.id,{stopPrice:197}).state;
 state=(await submitLifecycleOrder(merged,state,r.cursor,a,{type:'limit',direction:'long',quantity:1,price:99},ctx)).state;
 r=await advanceLifecycleFrame(merged,state,r.cursor,ctx);
 assert.equal(r.depleted,true);assert.equal(capitalExhausted(r.state,ctx.session),true);
 assert.equal(marketBook(r.state,a).position,null);assert.equal(marketBook(r.state,a).pendingOrder,null);
 assert.equal(r.state.trades[0].pnl,-30);assert.equal(r.finished,false);
 assert.match((await advanceLifecycleFrame(merged,r.state,r.cursor,ctx)).error,/exhausted/);
});


test('zero equity irrevocably fails an account, cancels all orders and liquidates stale books on their next verified candle',async()=>{
 const {capitalFailed}=require('./multiMarketLifecycle');
 const {workingOrders}=require('./replayOrderQueue');
 const {validateMarketExecutionTransition,validateMarketNavigation}=require('./multiMarketCheckpointTransition');
 for(const multipleOrders of [false,true]){
  const sources=[source('MNQ',10,[0,10,20,30,40,50,60,70,80,90],[100,100,100,89,90,90,90,90,90,90]),source('MGC',30,[0,30,60],[200,202,203])];
  const merged=createMergedReplayCursor(sources),ctx={...context,session:{startingBalance:20}};
  let state=createMultiMarketReplay(sources,{multipleOrders}),cursor=merged.initial();
  const step=async()=>{const r=await advanceLifecycleFrame(merged,state,cursor,ctx);assert.equal(r.error,undefined);({state,cursor}=r);return r;};
  while(cursor.clock===null||cursor.clock<merged.firstClock)await step();
  for(const key of [a,b]){
   const order=await submitLifecycleOrder(merged,state,cursor,key,{type:'market',direction:'long',quantity:1},ctx);
   assert.equal(order.error,undefined);state=order.state;
  }
  for(const [key,direction,price] of [[a,'long',95],[b,'short',205]]){
   const order=await submitLifecycleOrder(merged,state,cursor,key,{type:'limit',direction,quantity:1,price},ctx);
   assert.equal(order.error,undefined);state=order.state;
  }
  const before=createMarketExecutionCheckpoint(state,cursor);
  const failed=await step();
  assert.equal(failed.depleted,false);assert.equal(state.capitalFailureClock,t+40);
  assert.equal(state.trades.length,1);assert.equal(state.trades[0].reason,'Account capital exhausted');
  assert.equal(state.trades[0].pnl,-22);assert.equal(state.trades[0].exitTime,t+30);
  assert.equal(marketBook(state,a).position,null);assert.ok(marketBook(state,b).position);
  assert.ok(state.books.every(book=>workingOrders(book).length===0));
  assert.equal(capitalFailed(state,ctx.session),true);
  assert.match((await submitLifecycleOrder(merged,state,cursor,a,{type:'market',direction:'long',quantity:1},ctx)).error,/exhausted/);
  const checkpoint=createMarketExecutionCheckpoint(state,cursor),trades=state.trades;
  assert.equal(validateMarketExecutionTransition(before,[],checkpoint,trades),true);
  const restored=await restoreMarketExecution(merged,checkpoint,trades);state=restored.state;cursor=restored.cursor;
  assert.equal(state.capitalFailureClock,t+40);
  await step();const final=await step();
  assert.equal(final.depleted,true);assert.equal(state.capitalFailureClock,t+40);
  assert.equal(state.trades[1].reason,'Account capital exhausted');assert.equal(state.trades[1].exitTime,t+30);
  assert.equal(state.trades[1].pnl,20);assert.equal(multiMarketTotals(state,20).balance,18);
  assert.equal(capitalExhausted(state,ctx.session),true);
  const end=createMarketExecutionCheckpoint(state,cursor);
  assert.equal(validateMarketExecutionTransition(checkpoint,trades,end,state.trades),true);
  const altered={...end,capitalFailureClock:t+50};
  assert.throws(()=>validateMarketExecutionTransition(checkpoint,trades,altered,state.trades));
  assert.throws(()=>validateMarketNavigation(checkpoint,trades,end,state.trades,'restart'));
  assert.match((await advanceLifecycleFrame(merged,state,cursor,ctx)).error,/exhausted/);
 }
});
test('existing negative-equity saved book is settled at its current mark, preserving actual gap loss',async()=>{
 const {enforceCapital}=require('./multiMarketLifecycle');
 const {advanceMarketFrame,submitMarketReplayOrder}=require('./multiMarketReplay');
 const sources=[source('MGC',10,[0,10,20],[200,190,195])],merged=createMergedReplayCursor(sources);
 const ctx={...context,session:{startingBalance:30}};
 let r=await advanceLifecycleFrame(merged,createMultiMarketReplay(sources,{multipleOrders:true}),merged.initial(),ctx);
 const entered=submitMarketReplayOrder(r.state,b,{type:'market',direction:'long',quantity:1}).state;
 const frame=await merged.nextFrame(r.cursor);
 const old=advanceMarketFrame(entered,frame.clock,frame.events).state;
 const result=enforceCapital({state:old},ctx);
 assert.equal(result.depleted,true);assert.equal(result.state.trades[0].pnl,-100);
 assert.equal(result.state.capitalFailureClock,t+20);
 assert.equal(multiMarketTotals(result.state,30).balance,-70);
 assert.equal(createMarketExecutionCheckpoint(result.state,frame.checkpoint).capitalFailureClock,t+20);
});
