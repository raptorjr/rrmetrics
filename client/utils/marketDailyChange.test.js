const {test}=require('node:test');const assert=require('node:assert/strict');
const {marketDailyChange}=require('./marketDailyChange');
const {quoteEvent}=require('./projectxMarketEvents');
const ts=s=>Date.parse(s)/1000;
const at=ts('2026-12-09T10:00:00Z'),market={instrument:'MGC'};
const prev=ts('2026-12-08T21:59:00Z'),start=ts('2026-12-08T23:00:00Z');
const bars=[{time:prev,close:100},{time:start,close:101},{time:at-60,close:102},{time:at,close:999},{time:at+60,close:2000}];
test('replay uses prior exact session close and last revealed bar, never current incomplete or future candle',()=>{
 const result=marketDailyChange({market,series:{candles:bars,baseTimeframe:'1m'},live:false,at});
 assert.equal(result.baseline,100);assert.equal(result.current,102);assert.equal(result.percent,2);
 assert.equal(marketDailyChange({market,series:{candles:bars.slice(1),baseTimeframe:'1m'},live:false,at}),null);
 assert.equal(marketDailyChange({market:{instrument:'UNKNOWN'},series:{candles:bars,baseTimeframe:'1m'},live:false,at}),null);
});
test('provider quote baseline works for any market without extra history requests and does not trust inconsistent percent units',()=>{
 const quote=quoteEvent({timestamp:new Date(at*1000).toISOString(),lastPrice:101,change:1,changePercent:0.01});
 assert.equal(quote.previousClose,100);
 const series={status:'Connected',receivedAt:at*1000,price:103,sessionQuote:quote};
 assert.equal(marketDailyChange({market:{instrument:'ZC'},series,live:true,at}).percent,3);
 assert.equal(marketDailyChange({market,series:{...series,status:'Disconnected'},live:true,at}),null);
 assert.equal(marketDailyChange({market,series,live:true,at:at+61}),null);
 assert.equal(quoteEvent({timestamp:new Date(at*1000).toISOString(),lastPrice:101}).previousClose,undefined);
});
test('REST fallback uses only exact known session closing candle and no arbitrary missing-day guess',()=>{
 const series={status:'REST candles',receivedAt:at*1000,price:102,candles:bars.slice(0,3),baseTimeframe:'1m'};
 assert.equal(marketDailyChange({market,series,live:true,at}).percent,2);
 assert.equal(marketDailyChange({market,series:{...series,candles:[{time:prev-60,close:100},...bars.slice(1,3)]},live:true,at}),null);
});
