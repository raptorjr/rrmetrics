const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMergedReplayCursor}=require('./mergedReplayCursor');
const {createMultiMarketReplay,marketBook,changeMarketProtection}=require('./multiMarketReplay');
const {advanceLifecycleFrame,submitLifecycleOrder}=require('./multiMarketLifecycle');
const {advancePlaybackBatch}=require('./replayPlaybackBatch');
const {RULES}=require('./personalRisk');
const t=Date.parse('2026-01-05T15:00:00Z')/1000;
const session={startingBalance:10000};
const a='MNQ::',b='MGC::';
function source(instrument,prices,interval=10){
 const bars=prices.map((p,i)=>({time:t+i*interval,open:p,high:p,low:p,close:p}));
 return {key:instrument+'::',instrument,intervalSeconds:interval,loader:{
  fingerprint:(instrument==='MNQ'?'a':'b').repeat(64),totalBars:bars.length,firstTime:bars[0].time,lastTime:bars.at(-1).time,
  readPageAt:async i=>({firstIndex:i,bars:[bars[i]]})}};
}
async function fixture(profile=null){
 const sources=[source('MNQ',[100,99,98,101,103,105]),source('MGC',[200,196,195,199,201,202])];
 const merged=createMergedReplayCursor(sources);
 const r=await advanceLifecycleFrame(merged,createMultiMarketReplay(sources,{multipleOrders:true}),merged.initial(),{profile,session,events:[]});
 return {loaded:{merged},state:r.state,cursor:r.cursor,risk:r.risk,endedMarkets:r.endedMarkets,profile,overridePending:false};
}
const ctx=m=>({profile:m.profile,session,events:m.risk.events,overridePending:m.overridePending});
const submit=async(m,key,draft)=>(await submitLifecycleOrder(m.loaded.merged,m.state,m.cursor,key,draft,ctx(m))).state;
const unlimited={now:()=>0,maxWorkMs:Infinity};
test('batches all affordable chronological frames, exactly matching sequential execution',async()=>{
 const initial=await fixture();
 initial.state=await submit(initial,a,{type:'limit',direction:'long',quantity:1,price:99});
 initial.state=await submit(initial,a,{type:'limit',direction:'long',quantity:1,price:98});
 let m=initial;
 for(let i=0;i<3;i++){
  const r=await advanceLifecycleFrame(m.loaded.merged,m.state,m.cursor,ctx(m));
  m={...m,state:r.state,cursor:r.cursor,risk:r.risk,endedMarkets:r.endedMarkets};
 }
 const observations=[];
 const batch=await advancePlaybackBatch(initial,35,session,{...unlimited,onFrame:(before,after)=>observations.push([before.clock,after.clock])});
 assert.equal(batch.frames,3);assert.equal(batch.cost,30);assert.equal(batch.waiting,true);
 assert.deepEqual(batch.model,m);assert.equal(observations.length,3);
 assert.equal(marketBook(batch.model.state,a).position.quantity,2);
 assert.equal(marketBook(initial.state,a).position,null);
});
test('stops at the exact risk-triggering frame, preserving evidence and cancelling new exposure',async()=>{
 const profile={id:'p',version:1,rules:Object.fromEntries(RULES.map(([id])=>[id,{mode:id==='dailyLoss'?'lock':'off',value:30,unit:'usd'}]))};
 const m=await fixture(profile);
 m.state=await submit(m,b,{type:'market',direction:'long',quantity:1});
 m.state=changeMarketProtection(m.state,b,marketBook(m.state,b).position.id,{stopPrice:197}).state;
 m.state=await submit(m,a,{type:'limit',direction:'long',quantity:1,price:99});
 const r=await advancePlaybackBatch(m,100,session,unlimited);
 assert.equal(r.frames,1);assert.equal(r.cost,10);assert.equal(r.notice.pause,true);
 assert.equal(r.model.risk.events.length,1);assert.equal(r.model.state.trades[0].pnl,-30);
 assert.equal(marketBook(r.model.state,a).pendingOrders.length,0);
 assert.equal(marketBook(r.model.state,a).position,null);
});
test('honors pause, work and frame limits, and retains successful prefix on failure',async()=>{
 const m=await fixture();
 let allowed=true;
 const stopped=await advancePlaybackBatch(m,100,session,{...unlimited,canContinue:()=>allowed,onFrame:()=>{allowed=false;}});
 assert.equal(stopped.frames,1);assert.equal(stopped.cost,10);
 const limited=await advancePlaybackBatch(m,100,session,{...unlimited,maxFrames:2});
 assert.equal(limited.frames,2);
 let elapsed=0;
 const timed=await advancePlaybackBatch(m,100,session,{now:()=>elapsed,maxWorkMs:8,onFrame:()=>{elapsed=9;}});
 assert.equal(timed.frames,1);assert.equal(timed.timeLimited,true);
 const merged=m.loaded.merged;let reads=0;
 const failing={...m,loaded:{merged:{...merged,nextFrame:async cursor=>{if(++reads===2)throw Error('test page failure');return merged.nextFrame(cursor);}}}};
 const failure=await advancePlaybackBatch(failing,100,session,unlimited);
 assert.equal(failure.frames,1);assert.equal(failure.error,'test page failure');assert.equal(failure.fatal,true);
 assert.equal(failure.model.state.clock,m.state.clock+10);
});
test('budget and pause gate reuse the one verified frame and do not read terminal state when blocked',async()=>{
 const m=await fixture(),original=m.loaded.merged;
 let lookups=0,terminal=0;
 const merged={...original,nextFrame:async cursor=>{lookups++;return original.nextFrame(cursor);},endedMarkets:async cursor=>{terminal++;return original.endedMarkets(cursor);}};
 const waiting=await advanceLifecycleFrame(merged,m.state,m.cursor,ctx(m),{budget:9,canAdvance:()=>true});
 assert.deepEqual(waiting,{waiting:true});assert.equal(lookups,1);assert.equal(terminal,0);
 const paused=await advanceLifecycleFrame(merged,m.state,m.cursor,ctx(m),{budget:10,canAdvance:()=>false});
 assert.deepEqual(paused,{waiting:true});assert.equal(lookups,2);assert.equal(terminal,0);
 const advanced=await advanceLifecycleFrame(merged,m.state,m.cursor,ctx(m),{budget:10,canAdvance:()=>true});
 assert.equal(advanced.cost,10);assert.equal(lookups,3);assert.equal(terminal,1);
});
test('stops at final period and settles positions even with a larger budget',async()=>{
 const m=await fixture();
 m.state=await submit(m,a,{type:'market',direction:'long',quantity:1});
 const r=await advancePlaybackBatch(m,1000,session,unlimited);
 assert.equal(r.finished,true);assert.equal(r.frames,5);
 assert.equal(r.model.state.clock,m.loaded.merged.endClock);
 assert.equal(marketBook(r.model.state,a).position,null);
 assert.equal(r.model.state.trades[0].reason,'End of period');
});
test('afterFrame runs on every replayed frame, so Trail follows each completed close',async()=>{
 const {trailMarketStops}=require('./multiMarketReplay');
 const {createTrail}=require('./trailingStop');
 const initial=await fixture();
 initial.state=await submit(initial,a,{type:'market',direction:'long',quantity:1});
 const id=marketBook(initial.state,a).position.id;
 initial.state=changeMarketProtection(initial.state,a,id,{stopPrice:95}).state;
 const trail=createTrail({direction:'long',tickSize:.25});trail.start(100);
 const seen=[];
 const afterFrame=state=>{const book=marketBook(state,a);const n=trail.due(book.lastBar.close);if(!n)return null;const r=trailMarketStops(state,a,id,n);if(r.error||r.skip)return null;trail.done(n);seen.push(marketBook(r.state,a).position.stopPrice);return r.state;};
 const batch=await advancePlaybackBatch(initial,1000,session,{...unlimited,afterFrame});
 // Closes after the entry: 99, 98, 101, 103, then 105 ends the session and
 // closes the position. Never back; +1 per point gained, at each frame.
 assert.deepEqual(seen,[96,98]);
 assert.equal(batch.finished,true);
});
