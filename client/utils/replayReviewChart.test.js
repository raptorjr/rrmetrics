const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reviewDecisions,reviewReveal,loadReviewSource,readReviewWindow,reviewQueue}=require('./replayReviewChart');
const {aggregateCandles}=require('./historicalReplay');
const {priceMaskOffset}=require('./replayPracticeMask');
const start=Date.parse('2026-01-05T15:00:00Z')/1000;
const fingerprint='a'.repeat(64);
const bar=(time,i)=>({time,open:100+i,high:101+i,low:99+i,close:100+i,volume:1});
const base=Array.from({length:12},(_,i)=>bar(start+i*10,i));
const fills=[
 {time:start+20,kind:'entry',direction:'long',price:102,quantity:1,strategyEvidence:{submittedAt:start+10}},
 {time:start+30,kind:'entry',direction:'long',price:103,quantity:1,strategyEvidence:{submittedAt:start+30}},
 {time:start+30,kind:'exit',direction:'short',price:104,quantity:1},
 {time:start+50,kind:'exit',direction:'short',price:105,quantity:1}
];
const trade={id:'trade-1',entryTime:start+20,exitTime:start+50,fills};
const checkpoint={marketKey:'MNQ::',timeframe:'10s',fingerprint,index:8,barCount:12,time:start+80};
const session={id:'session-1',startTime:new Date(start*1000).toISOString(),endTime:new Date((start+110)*1000).toISOString(),checkpoint};
const steps=reviewDecisions(trade);
test('review follows recorded submission, scale-in, management, partial exit and final exit',()=>{
 assert.deepEqual(steps.map(s=>s.label),['Entry','Entry fill','Scale-in 1','Management','Reduction 1','Exit','Full trade']);
 const entry=reviewReveal(trade,steps[0],checkpoint);
 assert.equal(entry.through,start+20);assert.deepEqual(entry.fills,[]);
 const entryFill=reviewReveal(trade,steps[1],checkpoint);
 assert.equal(steps[1].isExecution,true);assert.equal(entryFill.through,start+30);assert.deepEqual(entryFill.fills,[fills[0]]);
 const add=reviewReveal(trade,steps[2],checkpoint);
 assert.equal(add.through,start+40);assert.deepEqual(add.fills,fills.slice(0,2));
 const reduction=reviewReveal(trade,steps[4],checkpoint);
 assert.deepEqual(reduction.fills,fills.slice(0,3));
 assert.deepEqual(reviewReveal(trade,steps[3],checkpoint,{managementTime:start+20}).fills,[fills[0]]);
 assert.deepEqual(reviewReveal(trade,steps[5],checkpoint).fills,fills);
 assert.equal(reviewReveal(trade,steps[6],checkpoint,{after:true}).through,start+90);
 assert.equal(reviewReveal(trade,steps[6],checkpoint).through,start+60);
 const noEvidence={...trade,fills:[{...fills[0],strategyEvidence:undefined},...fills.slice(1)]};
 assert.equal(reviewDecisions(noEvidence)[0].time,start+20);
 assert.equal(reviewDecisions(noEvidence)[0].hasSubmission,false);
});
test('review window only passes fully revealed raw bars to the chart, including a partial higher-timeframe candle',async()=>{
 const reveal=reviewReveal(trade,steps[2],checkpoint);
 const source={baseInterval:10,baseTimeframe:'10s',base:base.map((b,i)=>i===4?{...b,high:999}:b)};
 const result=await readReviewWindow(source,session,trade,reveal);
 assert.equal(result.bars.length,4);assert.equal(result.bars.at(-1).time,(start+30)*1000);
 assert.equal(result.history[0].executions.length,2);
 const aggregated=aggregateCandles(result.bars.map(b=>({...b,time:b.time/1000})),'1m');
 assert.equal(aggregated.length,1);assert.equal(aggregated[0].high,104);
 assert.equal(aggregated[0].close,103);
});
test('review source checks the original saved fingerprint and applies only the practice price mask',async()=>{
 const raw=base.map(b=>({...b,timestamp:b.time*1000}));
 const request=async url=>({ok:true,json:async()=>url.includes('datasets')?{datasets:[{instrument:'MNQ',source_symbol:'',data_kind:'ohlcv',timeframe:'10s'}]}:{fingerprint,bars:raw}});
 const masked={...session,mask:{version:1,hideDates:true,shiftPrices:true}};
 const source=await loadReviewSource(masked,request);
 assert.equal(source.base[0].open,100+priceMaskOffset(masked,'MNQ'));
 assert.equal(source.base[0].time,start);
 await assert.rejects(loadReviewSource({...session,checkpoint:{...checkpoint,fingerprint:'b'.repeat(64)}},request),/changed/);
 await assert.rejects(loadReviewSource({...session,checkpoint:{...checkpoint,index:7}},request),/no longer matches/);
});
test('paged reviews verify checkpoint and visit only the selected reveal window',async()=>{
 const requests=[];
 const sourceId=fingerprint,split=6;
 const bars=base.map(b=>({...b,timestamp:b.time*1000}));
 const iso=t=>new Date(t*1000).toISOString();
 const request=async url=>{
  requests.push(url);
  const q=new URLSearchParams(url.split('?')[1]);
  if(url.includes('datasets'))return {ok:true,json:async()=>({datasets:[{instrument:'MNQ',source_symbol:'',data_kind:'ohlcv',timeframe:'10s'}]})};
  if(q.has('replayIndex'))return {ok:true,json:async()=>({replaySource:sourceId,totalBars:12,pages:[{firstIndex:0,count:6,startTime:iso(start),endTime:iso(start+50)},{firstIndex:6,count:6,startTime:iso(start+60),endTime:iso(start+110)}]})};
  return {ok:true,json:async()=>({replaySource:sourceId,bars:Date.parse(q.get('start'))===start*1000?bars.slice(0,split):bars.slice(split)})};
 };
 const paged={...session,checkpoint:{...checkpoint,sourceMode:'paged-v1'}};
 const source=await loadReviewSource(paged,request);
 assert.equal(source.loader.candles.length,0);
 assert.equal(source.loader.firstIndexAtOrAfterTime(start+70),6);
 assert.equal(source.loader.firstIndexAtOrAfterTime(start+120),12);
 const result=await readReviewWindow(source,paged,trade,reviewReveal(trade,steps[0],checkpoint));
 assert.equal(result.bars.length,2);assert.equal(result.history[0].executions.length,0);
 assert.equal(source.loader.candles.length,0);
 assert.equal(requests.length,4);
 await assert.rejects(loadReviewSource({...paged,checkpoint:{...paged.checkpoint,fingerprint:'b'.repeat(64)}},request),/changed/);
});
test('review queue preserves caller order and never loses the chosen trade',()=>{
 const other={...trade,id:'trade-2'};
 assert.deepEqual(reviewQueue(trade,[other,trade,other]).map(t=>t.id),['trade-2','trade-1']);
 assert.deepEqual(reviewQueue(trade,[other]).map(t=>t.id),['trade-1','trade-2']);
});
test('multi-market review uses the selected trade source, its reveal boundary and exact fingerprint',async()=>{
 const a={key:'MNQ::',instrument:'MNQ',intervalSeconds:10,fingerprint,barCount:12,firstTime:start,lastTime:start+110,nextIndex:9,lastTimeRevealed:start+80};
 const b={key:'MGC::contract',instrument:'MGC',intervalSeconds:60,fingerprint:'b'.repeat(64),barCount:3,firstTime:start,lastTime:start+120,nextIndex:2,lastTimeRevealed:start+60};
 const cp={version:2,cursor:{clock:start+120,sources:[a,b]}};
 const target={...trade,marketKey:a.key,instrument:a.instrument};
 const gold={...trade,marketKey:b.key,instrument:b.instrument,entryTime:start,exitTime:start+60,fills:[{time:start,kind:'entry',direction:'long',price:200,quantity:1},{time:start+60,kind:'exit',direction:'short',price:201,quantity:1}]};
 assert.equal(reviewReveal(target,reviewDecisions(target).at(-1),cp,{after:true}).through,start+90);
 assert.equal(reviewReveal(gold,reviewDecisions(gold).at(-1),cp,{after:true}).through,start+120);
 assert.throws(()=>reviewReveal({...gold,marketKey:a.key},reviewDecisions(gold)[0],cp),/source/);
 const iso=t=>new Date(t*1000).toISOString();
 const request=async url=>{
  if(url.includes('datasets'))return {ok:true,json:async()=>({datasets:[{instrument:'MNQ',source_symbol:'',timeframe:'10s'},{instrument:'MGC',source_symbol:'contract',timeframe:'1m'}]})};
  const q=new URLSearchParams(url.split('?')[1]);
  assert.equal(q.get('instrument'),'MGC');assert.equal(q.get('sourceSymbol'),'contract');assert.equal(q.get('timeframe'),'1m');
  if(q.has('replayIndex'))return {ok:true,json:async()=>({replaySource:b.fingerprint,totalBars:3,pages:[{firstIndex:0,count:3,startTime:iso(start),endTime:iso(start+120)}]})};
  return {ok:true,json:async()=>({replaySource:b.fingerprint,bars:[0,60,120].map((delta,i)=>({...bar(start+delta,i),timestamp:(start+delta)*1000}))})};
 };
 const multi={...session,endTime:iso(start+120),checkpoint:cp};
 const source=await loadReviewSource(multi,request,undefined,gold);
 assert.equal(source.market.key,b.key);assert.equal(source.baseTimeframe,'1m');
 const result=await readReviewWindow(source,multi,gold,reviewReveal(gold,reviewDecisions(gold).at(-1),cp,{after:true}));
 assert.equal(result.bars.length,2);
 await assert.rejects(loadReviewSource({...multi,checkpoint:{...cp,cursor:{...cp.cursor,sources:[a,{...b,fingerprint:'c'.repeat(64)}]}}},request,undefined,gold),/changed/);
});

test('backward management scrub clips verified candles and markers without fetching or leaking later state',async()=>{
 const {clipReviewWindow}=require('./replayReviewChart');
 const source={baseInterval:10,baseTimeframe:'10s',base};
 const later=reviewReveal(trade,steps[3],checkpoint,{managementTime:start+50});
 const earlier=reviewReveal(trade,steps[3],checkpoint,{managementTime:start+20});
 const result=await readReviewWindow(source,session,trade,later);
 const clipped=clipReviewWindow(result,trade,earlier,10);
 assert.equal(clipped.bars.at(-1).time,(start+20)*1000);
 assert.equal(clipped.history[0].executions.length,1);
 assert.equal(clipped.through,earlier.through);
 assert.equal(result.bars.length,6);
 assert.equal(clipReviewWindow({...result,truncated:true},trade,earlier,10),null);
 assert.equal(clipReviewWindow(clipped,trade,later,10),null);
});
