const {test}=require('node:test');const assert=require('node:assert/strict');
const {marketDailyChange,retainSessionQuote}=require('./marketDailyChange');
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
test('live bootstrap never flashes candle-based daily change before the provider reference arrives',()=>{
 const series={status:'REST candles',receivedAt:at*1000,price:102,candles:bars.slice(0,3),baseTimeframe:'1m'};
 // Candle close 100 disagrees with the provider previous close 101.
 for(const status of ['REST candles','WebSocket · first candle partial','WebSocket · initial volume provisional','WebSocket · initial candle unverified','Connected','WebSocket · waiting for market data']){
  assert.equal(marketDailyChange({market,series:{...series,status},live:true,at}),null);
  assert.equal(marketDailyChange({market,series:{...series,status,sessionQuote:{ms:at*1000,price:102}},live:true,at}),null);
 }
 const reference={ms:at*1000,price:102,previousClose:101};
 const result=marketDailyChange({market,series:{...series,status:'Connected',sessionQuote:reference},live:true,at});
 assert.equal(result.baseline,101);
 assert.equal(result.percent,1/101*100);
 assert.equal(result.source,'Provider previous close');
 const rollover=ts('2026-12-09T23:01:00Z');
 const rolloverBars=[{time:ts('2026-12-09T21:59:00Z'),close:104},{time:rollover-60,close:105}];
 const rolloverSeries={...series,status:'Connected',receivedAt:rollover*1000,price:105,candles:rolloverBars,sessionQuote:reference};
 assert.equal(marketDailyChange({market,series:rolloverSeries,live:true,at:rollover}),null);
 const newQuote={ms:rollover*1000,price:105,previousClose:103};
 assert.equal(marketDailyChange({market,series:{...rolloverSeries,sessionQuote:newQuote},live:true,at:rollover}).percent,2/103*100);
});

test('session baseline survives sparse quotes and old reference timestamps but not rollover',()=>{
 const initial={ms:(at-3600)*1000,price:101,previousClose:100};
 const sparse={ms:at*1000,price:103};
 assert.equal(retainSessionQuote(initial,sparse),initial);
 assert.equal(retainSessionQuote(initial,{ms:initial.ms-1,price:105,previousClose:99}),initial);
 const next={ms:at*1000,price:103,previousClose:101};
 assert.equal(retainSessionQuote(initial,next),next);
 const series={status:'Connected',receivedAt:at*1000,price:103,sessionQuote:retainSessionQuote(initial,sparse)};
 assert.equal(marketDailyChange({market,series,live:true,at}).percent,3);
 const nextSession=ts('2026-12-09T23:00:01Z');
 assert.equal(marketDailyChange({market,series:{...series,receivedAt:nextSession*1000},live:true,at:nextSession}),null);
 assert.equal(marketDailyChange({market:{instrument:'UNKNOWN'},series,live:true,at}),null);
});
test('brief waiting retains dimmable daily change, disconnected and expired prices do not',()=>{
 const series={status:'WebSocket · waiting for market data',receivedAt:(at-20)*1000,price:103,sessionQuote:{ms:(at-3600)*1000,previousClose:100}};
 const result=marketDailyChange({market,series,live:true,at});
 assert.equal(result.percent,3);assert.equal(result.stale,true);
 assert.equal(marketDailyChange({market,series:{...series,status:'Disconnected'},live:true,at}),null);
 assert.equal(marketDailyChange({market,series,live:true,at:at+41}),null);
});
