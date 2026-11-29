const test=require('node:test'),assert=require('node:assert/strict');
const {timeframeBucketStart,resampleBars,timeframeToMs}=require('@tradecanvas/chart');
const {readChartHistory,mergeReplayPatches,arrayHistorySource}=require('./replayChartHistory');
const {createReplayChartCache}=require('./replayChartCache');
const begin=Date.parse('2026-11-01T05:59:30Z')/1000;
const raw=Array.from({length:125},(_,i)=>({time:begin+i*10,open:100+i,high:102+i,low:99+i,close:101+i,volume:i+1}));
const ms=bars=>bars.map(b=>({...b,time:b.time*1000}));
function chunks(bars,size=7){
 return {async visitRevealed(from,time,interval,visit){let next=from;while(next<bars.length&&bars[next].time+interval<=time){const start=next;while(next<bars.length&&next-start<size&&bars[next].time+interval<=time)next++;await visit(bars.slice(start,next),start);}return next;}};
}
test('streamed aggregation matches TradeCanvas across chunks, DST and partial candles',async()=>{
 const zone='America/New_York';
 for(const tf of ['10s','30s','1m','5m','1h','4h','1d','1w','1M']){
   const source=chunks(raw),series=[];let previous=null;
   for(const count of [1,2,6,8,19,41,100,125]){
     const time=raw[count-1].time+10;
     const r=await readChartHistory(source,previous,time,10,tf,'10s',timeframeBucketStart,zone);
     mergeReplayPatches(series,r.patches);
     const expected=tf==='10s'?ms(raw.slice(0,count)):resampleBars(ms(raw.slice(0,count)),tf,{weekStartsOn:1,timeZone:zone,dates:false});
     assert.deepEqual(series,expected,tf+' count '+count);
     assert.equal(r.next,count);previous={next:r.next,last:r.last,through:r.through};
   }
 }
});
test('rewinding rebuilds chart history from the beginning and cannot display prefetched future candles',async()=>{
 const source=arrayHistorySource(raw),tf='1m';
 const full=await readChartHistory(source,null,raw[124].time+10,10,tf,'10s',timeframeBucketStart,null);
 const earlier=await readChartHistory(source,full,raw[3].time+10,10,tf,'10s',timeframeBucketStart,null);
 assert.ok(earlier.rebuild);assert.equal(earlier.next,4);
 assert.deepEqual(earlier.patches,resampleBars(ms(raw.slice(0,4)),tf,{weekStartsOn:1,dates:false}));
 const none=await readChartHistory(source,null,raw[0].time+9,10,tf,'10s',timeframeBucketStart,null);
 assert.equal(none.next,0);assert.deepEqual(none.patches,[]);
});
test('inactive cache honors the user resolution floor and capacity and rejects future or other-source history',()=>{
 const cache=createReplayChartCache(timeframeToMs),identity={};
 const bar={time:1000,open:1,high:2,low:1,close:2,volume:1};
 const state=(tf,source=identity)=>({identity:source,tf,zone:null,progress:{next:1,last:bar,through:10}});
 cache.remember(state('1m'),[bar]);assert.equal(cache.size,0);
 cache.configure('1m');cache.remember(state('10s'),[bar]);assert.equal(cache.size,0);
 cache.remember(state('1m'),[bar]);cache.remember(state('5m'),[bar]);cache.remember(state('15m'),[bar]);
 assert.equal(cache.size,2);assert.equal(cache.take(state('1m'),20),null);
 assert.equal(cache.take(state('5m',{}),20),null);assert.equal(cache.take(state('5m'),9),null);
 const restored=cache.take(state('15m'),10);assert.deepEqual(restored.bars,[bar]);assert.notEqual(restored.bars[0],bar);
 cache.remember(state('1m'),[bar]);cache.configure('auto');assert.equal(cache.size,0);
});
