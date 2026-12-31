// Virtual SL and TP lines against Live's own rules (practiceBracketTrading).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMultiMarketReplay,marketBook,advanceMarketFrame,submitMarketReplayOrder,setMarketExitLine,placeMarketExitLine,trailMarketStops,closeMarketReplayPosition,resizeMarketOrder}=require('./multiMarketReplay');
const {positionSides}=require('./replayDynamicBrackets');
const {createMarketExecutionCheckpoint,validateMarketExecution}=require('./multiMarketCheckpoint');
const {validateMarketExecutionTransition}=require('./multiMarketCheckpointTransition');
const {INSTRUMENT_SPECS}=require('./backtestingReplay');
const key='MGC::',spec=INSTRUMENT_SPECS.MGC,T0=1800000000;
const ok=r=>{assert.equal(r.error,undefined);return r.state;};
const bar=(s,close,low=close,high=close,open=close)=>{const time=s.clock??T0;return ok(advanceMarketFrame(s,time+60,[{marketKey:key,bar:{time,open,high,low,close}}]));};
const p=s=>marketBook(s,key).position,orders=s=>marketBook(s,key).pendingOrders;
const start=(quantity=6,direction='long',mark=3600)=>ok(submitMarketReplayOrder(bar(createMultiMarketReplay([{key,instrument:'MGC',intervalSeconds:60}],{multipleOrders:true}),mark),key,{direction,type:'market',quantity}));
const lines=(s,kind)=>positionSides(p(s),spec)[kind].lines.map(l=>[l.ticks/10,l.quantity]).sort((a,b)=>a[0]-b[0]);
const line=(s,kind,at)=>positionSides(p(s),spec)[kind].lines.find(l=>l.ticks===Math.round(at*10)).id;
const place=(s,type,price,quantity)=>ok(placeMarketExitLine(s,key,{type,price,quantity}));
const drag=(s,kind,from,price,quantity)=>ok(setMarketExitLine(s,key,{kind,orderId:from===null?undefined:line(s,kind,from),price,quantity}));
const saved=s=>createMarketExecutionCheckpoint(s,{version:1,clock:s.clock,sources:[{key,instrument:'MGC',intervalSeconds:60,fingerprint:'a'.repeat(64),barCount:9999,nextIndex:(s.clock-T0)/60,firstTime:T0,lastTime:T0+9998*60,lastTimeRevealed:s.clock-60}]});

test('an opposite limit or stop is a TP or SL line for some of the contracts',()=>{
 let s=start();
 s=place(s,'stop_market',3595,2);s=place(s,'limit',3610,1);
 assert.deepEqual(lines(s,'stop'),[[3595,2]]);assert.equal(positionSides(p(s),spec).stop.none,4);assert.deepEqual(orders(s),[]);
 validateMarketExecution(saved(s),s.trades);
 // More than is left only takes what has no line yet.
 s=place(s,'limit',3612,9);assert.deepEqual(lines(s,'target'),[[3610,1],[3612,5]]);
 // Contracts without an SL keep none when the nearest TP fills.
 const before=saved(s);
 s=bar(s,3610.5,3600,3610.5,3600);
 assert.equal(p(s).quantity,5);assert.deepEqual(lines(s,'target'),[[3612,5]]);assert.deepEqual(lines(s,'stop'),[[3595,2]]);
 assert.equal(validateMarketExecutionTransition(before,[],saved(s),s.trades),true);
 // The SL closes only its own two.
 s=bar(s,3594,3594,3610,3610);assert.equal(p(s).quantity,3);assert.deepEqual(lines(s,'stop'),[]);assert.deepEqual(lines(s,'target'),[[3612,3]]);
});
test('X on an inner line joins the outermost, X on the outermost leaves those contracts without a line',()=>{
 let s=start();s=drag(s,'stop',null,3590);s=drag(s,'stop',3590,3596,2);s=drag(s,'stop',3590,3593,1);
 assert.deepEqual(lines(s,'stop'),[[3590,3],[3593,1],[3596,2]]);
 let r=drag(s,'stop',3596,null);assert.deepEqual(lines(r,'stop'),[[3590,5],[3593,1]]);
 r=drag(s,'stop',3590,null);assert.deepEqual(lines(r,'stop'),[[3593,1],[3596,2]]);assert.equal(positionSides(p(r),spec).stop.none,3);
 // Now no line follows the size: new contracts have none, and none is lost.
 r=ok(submitMarketReplayOrder(r,key,{direction:'long',type:'market',quantity:2}));assert.deepEqual(lines(r,'stop'),[[3593,1],[3596,2]]);
 validateMarketExecution(saved(r),r.trades);
 r=drag(r,'stop',3596,null);r=drag(r,'stop',3593,null);assert.equal(p(r).stopPrice,null);assert.equal(p(r).dynamicBracket,undefined);
});
test('a line dropped past the price closes exactly its contracts at market',()=>{
 for(const long of [true,false]){
  const at=n=>long?n:7200-n;
  let s=start(6,long?'long':'short');s=drag(s,'stop',null,at(3590));s=drag(s,'stop',at(3590),at(3596),2);s=drag(s,'target',null,at(3610));s=drag(s,'target',at(3610),at(3620),1);
  const before=saved(s);
  s=drag(s,'stop',at(3596),at(3601));
  assert.equal(p(s).quantity,4);assert.deepEqual(lines(s,'stop'),[[at(3590),4]]);assert.deepEqual(lines(s,'target'),[[at(3610),4]],'the farthest TP contracts went');
  assert.equal(p(s).fills.at(-1).price,3600);assert.equal(validateMarketExecutionTransition(before,[],saved(s),s.trades),true);
  s=drag(s,'target',at(3610),at(3599));assert.equal(p(s),null);assert.equal(s.trades.length,1);
 }
 // The outermost SL dropped past the price keeps the inner one.
 let s=start(3);s=drag(s,'stop',null,3590);s=drag(s,'stop',3590,3598,1);s=drag(s,'stop',3590,3602);
 assert.deepEqual(lines(s,'stop'),[[3598,1]]);assert.equal(p(s).quantity,1);
});
test('a new line on the wrong side is refused, and says which side is right',()=>{
 const s=start();
 assert.match(setMarketExitLine(s,key,{kind:'stop',price:3601}).error,/You are long, so SL goes below/);
 assert.match(setMarketExitLine(start(2,'short'),key,{kind:'target',price:3601}).error,/You are short, so TP goes below/);
 assert.match(setMarketExitLine(s,key,{kind:'stop',price:3590,shown:3}).error,/changed just before/);
});
test('breakeven gathers every SL at the entry, Trail moves a partly covered position',()=>{
 let s=start(4);s=drag(s,'stop',null,3590,1);s=drag(s,'stop',null,3595,1);
 s=ok(trailMarketStops(s,key,p(s).id,20));assert.deepEqual(lines(s,'stop'),[[3592,1],[3597,1]]);
 assert.match(setMarketExitLine(s,key,{kind:'stop',price:3600,all:true}).error,/already passed/);
 s=bar(s,3605,3600);s=ok(setMarketExitLine(s,key,{kind:'stop',price:3600,all:true}));
 assert.deepEqual(lines(s,'stop'),[[3600,4]]);assert.equal(p(s).stopPrice,3600);
 assert.equal(ok(closeMarketReplayPosition(s,key,p(s).id)).trades[0].pnl,200);
});
test('an opposite entry that turns the position around passes the saved-session checks, with its strategy answers',()=>{
 let s=bar(createMultiMarketReplay([{key,instrument:'MGC',intervalSeconds:60}],{multipleOrders:true}),3600);
 const evidence={strategyId:'s',version:1,answers:[],orderId:'replay-1',submittedAt:T0,acknowledged:false};
 s=ok(submitMarketReplayOrder(s,key,{direction:'short',type:'stop_market',quantity:3,price:3598,strategyEvidence:evidence,exits:{stop:{ticks:20},target:{ticks:30}}}));
 s=ok(submitMarketReplayOrder(s,key,{direction:'long',type:'market',quantity:2}));
 const before=saved(s);s=bar(s,3597.5,3597.5,3600,3600);const after=saved(s);
 assert.equal(validateMarketExecutionTransition(before,[],after,s.trades),true);
 assert.deepEqual([p(s).direction,p(s).quantity,p(s).stopPrice,p(s).targetPrice],['short',1,3600,3595]);
 assert.equal(p(s).fills[0].strategyEvidence.orderId,p(s).id);assert.equal(s.trades[0].fills[1].strategyEvidence,undefined);
});

test('a line dropped past the price closes those contracts and refreshes the risk figures, as any close',()=>{
 const {applyLifecycleLine}=require('./multiMarketLifecycle');
 let s=place(start(3),'stop_market',3595,1);
 const context={profile:null,events:[],session:{startingBalance:50000}};
 const r=applyLifecycleLine(s,x=>setMarketExitLine(x,key,{kind:'stop',orderId:line(s,'stop',3595),shown:1,price:3601}),context);
 assert.equal(r.error,undefined);assert.ok(r.risk);assert.equal(p(r.state).quantity,2);
 const rest=place(r.state,'stop_market',3594,2),done=applyLifecycleLine(rest,x=>setMarketExitLine(x,key,{kind:'stop',orderId:line(rest,'stop',3594),shown:2,price:3601}),context);
 assert.equal(p(done.state),null);assert.equal(done.state.trades.length,1);assert.equal(done.state.trades[0].quantity,3);
 assert.match(applyLifecycleLine(s,x=>setMarketExitLine(x,key,{kind:'stop',orderId:'gone',price:3590}),context).error,/changed/);
});

test('the only waiting order of a flat market can change size and stays a valid saved session',()=>{
 let s=bar(createMultiMarketReplay([{key,instrument:'MGC',intervalSeconds:60}],{multipleOrders:true}),3600);
 s=ok(submitMarketReplayOrder(s,key,{direction:'long',type:'limit',quantity:3,price:3595,exits:{stop:{ticks:20}}}));
 const before=saved(s),old=orders(s)[0];
 s=ok(resizeMarketOrder(s,key,old.id,5));
 assert.deepEqual([orders(s).length,orders(s)[0].quantity,orders(s)[0].triggerPrice],[1,5,3595]);assert.notEqual(orders(s)[0].id,old.id);assert.deepEqual(orders(s)[0].exits,old.exits);
 validateMarketExecution(saved(s),s.trades);
 validateMarketExecutionTransition(before,[],saved(s),s.trades);
 assert.ok(resizeMarketOrder(s,key,old.id,2).error);assert.ok(resizeMarketOrder(s,key,orders(s)[0].id,0).error);
 // With a second order Live has no resize either.
 const two=ok(submitMarketReplayOrder(s,key,{direction:'long',type:'limit',quantity:1,price:3590}));
 assert.ok(resizeMarketOrder(two,key,orders(two)[0].id,2).error);
});
