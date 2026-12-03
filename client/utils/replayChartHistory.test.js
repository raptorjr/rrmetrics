const test=require('node:test'),assert=require('node:assert/strict');
const {SharedChartHistory,resampleBars}=require('@tradecanvas/chart');
const {chartHistorySource}=require('./replayChartSource');
const start=Date.parse('2026-11-01T05:59:30Z')/1000;
const raw=Array.from({length:125},(_,i)=>({time:start+i*10,open:100+i,high:102+i,low:99+i,close:101+i,volume:i+1}));
const ms=bars=>bars.map(b=>({...b,time:b.time*1000}));
function view(source,timeframe,zone){
 let bars=[];
 const chart={setData(next){bars=next.slice()},updateLastBar(b){bars[bars.length-1]=b},appendBars(next){bars.push(...next)},setHostReplayViewport(){},scrollToEnd(){}};
 return {source,timeframe,zone,chart,get bars(){return bars}};
}
test('RR Metrics adapter has stable source identity and passes milliseconds and contiguous revealed bars to TradeCanvas',async()=>{
 const calls=[];
 const loader={async visitRevealed(from,through,interval,visit){
   calls.push({from,through,interval});let next=from;
   while(next<raw.length&&raw[next].time+interval<=through){
     const begin=next;
     while(next<raw.length&&next-begin<7&&raw[next].time+interval<=through)next++;
     if(await visit(raw.slice(begin,next),begin)===false)break;
   }
   return next;
 }};
 const source=chartHistorySource({loader,baseTimeframe:'10s'});
 assert.equal(source,chartHistorySource({loader,baseTimeframe:'10s'}));
 const one=view(source,'1m','America/New_York'),two=view(source,'5m','America/New_York'),peer=view(source,'1m','America/New_York');
 const manager=new SharedChartHistory();
 for(const count of [1,2,6,8,19,41,100,125]){
   await manager.sync([one,two,peer],(start+count*10)*1000);
   for(const v of [one,two,peer])assert.deepEqual(v.bars,resampleBars(ms(raw.slice(0,count)),v.timeframe,{weekStartsOn:1,timeZone:v.zone,dates:false}));
   assert.equal(one.bars[0],peer.bars[0]);
   assert.equal(manager.status(one.chart),'ready');
 }
 assert.equal(calls.length,8);assert.deepEqual(calls[1],{from:1,through:start+20,interval:10});
 const rewind=manager.sync([one,two,peer],(start+40)*1000);
 assert.deepEqual(one.bars,resampleBars(ms(raw.slice(0,3)),'1m',{weekStartsOn:1,timeZone:one.zone,dates:false}));
 await rewind;assert.deepEqual(one.bars,resampleBars(ms(raw.slice(0,4)),'1m',{weekStartsOn:1,timeZone:one.zone,dates:false}));
});
test('legacy immutable context source is bounded and only yields completed bars',async()=>{
 const source=chartHistorySource({candles:raw,baseTimeframe:'10s'});
 assert.equal(source,chartHistorySource({candles:raw,baseTimeframe:'10s'}));
 let received=[];
 assert.equal(await source.visit(0,(start+9)*1000,(bars)=>{received.push(...bars)}),0);
 assert.equal(await source.visit(0,(start+20)*1000,(bars)=>{received.push(...bars)}),2);
 assert.deepEqual(received,ms(raw.slice(0,2)));
});
test('adapter propagates the stop signal to a paged reader',async()=>{
 let accepted=0;
 const loader={async visitRevealed(from,through,interval,visit){
   let i=from;
   while(i<raw.length){const result=await visit(raw.slice(i,i+1),i++);if(result===false)break;}
   return i;
 }};
 const source=chartHistorySource({loader,baseTimeframe:'10s'});
 const next=await source.visit(0,(start+1250)*1000,()=>{accepted++;return false});
 assert.equal(next,1);assert.equal(accepted,1);
});

test('step buckets match chart aggregation for raw and higher timeframes across DST',()=>{
 const {replayChartBucket}=require('./replayChartStep');
 for(const timeframe of ['10s','1m','5m','1h','4h']){
  const zone='America/New_York',bucket=replayChartBucket({timeframe,zone},'10s');
  const actual=[...new Set(raw.map(b=>bucket(b.time)*1000))];
  const expected=resampleBars(ms(raw),timeframe,{weekStartsOn:1,timeZone:zone,dates:false}).map(b=>b.time);
  assert.deepEqual(actual,expected,timeframe);
 }
 assert.throws(()=>replayChartBucket({timeframe:'10s'},'1m'),/not available/);
});
