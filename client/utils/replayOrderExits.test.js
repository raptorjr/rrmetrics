const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMultiMarketReplay,marketBook,advanceMarketFrame,submitMarketReplayOrder,moveMarketReplayOrder,planMarketOrderExit,closeMarketReplayPosition}=require('./multiMarketReplay');
const {validateMarketExecution}=require('./multiMarketCheckpoint');
const {validateMarketExecutionTransition}=require('./multiMarketCheckpointTransition');
const {plannedLines,planLineId,validExits}=require('./replayOrderExits');
const {protectiveRows,protectiveRowId}=require('./replayProtectiveRows');
const {INSTRUMENT_SPECS}=require('./backtestingReplay');
const KEY='MGC::1m',T0=1800000000,spec=INSTRUMENT_SPECS.MGC;
const start=()=>{const s=createMultiMarketReplay([{key:KEY,instrument:'MGC',intervalSeconds:60}],{multipleOrders:true});return {s,i:0};};
const bar=(g,open,high,low,close)=>{const time=T0+60*g.i++,r=advanceMarketFrame(g.s,time+60,[{marketKey:KEY,bar:{time,open,high,low,close}}]);assert.equal(r.error,undefined);g.s=r.state;return r;};
const book=g=>marketBook(g.s,KEY);
const ok=(g,r)=>{assert.equal(r.error,undefined);g.s=r.state;return r;};
const exits={stop:{ticks:20},target:{ticks:40}};
const checkpoint=g=>({version:3,cursor:{version:1,clock:g.s.clock,sources:[{key:KEY,instrument:'MGC',intervalSeconds:60,fingerprint:'a'.repeat(64),barCount:1000,nextIndex:g.i,firstTime:T0,lastTime:T0+999*60,lastTimeRevealed:T0+60*(g.i-1)}]},orderSequence:g.s.sequence,books:g.s.books.map(b=>({key:b.key,position:b.position,pendingOrders:b.pendingOrders}))});

test('a market order gets its SL and TP from the fill, and the SL then closes the position',()=>{
 const g=start();bar(g,3600,3600.1,3599.9,3600);
 ok(g,submitMarketReplayOrder(g.s,KEY,{direction:'long',type:'market',quantity:2,exits}));
 const p=book(g).position;
 assert.deepEqual([p.stopPrice,p.targetPrice,p.initialRiskPoints],[3598,3604,2]);assert.equal(Object.hasOwn(p,'exits'),false);
 validateMarketExecution(checkpoint(g),g.s.trades);
 bar(g,3600,3600,3597.5,3598);
 assert.equal(book(g).position,null);assert.equal(g.s.trades[0].exitPrice,3598);assert.equal(g.s.trades[0].rMultiple,-1);
});
test('a waiting entry keeps its plan until it fills; adding never moves the lines',()=>{
 const g=start();bar(g,3600,3600.1,3599.9,3600);
 ok(g,submitMarketReplayOrder(g.s,KEY,{direction:'long',type:'limit',quantity:1,price:3599,exits}));
 const o=book(g).pendingOrders[0];
 assert.deepEqual(plannedLines(o,null,spec).lines.map(l=>[l.label,l.price]),[['SL',3597],['TP',3603]]);
 const before=checkpoint(g);validateMarketExecution(before,[]);
 // Dragged to an exact price, then the TP is taken away.
 ok(g,planMarketOrderExit(g.s,KEY,o.id,'stop',3596.5));ok(g,planMarketOrderExit(g.s,KEY,o.id,'target',null));
 assert.deepEqual(book(g).pendingOrders[0].exits,{stop:{price:3596.5},target:null});
 assert.deepEqual(plannedLines(book(g).pendingOrders[0],null,spec).addStops,['takeProfit']);
 assert.equal(validateMarketExecutionTransition(before,[],checkpoint(g),[]),true,'a saved plan may change');
 assert.match(planMarketOrderExit(g.s,KEY,o.id,'stop',3599.5).error,/losing side/);
 assert.match(moveMarketReplayOrder(g.s,KEY,o.id,3596).error,/losing side/);
 const waiting=checkpoint(g);
 bar(g,3600,3600,3598.9,3599.5);
 assert.deepEqual([book(g).position.entryPrice,book(g).position.stopPrice,book(g).position.targetPrice],[3599,3596.5,null]);
 assert.equal(validateMarketExecutionTransition(waiting,[],checkpoint(g),[]),true);
 ok(g,submitMarketReplayOrder(g.s,KEY,{direction:'long',type:'market',quantity:1,exits}));
 assert.equal(book(g).position.stopPrice,3596.5);assert.equal(book(g).position.quantity,2);
});
test('a gap past an exact SL never closes the position at a better price than the market gave',()=>{
 const g=start();bar(g,3600,3600.1,3599.9,3600);
 ok(g,submitMarketReplayOrder(g.s,KEY,{direction:'long',type:'limit',quantity:1,price:3599,exits:{stop:{price:3598},target:null}}));
 bar(g,3595,3596,3594.8,3595.5);
 assert.deepEqual([book(g).position.entryPrice,book(g).position.stopPrice],[3595,3594]);
});
test('a waiting entry dropped across the market becomes the other type and stays the same order',()=>{
 const g=start();bar(g,3600,3600.1,3599.9,3600);
 const {order}=ok(g,submitMarketReplayOrder(g.s,KEY,{direction:'long',type:'limit',quantity:1,price:3599,exits}));
 const before=checkpoint(g);
 ok(g,moveMarketReplayOrder(g.s,KEY,order.id,3601));
 const moved=book(g).pendingOrders[0];
 assert.deepEqual([moved.id,moved.type,moved.triggerPrice],[order.id,'stop_market',3601]);
 assert.equal(validateMarketExecutionTransition(before,[],checkpoint(g),[]),true);
 bar(g,3600.5,3601.2,3600.4,3601);
 assert.deepEqual([book(g).position.entryPrice,book(g).position.stopPrice],[3601,3599]);
});
test('saved plans are checked, and the SL and TP of a position are listed like orders',()=>{
 for(const bad of [{stop:{ticks:0},target:null},{stop:{ticks:3001},target:null},{stop:null},{stop:null,target:{price:-1}},[]])assert.equal(validExits(bad),false);
 const g=start();bar(g,3600,3600.1,3599.9,3600);
 ok(g,submitMarketReplayOrder(g.s,KEY,{direction:'short',type:'limit',quantity:3,price:3601,exits}));
 const cp=structuredClone(checkpoint(g));cp.books[0].pendingOrders[0].exits.stop={ticks:-4};
 assert.throws(()=>validateMarketExecution(cp,[]),/planned SL or TP/);
 assert.deepEqual(planLineId(plannedLines(book(g).pendingOrders[0],null,spec).lines[0].id),{orderId:'replay-1',kind:'stop'});
 bar(g,3600,3601,3600,3600.5);
 const p=book(g).position,rows=protectiveRows(p,spec);
 assert.deepEqual(rows.map(r=>[r.exitRole,r.triggerPrice,r.quantity,r.direction]),[['TP',3597,3,'long'],['SL',3603,3,'long']]);
 assert.deepEqual(protectiveRowId(rows[1].id),{positionId:p.id,kind:'stop'});
 assert.deepEqual(protectiveRowId('rr-dynamic:'+p.id+':target:35970:1'),{positionId:p.id,kind:'target'});
 ok(g,closeMarketReplayPosition(g.s,KEY,p.id));assert.deepEqual(protectiveRows(null,spec),[]);
});
