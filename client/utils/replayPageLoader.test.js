const test=require('node:test'),assert=require('node:assert/strict');
const {createReplayPageLoader}=require('./replayPageLoader');
const {revealedCount}=require('./replayChartMarkets');
const start='2026-11-02T00:00:00Z',base=Date.parse(start),end=new Date(base+50000).toISOString(),source='a'.repeat(64);
const times=[0,10000,20000,30000,40000,50000].map(t=>base+t);
const bars=times.map((timestamp,i)=>({timestamp,open:10+i,high:12+i,low:9+i,close:11+i,volume:1}));
const market={instrument:'MNQ',baseTimeframe:'10s',sourceSymbol:''};
function mock(options={}){
 const requests=[];
 const request=async url=>{
  const q=new URLSearchParams(url.split('?')[1]);requests.push(q);
  const index=q.has('replayIndex');
  const pages=[{startTime:start,endTime:new Date(times[2]).toISOString(),firstIndex:0,count:3},{startTime:new Date(times[3]).toISOString(),endTime:end,firstIndex:3,count:3}];
  if(index)return {ok:true,json:async()=>({replaySource:source,totalBars:6,pages})};
  const second=Date.parse(q.get('start'))===times[3];
  assert.equal(q.get('sourceSymbol'),'__none__');assert.equal(q.get('replaySource'),source);assert.equal(Date.parse(q.get('replayStart')),base);assert.equal(q.get('replayEnd'),end);
  if(second&&options.fail){options.fail=false;return {ok:false,json:async()=>({error:'Source changed'})};}
  return {ok:true,json:async()=>({replaySource:second&&options.changed?'b'.repeat(64):source,bars:second?(options.short?bars.slice(3,5):bars.slice(3)):bars.slice(0,3)})};
 };
 return {request,requests};
}
test('initial replay loads only index and first page, then preserves full count and earlier candle identities',async()=>{
 const {request,requests}=mock();
 const loader=await createReplayPageLoader(market,start,end,request);
 assert.equal(requests.length,1);assert.equal(loader.totalBars,6);assert.equal(loader.candles.length,0);
 const first=await loader.readThrough(1);assert.equal(first.length,3);assert.equal(requests.length,2);
 assert.equal(revealedCount(first,'10s',first[0].time+10),1);
 assert.equal(loader.totalBars,6);assert.equal(loader.nextPageStart,times[3]/1000);
 const [second,also]=await Promise.all([loader.readNext(),loader.readNext()]);
 assert.equal(requests.length,3);assert.equal(second.length,6);assert.equal(second,also);assert.equal(second[0],first[0]);
 assert.equal(loader.nextPageStart,Infinity);assert.equal(loader.lastTime,times[5]/1000);
 assert.equal(revealedCount(second,'10s',first[2].time+10),3);
});
test('resume and context requests fetch only pages needed by saved index or timestamp',async()=>{
 const {request,requests}=mock();const loader=await createReplayPageLoader(market,start,end,request);
 await loader.readThroughTime(times[1]/1000);assert.equal(requests.length,2);
 await loader.readThroughTime(times[2]/1000);assert.equal(requests.length,2);
 const resumed=await loader.readThrough(4);assert.equal(resumed[4].time,times[4]/1000);assert.equal(requests.length,3);
});
test('page errors preserve previous prefix and allow retry; changed or truncated pages never advance',async()=>{
 const opts={fail:true};const {request}=mock(opts);
 const loader=await createReplayPageLoader(market,start,end,request);
 const first=await loader.readNext();await assert.rejects(loader.readNext(),/Source changed/);assert.equal(loader.candles,first);
 assert.equal((await loader.readNext()).length,6);
 for(const options of [{changed:true},{short:true}]){
  const x=await createReplayPageLoader(market,start,end,mock(options).request);
  const original=await x.readNext();await assert.rejects(x.readNext(),/does not match/);assert.equal(x.candles,original);
 }
});

test('absolute seek fetches only the target page and evicts raw prices without building a prefix',async()=>{
 const {request,requests}=mock();
 const loader=await createReplayPageLoader(market,start,end,request,undefined,1);
 const late=await loader.readPageAt(5);
 assert.equal(late.firstIndex,3);assert.equal(late.bars[2].time,times[5]/1000);
 assert.equal(requests.length,2);assert.equal(Date.parse(requests[1].get('start')),times[3]);
 assert.equal(loader.candles.length,0);assert.equal(loader.pageFirstIndexAt(5),3);
 const early=await loader.readPageAt(0);assert.equal(early.firstIndex,0);assert.equal(loader.cacheSize,1);assert.equal(loader.peekPageAt(5),null);
 assert.equal(loader.pageFirstIndexAt(5),3);assert.equal(loader.totalBars,6);
 const again=await loader.readPageAt(4);assert.deepEqual(again,late);assert.equal(requests.length,4);
 loader.resizeCache(3);await loader.readPageAt(0);assert.equal(loader.cacheSize,2);
 loader.resizeCache(1);assert.equal(loader.cacheSize,1);
});
test('revealed page visitor carries an absolute cursor through boundaries without reading future prices into chart history',async()=>{
 const {request,requests}=mock();
 const loader=await createReplayPageLoader(market,start,end,request,undefined,1);
 const seen=[];
 let next=await loader.visitRevealed(0,times[2]/1000+10,10,(bars,offset)=>seen.push([offset,bars.map(b=>b.time)]));
 assert.equal(next,3);assert.equal(requests.length,2);
 next=await loader.visitRevealed(next,times[3]/1000+10,10,(bars,offset)=>seen.push([offset,bars.map(b=>b.time)]));
 assert.equal(next,4);assert.deepEqual(seen,[[0,times.slice(0,3).map(t=>t/1000)],[3,[times[3]/1000]]]);
 assert.equal(loader.cacheSize,1);assert.equal(loader.candles.length,0);
});
test('random-access page failures are retryable and do not poison the bounded cache',async()=>{
 const opts={fail:true};const loader=await createReplayPageLoader(market,start,end,mock(opts).request,undefined,1);
 await assert.rejects(loader.readPageAt(4),/Source changed/);
 assert.equal(loader.cacheSize,0);assert.equal((await loader.readPageAt(4)).firstIndex,3);
});

test('inactive context clearing releases raw pages and late requests do not refill the cache',async()=>{
 const {request,requests}=mock();
 let release,started;
 const startedPromise=new Promise(resolve=>{started=resolve});
 const gate=new Promise(resolve=>{release=resolve});
 const loader=await createReplayPageLoader(market,start,end,async url=>{
   if(new URLSearchParams(url.split('?')[1]).get('start')===new Date(times[3]).toISOString()){started();await gate;}
   return request(url);
 });
 await loader.readPageAt(0);assert.equal(loader.cacheSize,1);
 const pending=loader.readPageAt(4);await startedPromise;
 loader.clearCache();assert.equal(loader.cacheSize,0);
 release();await pending;
 assert.equal(loader.cacheSize,0);assert.equal(loader.totalBars,6);
 await loader.readPageAt(0);assert.equal(loader.cacheSize,1);assert.equal(requests.length,4);
});
test('superseded revealed visitor stops after its first source page',async()=>{
 const {request,requests}=mock();
 const loader=await createReplayPageLoader(market,start,end,request);
 const visited=[];
 const next=await loader.visitRevealed(0,times[5]/1000+10,10,(bars,offset)=>{visited.push([offset,bars.length]);return false});
 assert.deepEqual(visited,[[0,3]]);assert.equal(next,3);assert.equal(requests.length,2);
});

test('masked replay pages keep actual source identity and times while reloading identical simulation prices',async()=>{
 const {practiceBarTransform,priceMaskOffset}=require('./replayPracticeMask');
 const session={id:'practice-mask-test',mask:{version:1,hideDates:true,shiftPrices:true}};
 const offset=priceMaskOffset(session,'MNQ');
 const loader=await createReplayPageLoader(market,start,end,mock().request,undefined,1,practiceBarTransform(session,'MNQ'));
 const page=await loader.readPageAt(4);assert.equal(page.bars[1].time,times[4]/1000);assert.equal(page.bars[1].close,15+offset);assert.equal(loader.fingerprint,source);
 await loader.readPageAt(0);assert.equal(loader.cacheSize,1);
 assert.deepEqual(await loader.readPageAt(4),page);
 const visible=[];await loader.visitRevealed(3,times[4]/1000+10,10,items=>visible.push(...items));assert.deepEqual(visible,page.bars.slice(0,2));
});

test('timestamp search uses page descriptors and only loads the matching raw page',async()=>{
 const {request,requests}=mock(),loader=await createReplayPageLoader(market,start,end,request,undefined,1);
 assert.equal(await loader.firstMatchingIndex(t=>t>=times[3]/1000),3);
 assert.equal(requests.length,1); // exact page boundary, no price read
 assert.equal(await loader.firstMatchingIndex(t=>t>=times[4]/1000),4);
 assert.equal(requests.length,2);
 assert.equal(Date.parse(requests[1].get('start')),times[3]);
 assert.equal(await loader.firstMatchingIndex(t=>t>=times[4]/1000,0,4),4);
 assert.equal(await loader.firstMatchingIndex(t=>t>=times[0]/1000,2,5),2);
 assert.equal(await loader.firstMatchingIndex(t=>t>times[5]/1000),6);
 assert.equal(loader.candles.length,0);
 assert.equal(loader.cacheSize,1);
});

test('two-price lookup jumps directly to the last candle at or before a timestamp, without growing a prefix',async()=>{
 const {request,requests}=mock(),loader=await createReplayPageLoader(market,start,end,request,undefined,1);
 assert.equal(await loader.readBarAtOrBefore(times[0]/1000-1),null);assert.equal(requests.length,1);
 assert.equal((await loader.readBarAtOrBefore(times[3]/1000+4)).time,times[3]/1000);assert.equal(requests.length,2);
 assert.equal((await loader.readBarAtOrBefore(times[3]/1000-1)).time,times[2]/1000);assert.equal(requests.length,3);
 assert.equal(loader.candles.length,0);assert.equal(loader.cacheSize,1);
});
