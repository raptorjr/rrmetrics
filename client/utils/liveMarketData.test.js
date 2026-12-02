const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalizeHistory,tradeEvent,quoteEvent,createMinuteSeries}=require('./liveMarketData');
const cutoff=Date.parse('2026-12-02T12:00:00Z');
const iso=ms=>new Date(ms).toISOString();
test('history sorted, deduplicated and excludes overlap or malformed bars',()=>{
 const row=(t,o=10)=>({t:iso(t),o,h:o+2,l:o-1,c:o+1,v:3});
 const rows=normalizeHistory([row(cutoff-60000),row(cutoff),row(cutoff-120000),row(cutoff-60000,20),{...row(cutoff-180000),v:-1}],cutoff);
 assert.deepEqual(rows.map(b=>[b.time,b.open]),[[(cutoff-120000)/1000,10],[(cutoff-60000)/1000,20]]);
});
test('trade aggregation separates history, uses source minute, and handles late events',()=>{
 const base={time:(cutoff-60000)/1000,open:1,high:2,low:1,close:2,volume:3};
 const series=createMinuteSeries([base],cutoff);
 assert.equal(series.add({ms:cutoff-1,price:8,volume:4}),false);
 series.add({ms:cutoff+5000,price:12,volume:2});
 series.add({ms:cutoff+2000,price:10,volume:1});
 series.add({ms:cutoff+60000,price:20,volume:3});
 series.add({ms:cutoff+3000,price:14,volume:4});
 assert.deepEqual(series.snapshot(),[base,{time:cutoff/1000,open:10,high:14,low:10,close:12,volume:7},{time:(cutoff+60000)/1000,open:20,high:20,low:20,close:20,volume:3}]);
 assert.equal(base.volume,3);
});
test('quotes never interpreted as trades; invalid timestamps rejected',()=>{
 assert.equal(tradeEvent({timestamp:iso(cutoff),lastPrice:10,volume:1}),null);
 assert.equal(tradeEvent({timestamp:'invalid',price:10,volume:1}),null);
 assert.deepEqual(quoteEvent({timestamp:iso(cutoff),lastPrice:10}),{ms:cutoff,price:10});
});
