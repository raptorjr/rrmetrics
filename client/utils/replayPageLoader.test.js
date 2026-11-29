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
