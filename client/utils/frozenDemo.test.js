const test=require('node:test'),assert=require('node:assert/strict');
const {createFrozenDemo,fillDemoOrder,submitDemoBracket,scenarios}=require('./frozenDemo');
const {marketBook,submitMarketReplayOrder,closeMarketReplayPosition,moveMarketReplayOrder}=require('./multiMarketReplay');
const {chartBracketOrders}=require('./replayDynamicBrackets');
const {INSTRUMENT_SPECS}=require('./backtestingReplay');
const key='RR-DEMO:MNQ';
test('every scenario is deterministic and uses only isolated demo identities',()=>{
 for(const [id] of scenarios){const a=createFrozenDemo(id),b=createFrozenDemo(id);assert.deepEqual(a,b);assert.ok(a.state.books.every(x=>x.key.startsWith('RR-DEMO:')));assert.equal(a.state.trades.length,1);}
 const s=createFrozenDemo('split').state;assert.equal(marketBook(s,key).position.quantity,3);assert.equal(chartBracketOrders(marketBook(s,key).position,INSTRUMENT_SPECS.MNQ).filter(o=>o.label==='TP').length,2);
});
test('market fill, bracket, scaling and closing never advance frozen time or marks',()=>{
 const {state:s}=createFrozenDemo(),mark=marketBook(s,key).lastBar.close;
 let r=submitDemoBracket(s,key,{direction:'long',quantity:2},40,60);assert.ok(r.state,r.error);assert.equal(marketBook(r.state,key).position.entryPrice,mark);
 r=submitMarketReplayOrder(r.state,key,{direction:'long',type:'market',quantity:1});assert.equal(marketBook(r.state,key).position.quantity,3);
 r=submitMarketReplayOrder(r.state,key,{direction:'short',type:'market',quantity:1});assert.equal(marketBook(r.state,key).position.quantity,2);
 r=closeMarketReplayPosition(r.state,key,marketBook(r.state,key).position.id);assert.equal(marketBook(r.state,key).position,null);assert.equal(r.state.clock,s.clock);assert.deepEqual(marketBook(r.state,key).lastBar,marketBook(s,key).lastBar);assert.equal(marketBook(s,key).position,null);
});
test('pending order stays pending until explicit fill, at trigger price, no clock changes',()=>{
 const {state:s}=createFrozenDemo('pending'),b=marketBook(s,key),o=b.pendingOrders[0];assert.equal(b.position,null);assert.equal(b.pendingOrders.length,2);
 const r=moveMarketReplayOrder(s,key,o.id,o.triggerPrice-1);assert.ok(r.state,r.error);
 const fill=fillDemoOrder(r.state,key,o.id);assert.ok(fill.state,fill.error);assert.equal(marketBook(fill.state,key).position.entryPrice,o.triggerPrice-1);assert.equal(fill.state.clock,s.clock);assert.equal(marketBook(s,key).pendingOrders.length,2);assert.ok(fillDemoOrder(fill.state,key,o.id).error);
});