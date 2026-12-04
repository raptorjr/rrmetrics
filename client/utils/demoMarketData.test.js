const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createDemoMarket,startDemoSession}=require('./demoMarketData');
const {createPaperSession,submitPaperOrder,advancePaperTrade}=require('./paperExecution');
const time=Date.parse('2026-12-02T12:00:00Z');
test('offline demo history is synthetic, tick-aligned and separate from any provider contract',()=>{
 const demo=createDemoMarket('MGC',time,()=>.9);
 const history=demo.snapshot();
 assert.equal(history.source,'demo');
 assert.equal(history.contract.id,'RR-DEMO:MGC');
 assert.equal(history.bars.length,1440);
 assert.equal(history.bars.at(-1).time,time/1000-60);
 for(const b of history.bars){
  assert.ok(b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close));
  for(const p of [b.open,b.high,b.low,b.close])assert.ok(Math.abs(p/.1-Math.round(p/.1))<1e-6);
 }
 assert.throws(()=>createDemoMarket('bad',time),/Unsupported/);
 const first=demo.step(time),next=demo.step(time+60000);
 assert.equal(first.contractId,'RR-DEMO:MGC');
 assert.equal(demo.snapshot().bars.at(-1).time,(time+60000)/1000);
 assert.equal(demo.snapshot().bars.at(-1).close,next.price);
 assert.equal(demo.snapshot().tradeCount,2);
});
test('offline demo runs the same paper execution engine with no external transport',()=>{
 const demo=createDemoMarket('MNQ',time,()=>.9);
 const a=demo.step(time),b=demo.step(time+250);
 let state=createPaperSession(a.contractId,{tickSize:.25,pointValue:2,decimals:2});
 state=submitPaperOrder(state,{direction:'long',type:'market',quantity:1},a,time+1).state;
 assert.equal(advancePaperTrade(state,{...b,contractId:'CON.REAL'},b.receivedAt),state);
 state=advancePaperTrade(state,b,b.receivedAt);
 assert.equal(state.position.entryPrice,b.price);
 assert.equal(state.position.quantity,1);
});
test('demo stream starts without credentials and stops immediately on abort',async()=>{
 const controller=new AbortController(),statuses=[],ticks=[],updates=[];
 let clock=time;
 const session=startDemoSession({symbol:'ES',signal:controller.signal,onStatus:s=>statuses.push(s),onTrade:t=>ticks.push(t),onData:d=>updates.push(d),now:()=>clock+=250,random:()=>.5,intervalMs:10});
 try{
  assert.deepEqual(statuses,['Connected']);
  assert.equal(updates[0].source,'demo');
  assert.equal(ticks.length,1);
  await new Promise(r=>setTimeout(r,35));
  assert.ok(ticks.length>=2);
  controller.abort();
  const count=ticks.length;
  await new Promise(r=>setTimeout(r,30));
  assert.equal(ticks.length,count);
 }finally{controller.abort();session.close();}
});
test('Live workspace defaults to offline demo and provider authentication is explicitly gated',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/pages/LiveChartWorkspace.jsx'),'utf8');
 assert.match(source,/\[method,setMethod\]=useState\('demo'\)/);
 assert.match(source,/if\(demo\)\{await accountSelection\.current\.attach\(createDemoAccountReader\(Date\.now,symbols\),'Demo \(offline\)'\);if\(session\.current!==controller\)return;demoFeed\.current=startDemoSession\(callbacks\);\}\s*else await startMarketSession/);
 assert.match(source,/if\(method!=='stored'\|\|!secure\|\|unlockRef\.current\|\|session\.current\)return/);
 assert.match(source,/value=\{method\} disabled=\{!!paper\.state\}/);
});

test('offline multi-market demo routes independent bars and ticks without provider connections',async()=>{
 const controller=new AbortController(),updates={},ticks=[];let clock=time;
 const session=startDemoSession({symbol:'MNQ',additionalSymbols:['MGC','ES'],signal:controller.signal,onStatus:()=>{},onData:d=>updates[d.symbol]=d,onTrade:(t,root)=>ticks.push([t.contractId,root]),now:()=>clock+=250,random:()=>.5,intervalMs:10});
 try{
  assert.deepEqual(Object.keys(updates),['MNQ','MGC','ES']);
  assert.deepEqual(ticks,[['RR-DEMO:MNQ','MNQ'],['RR-DEMO:MGC','MGC'],['RR-DEMO:ES','ES']]);
  assert.notEqual(updates.MNQ.bars,updates.MGC.bars);
  assert.equal(updates.MGC.status,'Connected');
  await new Promise(r=>setTimeout(r,35));assert.ok(ticks.length>=6);
  controller.abort();const count=ticks.length;await new Promise(r=>setTimeout(r,30));assert.equal(ticks.length,count);
 }finally{controller.abort();session.close();}
});

test('manual Demo feed holds all prices and applies requested steps on the next real synthetic tick only',async()=>{
 const controller=new AbortController(),updates={},ticks=[];let clock=time;
 const session=startDemoSession({symbol:'ES',additionalSymbols:['MGC'],signal:controller.signal,onStatus:()=>{},onData:d=>updates[d.symbol]=d,onTrade:(t,root)=>ticks.push([root,t]),now:()=>clock+=250,random:()=>.9,intervalMs:10});
 try{
  session.setManual(true);const es=updates.ES.quote.price,gold=updates.MGC.quote.price,count=ticks.length;
  assert.ok(session.move('ES',4));assert.equal(session.move('NQ',4),false);
  assert.equal(updates.ES.quote.price,es);
  await new Promise(r=>setTimeout(r,45));
  assert.equal(updates.ES.quote.price,es+1);assert.equal(updates.MGC.quote.price,gold);
  assert.ok(ticks.length>count);
 }finally{controller.abort();session.close();}
});
