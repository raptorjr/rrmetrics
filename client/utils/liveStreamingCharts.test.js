const test=require('node:test');
const assert=require('node:assert/strict');
const {latestStreamPrice}=require('./liveStreamingCharts');
test('market price follows the most recent quote or trade without stale quote overriding new ticks',()=>{
 assert.equal(latestStreamPrice({ms:10,price:100},{ms:11,price:101},99),101);
 assert.equal(latestStreamPrice({ms:12,price:102},{ms:11,price:101},99),102);
 assert.equal(latestStreamPrice(null,null,99),99);
});

test('each history response uses its own request minute, including rollover while requests are queued',()=>{
 const {initializeStreamSeries}=require('./liveStreamingCharts');
 const t=Date.parse('2026-12-07T16:00:00Z');
 const bar=(at,price,volume)=>({time:at/1000,open:price,high:price,low:price,close:price,volume});
 const previous=bar(t-60000,99,20),completed=bar(t,100,50),partial=bar(t+60000,101,10);
 const a=initializeStreamSeries({candles:[previous,completed,partial],requestedEndAt:t+65000,partialBar:partial},[{ms:t+50000,price:100,volume:10},{ms:t+61000,price:101,volume:5},{ms:t+70000,price:102,volume:3}],t);
 assert.equal(a.cutoff,t+60000);assert.equal(a.seeded,true);
 assert.deepEqual(a.series.snapshot(),[previous,completed,{...partial,high:102,close:102}]);
 const b=initializeStreamSeries({candles:[previous,completed],requestedEndAt:t+65000,partialBar:null},[{ms:t+67000,price:103,volume:2}],t);
 assert.equal(b.seeded,false);assert.equal(b.series.snapshot().at(-1).volume,2);
});

test('market reconnect policy allows one replacement then pauses a competing API client, preserving rate cooldown',()=>{
 const {createMarketReconnectPolicy}=require('./liveStreamingCharts');let now=1000;
 const policy=createMarketReconnectPolicy(()=>now);
 assert.equal(policy.next('replaced'),2000);now+=3000;
 assert.equal(policy.next('replaced'),null);assert.equal(policy.paused(),true);
 policy.manual();assert.equal(policy.next('rate-limited',120000),120000);
 policy.manual();assert.equal(policy.remaining(),120000);
 now+=120000;assert.equal(policy.next('network'),2000);
 now+=2000;assert.equal(policy.next('network'),5000);
 now+=5000;assert.equal(policy.next('network'),15000);
 now+=15000;assert.equal(policy.next('network'),null);assert.equal(policy.paused(),true);
});
