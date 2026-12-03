const test=require('node:test');
const assert=require('node:assert/strict');
const {createMergedReplayCursor}=require('./mergedReplayCursor');
const {createReplayPageLoader}=require('./replayPageLoader');
const {createMultiMarketReplay,advanceMarketFrame,submitMarketReplayOrder,marketBook,multiMarketTotals}=require('./multiMarketReplay');
const start=1700000000;
const iso=t=>new Date(t*1000).toISOString();
function fixture(instrument,step,offsets,hash,basePrice){
 const bars=offsets.map((o,i)=>({timestamp:(start+o)*1000,open:basePrice+i,high:basePrice+i+1,low:basePrice+i-1,close:basePrice+i,volume:1}));
 const pages=[];
 for(let i=0;i<bars.length;i+=2){
  const n=Math.min(2,bars.length-i);
  pages.push({firstIndex:i,count:n,startTime:new Date(bars[i].timestamp).toISOString(),endTime:new Date(bars[i+n-1].timestamp).toISOString()});
 }
 const calls=[],control={failAt:null};
 const request=async url=>{
  const q=new URLSearchParams(url.split('?')[1]);
  if(q.has('replayIndex'))return {ok:true,json:async()=>({replaySource:hash,totalBars:bars.length,pages})};
  const page=pages.find(p=>p.startTime===q.get('start'));
  if(!page)throw Error('Unexpected page.');
  calls.push(page.firstIndex);
  if(control.failAt===page.firstIndex)throw Error('Temporary page failure.');
  return {ok:true,json:async()=>({replaySource:hash,bars:bars.slice(page.firstIndex,page.firstIndex+page.count)})};
 };
 const build=async()=>({key:instrument+'::',instrument,intervalSeconds:step,
  loader:await createReplayPageLoader({instrument,sourceSymbol:'',baseTimeframe:step+'s'},iso(start),iso(start+Math.max(120,offsets.at(-1)+step)),request,undefined,1)});
 return {build,calls,control};
}
async function setup(){
 const a=fixture('MNQ',10,[0,10,20,30,40,50,70,80,90,100],'a'.repeat(64),100);
 const b=fixture('MGC',30,[0,30,60],'b'.repeat(64),200);
 const sources=await Promise.all([a.build(),b.build()]);
 return {a,b,sources,cursor:createMergedReplayCursor(sources)};
}
test('paged merged clock preserves complete ties, gaps, and earliest source end with bounded raw caches',async()=>{
 const {sources,cursor}=await setup();
 let cp=cursor.initial(),state=createMultiMarketReplay(sources);
 const frames=[];
 assert.equal(cursor.firstClock,start+30);assert.equal(cursor.endClock,start+90);
 while(true){
  const f=await cursor.nextFrame(cp);
  if(!f)break;
  frames.push([f.clock-start,f.events.map(e=>e.marketKey)]);
  const result=advanceMarketFrame(state,f.clock,f.events);assert.ok(result.state,result.error);
  state=result.state;cp=f.checkpoint;
 }
 assert.deepEqual(frames,[[10,['MNQ::']],[20,['MNQ::']],[30,['MNQ::','MGC::']],[40,['MNQ::']],[50,['MNQ::']],[60,['MNQ::','MGC::']],[80,['MNQ::']],[90,['MNQ::','MGC::']]]);
 assert.equal(state.clock,cursor.endClock);
 assert.deepEqual(cp.sources.map(s=>s.nextIndex),[8,3]);
 for(const s of sources){assert.equal(s.loader.candles.length,0);assert.ok(s.loader.cacheSize<=1);}
});
test('restore validates exact cursor boundaries and resumes next fills without replaying old frames',async()=>{
 const {a,b,sources,cursor}=await setup();
 let cp=cursor.initial(),state=createMultiMarketReplay(sources);
 for(let i=0;i<3;i++){const f=await cursor.nextFrame(cp);state=advanceMarketFrame(state,f.clock,f.events).state;cp=f.checkpoint;}
 state=submitMarketReplayOrder(state,'MNQ::',{type:'market',direction:'long',quantity:1}).state;
 state=submitMarketReplayOrder(state,'MGC::',{type:'stop_market',direction:'long',quantity:1,price:201}).state;
 const saved=JSON.parse(JSON.stringify(cp)),execution=JSON.parse(JSON.stringify(state));
 const freshSources=await Promise.all([a.build(),b.build()]);
 const fresh=createMergedReplayCursor(freshSources);
 const restored=await fresh.restore(saved);
 for(const mark of restored.marks)assert.deepEqual(mark.bar,marketBook(execution,mark.marketKey).lastBar);
 const direct=await cursor.nextFrame(cp),resumed=await fresh.nextFrame(restored.checkpoint);
 assert.deepEqual(resumed,direct);
 const continuous=advanceMarketFrame(state,direct.clock,direct.events).state;
 const resumedState=advanceMarketFrame(execution,resumed.clock,resumed.events).state;
 assert.deepEqual(resumedState,continuous);
 assert.deepEqual(multiMarketTotals(resumedState,50000),multiMarketTotals(continuous,50000));
 assert.equal(marketBook(resumedState,'MGC::').pendingOrder.id,marketBook(state,'MGC::').pendingOrder.id);
 const skipped=JSON.parse(JSON.stringify(saved));skipped.sources[0].nextIndex=2;
 await assert.rejects(fresh.restore(skipped),/boundary/);
 const hash=JSON.parse(JSON.stringify(saved));hash.sources[1].fingerprint='c'.repeat(64);
 await assert.rejects(fresh.restore(hash),/identity or fingerprint/);
 const future=JSON.parse(JSON.stringify(saved));future.sources[0].lastTimeRevealed+=10;
 await assert.rejects(fresh.restore(future),/unrevealed/);
});
test('failed page leaves the input checkpoint unchanged and the same frame can be retried',async()=>{
 const {a,cursor}=await setup();
 let cp=cursor.initial();
 for(let i=0;i<2;i++)cp=(await cursor.nextFrame(cp)).checkpoint;
 const before=JSON.stringify(cp);
 a.control.failAt=2;
 await assert.rejects(cursor.nextFrame(cp),/Temporary page failure/);
 assert.equal(JSON.stringify(cp),before);
 a.control.failAt=null;
 const f=await cursor.nextFrame(cp);
 assert.equal(f.clock,start+30);assert.deepEqual(f.events.map(e=>e.marketKey),['MNQ::','MGC::']);
 assert.equal(JSON.stringify(cp),before);
});
test('rejects source ambiguity and restores empty cursors without exposing future marks',async()=>{
 const {sources,cursor}=await setup();
 assert.throws(()=>createMergedReplayCursor([sources[0],{...sources[0],key:'other'}]),/ambiguous/);
 const cp=cursor.initial();
 assert.deepEqual((await cursor.restore(cp)).marks,[{marketKey:'MNQ::',bar:null},{marketKey:'MGC::',bar:null}]);
});

test('seek snaps to a verified common frame in gaps and supports backwards cuts without accumulating candles',async()=>{
 const {sources,cursor}=await setup();
 const late=await cursor.seek(start+85);
 assert.equal(late.checkpoint.clock,start+80);
 assert.deepEqual(late.checkpoint.sources.map(s=>s.nextIndex),[7,2]);
 assert.deepEqual(late.marks.map(m=>m.bar.time),[start+70,start+30]);
 const early=await cursor.seek(cursor.firstClock);
 assert.equal(early.checkpoint.clock,start+30);
 assert.deepEqual(early.checkpoint.sources.map(s=>s.nextIndex),[3,1]);
 assert.equal((await cursor.nextFrame(early.checkpoint)).clock,start+40);
 assert.equal((await cursor.seek(cursor.endClock)).checkpoint.clock,cursor.endClock);
 await assert.rejects(cursor.seek(cursor.firstClock-1),/outside/);
 await assert.rejects(cursor.seek(cursor.endClock+1),/outside/);
 for(const s of sources){assert.equal(s.loader.candles.length,0);assert.ok(s.loader.cacheSize<=1);}
});
test('Go to uses the selected source and skips already revealed or unavailable occurrences',async()=>{
 const {cursor}=await setup();
 const first=(await cursor.seek(cursor.firstClock)).checkpoint;
 // The fixture starts at 22:13:20 UTC; the 22:14 opening is raw time
 // start+40, completed at start+50 on MNQ and start+90 on MGC.
 const option={time:'22:14',timeZone:'UTC'};
 assert.equal(await cursor.nextScheduledClock(first,'MNQ::',option),start+50);
 assert.equal(await cursor.nextScheduledClock(first,'MGC::',option),start+90);
 assert.equal(await cursor.nextScheduledClock((await cursor.seek(start+50)).checkpoint,'MNQ::',option),null);
 assert.equal(await cursor.nextScheduledClock(first,'MNQ::',{time:'23:00',timeZone:'UTC'}),null);
});

test('candle stepping follows the selected chart bucket rather than the finest merged frame',async()=>{
 const {cursor}=await setup();
 const bucket=t=>Math.floor((t-start)/30)*30+start;
 const cp=(await cursor.seek(start+60)).checkpoint;
 // The current MNQ display candle contains raw starts 30, 40, 50.
 // Previous removes all three from that chart, and leaves MGC at its exact cut.
 const previous=await cursor.displayedStepClock(cp,'MNQ::','previous',bucket);
 const cut=(await cursor.seek(previous)).checkpoint;
 assert.equal(cut.clock,start+30);
 assert.deepEqual(cut.sources.map(s=>s.nextIndex),[3,1]);
 assert.equal(await cursor.displayedStepClock(cut,'MNQ::','next',bucket),start+40);
 // The next bucket begins after a gap: there is no raw start at 60.
 assert.equal(await cursor.displayedStepClock(cp,'MNQ::','next',bucket),start+80);
 // A different market at the same clock has a different reveal boundary.
 assert.equal(await cursor.displayedStepClock(cp,'MGC::','next',bucket),start+90);
 assert.equal(await cursor.displayedStepClock(cut,'MNQ::','previous',bucket),cursor.firstClock);
 assert.equal(await cursor.displayedStepClock((await cursor.seek(start+80)).checkpoint,'MNQ::','next',bucket),cursor.endClock);
});

test('Previous uses the selected market completion before a gap, not another market frame',async()=>{
 const a=fixture('MNQ',10,[0,10,20,30,40,50,60,70,80,90,100,110],'a'.repeat(64),100);
 const b=fixture('MGC',30,[0,30,90],'b'.repeat(64),200);
 const sources=await Promise.all([a.build(),b.build()]),cursor=createMergedReplayCursor(sources);
 const bucket=t=>t;
 const latest=(await cursor.seek(start+120)).checkpoint;
 const target=await cursor.displayedStepClock(latest,'MGC::','previous',bucket);
 assert.equal(target,start+60);
 const restored=await cursor.seek(target);
 assert.equal(restored.checkpoint.clock,start+60);
 const selected=restored.checkpoint.sources.find(s=>s.key==='MGC::');
 assert.equal(selected.lastTimeRevealed+selected.intervalSeconds,restored.checkpoint.clock);
 assert.equal(await cursor.displayedStepClock(restored.checkpoint,'MGC::','next',bucket),start+120);
 const first=(await cursor.seek(start+30)).checkpoint;
 assert.equal(await cursor.displayedStepClock(first,'MGC::','previous',bucket),first.clock);
});

test('tradeable snapping aligns mixed intervals, preserves direction, and refuses terminal frames',async()=>{
 const {cursor}=await setup();
 assert.equal(await cursor.nearbyTradeableClock('MGC::',start+40,{forwardOnly:true}),start+60);
 assert.equal(await cursor.nearbyTradeableClock('MGC::',start+40),start+30);
 assert.equal(await cursor.nearbyTradeableClock('MGC::',start+45),start+60);
 assert.equal(await cursor.nearbyTradeableClock('MGC::',start+60),start+60);
 assert.equal(await cursor.nearbyTradeableClock('MGC::',start+80,{forwardOnly:true}),null);
 assert.equal(await cursor.nearbyTradeableClock('MGC::',cursor.endClock,{forwardOnly:true}),null);
 const cp=(await cursor.seek(await cursor.nearbyTradeableClock('MGC::',start+40,{forwardOnly:true}))).checkpoint;
 assert.equal(cp.sources[1].lastTimeRevealed+cp.sources[1].intervalSeconds,cp.clock);
 assert.ok(!(await cursor.endedMarkets(cp)).includes('MGC::'));
});
test('automatic snapping does not skip a trading gap, even if another market continues',async()=>{
 const offsets=Array.from({length:42},(_,i)=>i*10);
 const a=fixture('MNQ',10,offsets,'a'.repeat(64),100);
 const b=fixture('MGC',30,[0,30,300,330,360,390],'b'.repeat(64),200);
 const cursor=createMergedReplayCursor(await Promise.all([a.build(),b.build()]));
 assert.equal(await cursor.nearbyTradeableClock('MGC::',start+100),null);
 assert.equal(await cursor.nearbyTradeableClock('MGC::',start+100,{forwardOnly:true}),null);
 assert.equal(await cursor.nearbyTradeableClock('MGC::',start+305,{forwardOnly:true}),start+330);
});
