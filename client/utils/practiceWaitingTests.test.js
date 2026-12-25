// The phone's waiting-entry tests, against a TopstepX with a moving market.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createIndependentOrderTests}=require('./practiceIndependentOrders');
const {createPracticeCloseAll}=require('./practiceCloseAll');
const {WAITING_TESTS}=require('./practiceWaitingTests');
const {topstep,contractId,tick}=require('./testing/fakeTopstep');
const all=WAITING_TESTS.map(t=>t.id);
// Quiet ticks up and down, so orders fill and stops 60 ticks away do not.
const market=seed=>()=>{seed=(seed*1103515245+12345)&0x7fffffff;return (seed>>8)%5-2;};
const start=(options={},extra={})=>{
 const t=topstep({walk:market(7),...options}),run=createIndependentOrderTests({io:t.io,closeAll:createPracticeCloseAll({io:t.io,delay:t.delay,clock:t.clock}),contractId,tickSize:tick,mark:t.mark,delay:t.delay,clock:t.clock,tests:all,...extra});
 return {t,run};
};
test('all six pass both ways round in many markets and always end flat',async()=>{
 for(const side of ['buy','sell'])for(let seed=1;seed<=12;seed++){
  const {t,run}=start({walk:market(seed*977)},{side}),r=await run.run();
  // A market that runs away may stop a test early; it may never call it wrong.
  assert.ok(!r.tests.some(x=>x.status==='failed'),JSON.stringify(r.tests.filter(x=>x.status==='failed').map(x=>[side,seed,x.id,x.conclusion])));
  assert.equal(r.tests.length,6);assert.ok(r.tests.filter(x=>x.status==='answered').length>=5,JSON.stringify([side,seed,...r.tests.map(x=>x.reason)]));
  assert.equal(t.orders().length,0);assert.equal(t.size(),0);
  assert.ok(!/"(orderId|accountId|customTag|tag)"/.test(JSON.stringify(r)));
 }
});
test('a turned position without its own bracket is called wrong, and only that test',async()=>{
 const {t,run}=start({turnBracket:false},{tests:['wait-limit','wait-turn']}),r=await run.run();
 assert.equal(r.status,'failed');assert.deepEqual(r.tests.map(x=>x.status),['answered','failed'],JSON.stringify(r.tests.map(x=>x.conclusion??x.reason)));
 assert.match(r.tests[1].conclusion,/Turned around: TopstepX added an SL and a TP \(was: no SL, no TP\)/);assert.match(r.message,/1 of 2 tests did not go as intended/);assert.equal(t.orders().length,0);
});
test('a bracket without a TP and a refused move are seen',async()=>{
 const a=await start({target:false},{tests:['wait-limit']}).run.run();assert.equal(a.tests[0].status,'failed');assert.match(a.tests[0].conclusion,/TP at 90 ticks \(was: none\)/);
 const b=await start({answer:{'Order/modify':'refuse'}},{tests:['wait-late']}).run.run();assert.notEqual(b.tests[0].status,'answered');
});
test('a market that never comes stops the test, flat, and it can be run again',async()=>{
 const {t,run}=start({walk:()=>0},{tests:['wait-limit']}),r=await run.run();
 assert.equal(r.status,'finished');assert.match(r.tests[0].reason,/did not reach the order in time/);assert.equal(t.orders().length,0);
});
test('stopping while an order waits cancels it and sends no other order',async()=>{
 const {t,run}=start({walk:()=>0},{tests:all,onProgress:p=>{if(/limit waiting/.test(p.message))run.stop();}}),r=await run.run();
 assert.equal(r.status,'stopped');assert.equal(t.routes().filter(x=>x==='Order/place').length,1);assert.equal(t.orders().length,0);assert.equal(t.size(),0);
});
