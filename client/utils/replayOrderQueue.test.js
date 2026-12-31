const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMultiMarketReplay,advanceMarketFrame,submitMarketReplayOrder,marketBook,cancelMarketReplayOrder,moveMarketReplayOrder,closeMarketReplayPosition,changeMarketProtection,multiMarketTotals}=require('./multiMarketReplay');
const {advanceRiskManagedMarketFrame,syncMarketRisk,submitRiskManagedMarketOrder}=require('./multiMarketRisk');
const {RULES}=require('./personalRisk');
const {createMarketExecutionCheckpoint,restoreMarketExecution}=require('./multiMarketCheckpoint');
const {createMergedReplayCursor}=require('./mergedReplayCursor');
const {advanceLifecycleFrame,submitLifecycleOrder}=require('./multiMarketLifecycle');
const t=Date.parse('2026-11-02T22:40:00Z')/1000,a='MNQ::',b='MGC::';
const markets=[{key:a,instrument:'MNQ',intervalSeconds:60},{key:b,instrument:'MGC',intervalSeconds:60}];
const event=(marketKey,time,close,low=close,high=close,open=close)=>({marketKey,bar:{time,open,high,low,close}});
const success=r=>{assert.equal(r.error,undefined);return r.state;};
const initial=(list=markets)=>success(advanceMarketFrame(createMultiMarketReplay(list,{multipleOrders:true}),t+60,[event(a,t,100),event(b,t,200)]));
const submit=(s,key,direction,quantity=1,type='market',price)=>success(submitMarketReplayOrder(s,key,{direction,type,quantity,price}));
const book=(s,key=a)=>marketBook(s,key);
const ids=(s,key=a)=>book(s,key).pendingOrders.map(o=>o.id);
const step=(s,events)=>advanceMarketFrame(s,s.clock+60,events);
test('multiple independent limits scale in, retain original IDs and allow individual move/cancel',()=>{
 let s=initial();
 s=submit(s,a,'long',1,'limit',99);
 s=submit(s,a,'long',2,'limit',98);
 s=submit(s,a,'long',1,'limit',97);
 s=submit(s,b,'short',1,'limit',202);
 assert.deepEqual(ids(s),['replay-1','replay-2','replay-3']);
 assert.ok(cancelMarketReplayOrder(s,b,'replay-1').error);
 assert.ok(moveMarketReplayOrder(s,a,'replay-4',96).error);
 s=success(moveMarketReplayOrder(s,a,'replay-2',98.5));
 s=success(cancelMarketReplayOrder(s,a,'replay-3'));
 assert.deepEqual(ids(s),['replay-1','replay-2']);assert.deepEqual(ids(s,b),['replay-4']);
 const first=step(s,[event(a,t+60,100,98,101)]);
 const next=success(first);
 assert.deepEqual(first.outcomes.map(o=>o.orderId),['replay-1','replay-2']);
 assert.deepEqual(book(next).position.fills.map(f=>[f.orderId,f.price,f.quantity]),[['replay-1',99,1],['replay-2',98.5,2]]);
 assert.equal(book(next).position.quantity,3);assert.equal(book(next).position.entryPrice,(99+197)/3);
 assert.deepEqual(ids(next),[]);assert.deepEqual(ids(next,b),['replay-4']);
 assert.equal(book(s).position,null);assert.deepEqual(ids(s),['replay-1','replay-2']);
});
test('an opposite entry keeps waiting, closes the position and opens the rest, as in Live',()=>{
 let s=initial();
 s=submit(s,a,'long',2,'limit',99);
 s=success(submitMarketReplayOrder(s,a,{direction:'short',type:'stop_market',quantity:3,price:97,exits:{stop:{ticks:8},target:null}}));
 s=submit(s,a,'long',1,'limit',90);
 s=success(step(s,[event(a,t+60,98.5,98,100)]));
 assert.deepEqual([book(s).position.direction,book(s).position.quantity],['long',2]);assert.deepEqual(ids(s),['replay-2','replay-3']);
 s=success(step(s,[event(a,t+120,97,96.5,98)]));
 // Two closed at 97, one opened short with the order's own SL; the buy that
 // was to add to the long went with it.
 assert.equal(s.trades.length,1);assert.equal(s.trades[0].exitPrice,97);assert.equal(s.trades[0].quantity,2);
 assert.deepEqual([book(s).position.direction,book(s).position.quantity,book(s).position.entryPrice,book(s).position.stopPrice],['short',1,97,99]);
 assert.deepEqual(ids(s),[]);assert.equal(new Set([...s.trades[0].fills,...book(s).position.fills].map(f=>f.orderId)).size,3);
});
test('closing a position cancels what was to add to it and leaves the other direction waiting',()=>{
 let s=initial();
 s=submit(s,a,'long',1,'limit',95);s=submit(s,a,'short',2,'limit',105);
 s=submit(s,a,'long',2);s=submit(s,a,'long',1,'limit',96);
 const closed=closeMarketReplayPosition(s,a,book(s).position.id);
 assert.deepEqual(closed.cancelledOrders,['replay-1','replay-4']);assert.deepEqual(ids(success(closed)),['replay-2']);
 // Fewer contracts than the position only make it smaller.
 s=submit(initial(),a,'long',1,'limit',99);s=submit(s,a,'short',1,'limit',101);s=submit(s,a,'long',2);
 s=success(step(s,[event(a,t+60,101,100,101,100)]));
 assert.equal(book(s).position.quantity,1);assert.equal(book(s).position.realizedPnl,2);assert.deepEqual(ids(s),['replay-1']);
});
test('independent reduce-only take-profit orders realize partial exits and cannot overbook the position',()=>{
 let s=submit(initial(),a,'long',3);
 s=submit(s,a,'short',1,'limit',102);
 s=submit(s,a,'short',2,'limit',104);
 assert.ok(submitMarketReplayOrder(s,a,{direction:'short',type:'limit',quantity:1,price:106}).error);
 assert.deepEqual(book(s).pendingOrders.map(o=>[o.intent,o.positionId]),[['reduce','replay-1'],['reduce','replay-1']]);
 s=success(step(s,[event(a,t+60,103,101,103,101)]));
 assert.equal(book(s).position.quantity,2);assert.equal(book(s).position.realizedPnl,4);assert.deepEqual(ids(s),['replay-3']);
 s=success(step(s,[event(a,t+120,105,103,105,103)]));
 assert.equal(book(s).position,null);assert.equal(s.trades.length,1);assert.deepEqual(ids(s),[]);
 assert.deepEqual(s.trades[0].fills.map(f=>f.orderId),['replay-1','replay-2','replay-3']);
 assert.equal(s.trades[0].pnl,20);assert.equal(multiMarketTotals(s,10000).balance,10020);
});
test('manual size changes cancel excess reservations in submission order without resizing, and full close cancels all',()=>{
 let s=submit(initial(),a,'long',4);
 s=submit(s,a,'short',2,'limit',102);s=submit(s,a,'short',2,'limit',104);
 s=submit(s,a,'long',96,'limit',99);
 assert.ok(submitMarketReplayOrder(s,a,{direction:'long',type:'limit',quantity:1,price:98}).error);
 s=submit(s,a,'short',1);
 assert.deepEqual(ids(s),['replay-2','replay-4']);
 s=submit(s,a,'long',2);
 assert.deepEqual(ids(s),['replay-2']);
 assert.equal(book(s).pendingOrders[0].quantity,2);
 s=submit(s,a,'long',1,'limit',99);
 const closed=closeMarketReplayPosition(s,a,book(s).position.id);
 assert.deepEqual(closed.cancelledOrders,['replay-2','replay-7']);
 assert.deepEqual(ids(success(closed)),[]);assert.equal(closed.trade.quantity,6);
});
test('whole-position protective exit wins over every pending order on ambiguous candles',()=>{
 let s=submit(initial(),a,'long',2);
 s=submit(s,a,'long',1,'limit',99);s=submit(s,a,'short',1,'limit',102);
 s=success(changeMarketProtection(s,a,book(s).position.id,{stopPrice:98,targetPrice:103}));
 s=success(step(s,[event(a,t+60,100,97,104)]));
 assert.equal(s.trades[0].pnl,-8);assert.match(s.trades[0].reason,/Stop loss/);assert.equal(s.trades[0].fills.length,2);
 assert.deepEqual(ids(s),[]);assert.equal(book(s).position,null);
});
const profile={id:'test',version:1,rules:Object.fromEntries(RULES.map(([id])=>[id,{mode:id==='dailyLoss'?'lock':'off',unit:'usd',value:30}]))};
const ctx={profile,events:[],session:{startingBalance:10000}};
test('account-wide reductions trigger risk before any same-frame queued entries; hidden entries cancel too',()=>{
 for(const list of [markets,markets.slice().reverse()]){
  let s=initial(list);
  s=submit(s,a,'long',1,'limit',99);s=submit(s,a,'long',1,'limit',98);
  s=submit(s,b,'long',3);s=submit(s,b,'short',1,'stop_market',197);s=submit(s,b,'short',1,'limit',210);s=submit(s,b,'long',1,'limit',195);
  const r=advanceRiskManagedMarketFrame(s,t+120,[event(a,t+60,98),event(b,t+60,196)],ctx);
  assert.equal(r.error,undefined);assert.equal(r.risk.rows[0].locked,true);
  assert.equal(book(r.state,a).position,null);assert.deepEqual(ids(r.state),[]);
  assert.equal(book(r.state,b).position.quantity,2);assert.deepEqual(ids(r.state,b),['replay-5']);
  assert.equal(book(r.state,b).position.realizedPnl,-40);
  assert.match(submitRiskManagedMarketOrder(r.state,b,{type:'limit',direction:'long',quantity:1,price:190},{...ctx,events:r.risk.events}).error,/lockout/);
  const reduction=submitRiskManagedMarketOrder(r.state,b,{type:'limit',direction:'short',quantity:1,price:211},{...ctx,events:r.risk.events});
  assert.equal(reduction.error,undefined);assert.equal(ids(reduction.state,b).length,2);
  const hidden=advanceRiskManagedMarketFrame(s,t+120,[event(b,t+60,196)],ctx);
  assert.equal(hidden.risk.rows[0].locked,true);assert.deepEqual(ids(hidden.state),[]);
 }
});
function source(instrument,prices){
 const bars=prices.map((p,i)=>({time:t+i*60,open:p,high:p,low:p,close:p}));
 return {key:instrument+'::',instrument,intervalSeconds:60,loader:{fingerprint:(instrument==='MNQ'?'a':'b').repeat(64),totalBars:bars.length,firstTime:bars[0].time,lastTime:bars.at(-1).time,readPageAt:async i=>({firstIndex:i,bars:[bars[i]]})}};
}
test('terminal settlement cancels every remaining order and V3 snapshots preserve all queued orders',async()=>{
 const sources=[source('MNQ',[100,101,102]),source('MGC',[200,201,202])];
 const merged=createMergedReplayCursor(sources),context={profile:null,events:[],session:{startingBalance:10000}};
 let r=await advanceLifecycleFrame(merged,createMultiMarketReplay(sources,{multipleOrders:true}),merged.initial(),context);
 let s=submit(r.state,a,'long',2);
 s=submit(s,a,'short',1,'limit',101);s=submit(s,a,'short',1,'limit',110);
 s=submit(s,a,'long',1,'limit',99);s=submit(s,b,'short',1,'limit',210);s=submit(s,b,'long',1,'limit',190);
 const checkpoint=createMarketExecutionCheckpoint(s,r.cursor);
 assert.equal(checkpoint.version,3);assert.equal(checkpoint.books[0].pendingOrders.length,3);assert.equal(checkpoint.books[1].pendingOrders.length,2);
 const restored=await restoreMarketExecution(merged,checkpoint,s.trades);
 assert.deepEqual(restored.state,JSON.parse(JSON.stringify(s)));s=restored.state;
 r=await advanceLifecycleFrame(merged,s,r.cursor,context);assert.equal(r.error,undefined);
 assert.equal(book(r.state).position.quantity,1);
 r=await advanceLifecycleFrame(merged,r.state,r.cursor,context);
 assert.equal(r.finished,true);assert.equal(r.state.trades[0].pnl,6);
 assert.ok(r.state.books.every(b=>!b.position&&!b.pendingOrders.length));
 assert.equal(r.state.trades[0].reason,'End of period');
});
test('flat capital exhaustion prevents every queued entry from filling',async()=>{
 const sources=[source('MNQ',[100,98,97]),source('MGC',[200,196,195])];
 const merged=createMergedReplayCursor(sources),context={profile:null,events:[],session:{startingBalance:30}};
 let r=await advanceLifecycleFrame(merged,createMultiMarketReplay(sources,{multipleOrders:true}),merged.initial(),context);
 let s=submit(r.state,b,'long');s=success(changeMarketProtection(s,b,book(s,b).position.id,{stopPrice:197}));
 s=submit(s,a,'long',1,'limit',99);s=submit(s,a,'long',1,'limit',98);
 r=await advanceLifecycleFrame(merged,s,r.cursor,context);
 assert.equal(r.depleted,true);assert.equal(r.state.trades[0].pnl,-30);
 assert.ok(r.state.books.every(b=>!b.position&&!b.pendingOrders.length));
});

test('queue capacity helper distinguishes new reservations from immediate adjustments',()=>{
 const {validateQueuedOrderCapacity}=require('./replayOrderQueue');
 const book={position:{id:'replay-1',direction:'long',quantity:3},pendingOrders:[{id:'replay-2',direction:'short',quantity:2,intent:'reduce',positionId:'replay-1'}]};
 assert.equal(validateQueuedOrderCapacity(book,'short','limit',1),'');
 assert.match(validateQueuedOrderCapacity(book,'short','limit',2),/capacity/);
 assert.equal(validateQueuedOrderCapacity(book,'short','market',2),'');
 assert.equal(validateQueuedOrderCapacity({position:null,pendingOrder:null},'long','limit',1),'');
});
