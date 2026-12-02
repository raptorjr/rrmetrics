const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMultiMarketReplay,marketBook,advanceMarketFrame,submitMarketReplayOrder,changeMarketProtection,cancelMarketReplayOrder,moveMarketReplayOrder,multiMarketTotals}=require('./multiMarketReplay');
const nq='MNQ::contract-a',gold='MGC::contract-b';
const markets=[{key:nq,instrument:'MNQ',intervalSeconds:60},{key:gold,instrument:'MGC',intervalSeconds:60}];
const bar=(time,close,low=close,high=close,open=close)=>({time,open,high,low,close,volume:1});
const ev=(marketKey,b)=>({marketKey,bar:b});
function result(r){assert.equal(r.error,undefined);return r.state;}
function initial(){
 return result(advanceMarketFrame(createMultiMarketReplay(markets),120,[ev(nq,bar(60,100)),ev(gold,bar(60,200))]));
}
function market(s,key,direction,quantity){
 return result(submitMarketReplayOrder(s,key,{direction,type:'market',quantity}));
}
test('independent net positions and account-wide totals use each contract multiplier',()=>{
 let s=market(initial(),nq,'long',2);
 s=market(s,gold,'short',1);
 const first=marketBook(s,nq).position,second=marketBook(s,gold).position;
 assert.notEqual(first.id,second.id);
 assert.equal(first.marketKey,nq);assert.equal(second.marketKey,gold);
 s=result(advanceMarketFrame(s,180,[ev(gold,bar(120,198)),ev(nq,bar(120,103))]));
 assert.deepEqual(multiMarketTotals(s,10000),{realized:0,unrealized:32,balance:10000,equity:10032});
 s=market(s,nq,'short',1);
 assert.equal(marketBook(s,nq).position.quantity,1);
 assert.equal(marketBook(s,gold).position.id,second.id);
 assert.deepEqual(multiMarketTotals(s,10000),{realized:6,unrealized:26,balance:10006,equity:10032});
 s=market(s,gold,'long',1);
 s=market(s,nq,'short',1);
 assert.deepEqual(s.trades.map(t=>[t.marketKey,t.instrument,t.pnl]),[[gold,'MGC',20],[nq,'MNQ',12]]);
 assert.deepEqual(multiMarketTotals(s,10000),{realized:32,unrealized:0,balance:10032,equity:10032});
});
test('pending orders, cancel, drag and protection remain scoped to exact market and ID',()=>{
 let s=initial();
 s=result(submitMarketReplayOrder(s,nq,{direction:'long',type:'limit',quantity:1,price:99}));
 s=result(submitMarketReplayOrder(s,gold,{direction:'short',type:'stop_market',quantity:1,price:198}));
 const a=marketBook(s,nq).pendingOrder,b=marketBook(s,gold).pendingOrder;
 assert.notEqual(a.id,b.id);
 assert.ok(cancelMarketReplayOrder(s,nq,b.id).error);
 assert.ok(moveMarketReplayOrder(s,gold,a.id,201).error);
 s=result(moveMarketReplayOrder(s,nq,a.id,98));
 assert.equal(marketBook(s,gold).pendingOrder,b);
 s=result(advanceMarketFrame(s,180,[ev(nq,bar(120,100,97,101)),ev(gold,bar(120,200,199,201))]));
 assert.equal(marketBook(s,nq).position.entryPrice,98);
 assert.equal(marketBook(s,gold).pendingOrder,b);
 const p=marketBook(s,nq).position;
 assert.ok(changeMarketProtection(s,gold,p.id,{targetPrice:102}).error);
 s=result(changeMarketProtection(s,nq,p.id,{stopPrice:97,targetPrice:102}));
 s=result(advanceMarketFrame(s,240,[ev(nq,bar(180,103,99,104)),ev(gold,bar(180,197,196,200))]));
 assert.equal(s.trades[0].marketKey,nq);assert.equal(s.trades[0].pnl,8);
 assert.equal(marketBook(s,gold).position.direction,'short');
 assert.equal(marketBook(s,nq).position,null);
});
test('unrevealed, repeated and wrong-market data are rejected atomically; gaps do not invent fills',()=>{
 const s=initial();
 assert.ok(advanceMarketFrame(s,120,[ev(nq,bar(60,100))]).error);
 assert.ok(advanceMarketFrame(s,180,[ev(nq,bar(180,999))]).error);
 assert.ok(advanceMarketFrame(s,180,[ev(nq,bar(120,101)),ev(nq,bar(120,102))]).error);
 assert.ok(advanceMarketFrame(s,180,[ev(nq,bar(120,101)),ev('other',bar(120,102))]).error);
 assert.equal(s.clock,120);
 let next=result(submitMarketReplayOrder(s,gold,{direction:'long',type:'limit',quantity:1,price:199}));
 next=result(advanceMarketFrame(next,180,[ev(nq,bar(120,100,90,110))]));
 assert.equal(marketBook(next,gold).position,null);assert.ok(marketBook(next,gold).pendingOrder);
 assert.ok(submitMarketReplayOrder(next,gold,{direction:'long',type:'market',quantity:1}).error);
 next=result(advanceMarketFrame(next,240,[ev(gold,bar(180,198))]));
 assert.equal(marketBook(next,gold).position.entryPrice,198);
});
test('shared reveal clock handles different intervals without revealing a forming candle',()=>{
 let s=createMultiMarketReplay([{...markets[0],intervalSeconds:10},markets[1]]);
 s=result(advanceMarketFrame(s,60,[ev(gold,bar(0,200)),ev(nq,bar(50,100))]));
 s=market(s,nq,'long',1);s=market(s,gold,'short',1);
 s=result(advanceMarketFrame(s,70,[ev(nq,bar(60,101))]));
 assert.equal(marketBook(s,gold).lastBar.time,0);
 assert.ok(advanceMarketFrame(s,80,[ev(gold,bar(60,190))]).error);
 assert.ok(submitMarketReplayOrder(s,gold,{direction:'long',type:'market',quantity:1}).error);
 assert.deepEqual(multiMarketTotals(s,1000),{realized:0,unrealized:2,balance:1000,equity:1002});
});
test('ties follow configured market order; same-root source keys stay independent',()=>{
 const c='MNQ::contract-c';
 let s=createMultiMarketReplay([markets[0],{key:c,instrument:'MNQ',intervalSeconds:60}]);
 s=result(advanceMarketFrame(s,120,[ev(c,bar(60,150)),ev(nq,bar(60,100))]));
 for(const [key,price] of [[nq,99],[c,149]])s=result(submitMarketReplayOrder(s,key,{direction:'long',type:'limit',quantity:1,price}));
 const r=advanceMarketFrame(s,180,[ev(c,bar(120,148)),ev(nq,bar(120,98))]);
 assert.deepEqual(r.outcomes.map(o=>o.marketKey),[nq,c]);
 assert.equal(marketBook(r.state,nq).position.entryPrice,98);
 assert.equal(marketBook(r.state,c).position.entryPrice,148);
 assert.throws(()=>createMultiMarketReplay([markets[0],markets[0]]));
 assert.throws(()=>createMultiMarketReplay([{key:'x',instrument:'unknown',intervalSeconds:60}]));
});
