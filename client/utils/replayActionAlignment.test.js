const {test}=require('node:test');
const assert=require('node:assert/strict');
const {prepareReplayAction,hasCurrentActionMark,hasShortActionGap,sameActionBook}=require('./replayActionAlignment');
const {createMergedReplayCursor}=require('./mergedReplayCursor');
const {createMultiMarketReplay,marketBook,changeMarketProtection,moveMarketReplayOrder}=require('./multiMarketReplay');
const {advanceLifecycleFrame,submitLifecycleOrder}=require('./multiMarketLifecycle');
const {RULES,riskNotice}=require('./personalRisk');
const t=1794271300,a='GC::',b='NQ::',session={startingBalance:100000};
function source(instrument,offsets,prices){
 const bars=offsets.map((n,i)=>({time:t+n,open:prices[i],high:prices[i],low:prices[i],close:prices[i]}));
 return {key:instrument+'::',instrument,intervalSeconds:10,loader:{fingerprint:(instrument==='GC'?'a':'b').repeat(64),totalBars:bars.length,firstTime:bars[0].time,lastTime:bars.at(-1).time,readPageAt:async i=>({firstIndex:i,bars:[bars[i]]})}};
}
const ctx=m=>({profile:m.profile,session,events:m.risk?.events??[],overridePending:m.overridePending});
async function fixture({gap=20,price=4135.4,profile=null,nqPrice=28000}={}){
 const sources=[source('GC',[-20,-10,0,gap,gap+10,gap+20],[4133.4,4133.4,4134.3,price,4150,4140]),source('NQ',[-20,-10,0,10,20,30,40,50,60,70],[28000,28000,28000,28000,nqPrice,28000,28000,28000,28000,28000])];
 const merged=createMergedReplayCursor(sources);
 let m={loaded:{merged},state:createMultiMarketReplay(sources,{multipleOrders:true}),cursor:merged.initial(),profile,overridePending:false};
 async function step(){
  const r=await advanceLifecycleFrame(merged,m.state,m.cursor,ctx(m));assert.equal(r.error,undefined);
  m={...m,state:r.state,cursor:r.cursor,risk:r.risk,endedMarkets:r.endedMarkets};return m;
 }
 await step();
 m={...m,state:(await submitLifecycleOrder(merged,m.state,m.cursor,a,{type:'market',direction:'long',quantity:3},ctx(m))).state};
 return {read:()=>m,write:v=>{m=v;},step,merged};
}
async function atGap(f){while(f.read().state.clock<t+20)await f.step();return f.read();}
async function prepare(f,{playing=true,valid=()=>true,onAlignment=()=>{},onStep=()=>{},waitForCharts=async()=>{}}={}){
 return prepareReplayAction(f.read(),a,{playing,valid,readModel:f.read,canAct:m=>hasCurrentActionMark(m.state,marketBook(m.state,a))&&!m.endedMarkets.includes(a),onAlignment,waitForCharts,advance:async(m,target)=>{
  while(f.read().state.clock<target){await f.step();onStep(f.read());}
  return true;
 }});
}
test('logged GC reduction: missing 10-second candle aligns to next verified mark, then queues exact requested limit',async()=>{
 const f=await fixture();const initial=await atGap(f);
 const old=marketBook(initial.state,a);assert.equal(initial.state.clock,t+20);assert.equal(old.lastBar.time,t);assert.equal(hasShortActionGap(initial.state,old),true);
 assert.match((await submitLifecycleOrder(f.merged,initial.state,initial.cursor,a,{type:'limit',direction:'short',quantity:1,price:4149.8},ctx(initial))).error,/No current completed/);
 const cuts=[];const m=await prepare(f,{onAlignment:e=>cuts.push(e)});
 assert.deepEqual(cuts,[{from:t+20,target:t+30}]);assert.equal(m.state.clock,t+30);
 assert.equal(marketBook(m.state,a).position.quantity,3);
 const r=await submitLifecycleOrder(f.merged,m.state,m.cursor,a,{type:'limit',direction:'short',quantity:1,price:4149.8},ctx(m));
 assert.equal(r.error,undefined);assert.equal(r.order.intent,'reduce');assert.equal(r.order.quantity,1);assert.equal(r.order.triggerPrice,4149.8);
 assert.equal(r.order.positionId,old.position.id);assert.equal(r.state.trades.length,0);
 f.write({...m,state:r.state,risk:r.risk});const next=await f.step();
 assert.equal(marketBook(next.state,a).position.quantity,2);assert.equal(marketBook(next.state,a).pendingOrders.length,0);
});
test('protection and pending-order drag use the new mark without changing the original execution position',async()=>{
 const f=await fixture();let m=f.read();
 const id=marketBook(m.state,a).position.id;
 const r=await submitLifecycleOrder(f.merged,m.state,m.cursor,a,{type:'limit',direction:'short',quantity:1,price:4160},ctx(m));
 f.write({...m,state:r.state,risk:r.risk});await atGap(f);
 m=await prepare(f);
 const protect=changeMarketProtection(m.state,a,id,{stopPrice:4130,targetPrice:4165});
 assert.equal(protect.error,undefined);
 const moved=moveMarketReplayOrder(protect.state,a,r.order.id,4149.8);
 assert.equal(moved.error,undefined);assert.equal(marketBook(moved.state,a).position.stopPrice,4130);
 assert.equal(marketBook(moved.state,a).pendingOrders[0].triggerPrice,4149.8);
});
test('long gaps and paused stale marks do not advance or execute an action',async()=>{
 const f=await fixture({gap:40});const initial=await atGap(f);
 await assert.rejects(prepare(f),/No nearby completed candle/);assert.equal(f.read(),initial);
 const g=await fixture();const before=await atGap(g);
 await assert.rejects(prepare(g,{playing:false}),/Wait for a current/);assert.equal(g.read(),before);
});
test('an intervening protective exit prevents a reduction from being reinterpreted as a new short',async()=>{
 const f=await fixture({price:4129});const m=f.read(),p=marketBook(m.state,a).position;
 f.write({...m,state:changeMarketProtection(m.state,a,p.id,{stopPrice:4130}).state});
 await atGap(f);await assert.rejects(prepare(f),/Order or position changed/);
 assert.equal(marketBook(f.read().state,a).position,null);assert.equal(f.read().state.trades.length,1);
});
test('newly revealed market price is used for validation, not the old menu quote',async()=>{
 const f=await fixture({price:4150});await atGap(f);const m=await prepare(f);
 const r=await submitLifecycleOrder(f.merged,m.state,m.cursor,a,{type:'limit',direction:'short',quantity:1,price:4149.8},ctx(m));
 assert.ok(r.error);assert.equal(marketBook(m.state,a).position.quantity,3);
});
test('navigation or risk pause invalidates a deferred action and fresh marks do not advance',async()=>{
 const f=await fixture();const fresh=f.read();assert.equal(await prepare(f),fresh);
 await atGap(f);let valid=true;
 await assert.rejects(prepare(f,{valid:()=>valid,onStep:()=>{valid=false;}}),/context changed/);
 assert.equal(marketBook(f.read().state,a).position.quantity,3);
 const g=await fixture();await atGap(g);let cancelled=false;
 await assert.rejects(prepare(g,{valid:()=>!cancelled,waitForCharts:async()=>{cancelled=true;}}),/synchronized charts/);
});
