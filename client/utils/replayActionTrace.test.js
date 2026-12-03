const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createReplayActionTrace,chartPayloadFacts,bookFacts,traceExecutionChanges}=require('./replayActionTrace');
test('rolling trace is bounded, ordered, immutable and copying does not clear it',()=>{
 let time=0;const trace=createReplayActionTrace({clock:()=>time,limit:3,maxChars:2000});
 const details={price:100};
 trace.record('first',details);details.price=200;
 assert.equal(trace.report().events[0].details.price,100);
 for(let i=0;i<5;i++){time+=10;trace.record('gesture',{i});}
 const result=trace.report();
 assert.equal(result.retained,3);assert.equal(result.dropped,3);
 assert.deepEqual(result.events.map(e=>e.seq),[4,5,6]);
 assert.deepEqual(trace.report(),result);
 trace.record('too large',{data:'a'.repeat(10000)});
 assert.equal(trace.report().events.at(-1).details.truncated,true);
});
test('native payload distinguishes missing, null and explicitly undefined protective levels',()=>{
 assert.deepEqual(chartPayloadFacts({positionId:'replay-1',stopLoss:null,takeProfit:undefined,secret:'never'}),{positionId:'replay-1',stopLoss:null,takeProfit:'[undefined]'});
 assert.deepEqual(chartPayloadFacts({positionId:'replay-1',stopLoss:100}),{positionId:'replay-1',stopLoss:100});
});
test('execution trace logs changed books and closed trades, not routine price changes or entire fill histories',()=>{
 const trace=createReplayActionTrace({clock:()=>0});
 const book={key:'MNQ::',instrument:'MNQ',intervalSeconds:10,pendingOrders:[],position:null,lastBar:{time:10,close:100}};
 const initial={clock:20,books:[book],trades:[]};
 const price={...initial,clock:30,books:[{...book,lastBar:{time:20,close:101}}]};
 traceExecutionChanges(trace,initial,price);
 assert.equal(trace.report().retained,0);
 const next={...price,books:[{...price.books[0],pendingOrders:[{id:'replay-1',type:'limit',triggerPrice:99,strategyEvidence:{secret:'no'}}]}]};
 traceExecutionChanges(trace,price,next);
 assert.equal(trace.report().retained,1);
 assert.equal(trace.report().events[0].details.after.orders[0].triggerPrice,99);
 assert.doesNotMatch(JSON.stringify(trace.report()),/secret|strategyEvidence/);
 const full={...book,pendingOrders:Array.from({length:100},(_,i)=>({id:'replay-'+i}))};
 assert.equal(bookFacts(full).orderCount,100);assert.equal(bookFacts(full).omittedOrders,84);
});


test('native trading snapshot captures visible line state and draft flags without arbitrary chart data',()=>{
 const {nativeChartFacts,briefError}=require('./replayActionTrace');
 const chart={
  getOrders:()=>[{id:'replay-1',price:99,side:'buy',quantity:1,extra:{token:'secret'}}],
  getPositions:()=>[{id:'replay-2',entryPrice:100,stopLoss:98,takeProfit:undefined}],
  isTradingVisible:()=>true,isTradingLocked:()=>false,isOrderDraftActive:()=>true,isBracketActive:()=>false
 };
 const facts=nativeChartFacts(chart);
 assert.equal(facts.orderDraft,true);assert.equal(facts.locked,false);assert.equal(facts.orders[0].price,99);
 assert.equal(facts.positions[0].takeProfit,'[undefined]');assert.doesNotMatch(JSON.stringify(facts),/token|secret|extra/);
 assert.deepEqual(nativeChartFacts({}),{unavailable:true});
 assert.equal(briefError('Failed https://example.test?token=abc\nstack'),'Failed [url]');
});
test('recorder drops invalid and oversized records without throwing or retaining arbitrary mutable objects',()=>{
 const trace=createReplayActionTrace({clock:()=>0,maxChars:200});
 const circular={};circular.self=circular;
 assert.doesNotThrow(()=>trace.record('bad',circular));
 for(let i=0;i<10;i++)trace.record('attempt',{i,reason:'x'.repeat(50)});
 const report=trace.report();
 assert.ok(report.dropped>0);assert.ok(report.retained<=2);
 assert.equal(report.events.at(-1).details.i,9);
});
