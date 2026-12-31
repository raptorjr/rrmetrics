const {test}=require('node:test');const assert=require('node:assert/strict');
const {marketDailyChange,retainSessionQuote,retainMarketObservation,restoreMarketDailyState}=require('./marketDailyChange');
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

test('existing contract daily change survives adding or switching chart markets without treating REST reloads as new ticks',()=>{
 const exact={...market,key:'CON.F.US.MGC.G27'};
 const reference={ms:(at-3600)*1000,previousClose:100};
 const observation=retainMarketObservation(null,{ms:at*1000,price:103},null,at*1000);
 const prior={market:exact,status:'Connected',sessionQuote:reference,dailyChangeObservation:observation,price:103,receivedAt:at*1000};
 assert.equal(marketDailyChange({market:exact,series:prior,live:true,at}).percent,3);
 const connecting={...prior,status:'Connecting WebSocket market stream'};
 assert.equal(marketDailyChange({market:exact,series:connecting,live:true,at:at+2}).percent,3);
 const restored=restoreMarketDailyState(prior,exact.key);
 assert.equal(restored.sessionQuote,reference);
 assert.equal(restored.dailyChangeObservation,observation);
 const reseeded={...restored,status:'WebSocket · waiting for market data',price:999,receivedAt:(at+3)*1000};
 assert.equal(marketDailyChange({market:exact,series:reseeded,live:true,at:at+3}).percent,3);
 const sparseTick={ms:(at+4)*1000,price:104};
 const resumed={...reseeded,status:'Connected',dailyChangeObservation:retainMarketObservation(observation,sparseTick,null,(at+4)*1000)};
 assert.equal(marketDailyChange({market:exact,series:resumed,live:true,at:at+4}).percent,4);
 assert.equal(retainMarketObservation(observation,{ms:at*1000-1,price:999},null,(at+5)*1000),observation);
 assert.equal(retainMarketObservation(observation,null,null,(at+5)*1000),observation);
 assert.equal(marketDailyChange({market:exact,series:reseeded,live:true,at:at+61}),null);
 assert.equal(marketDailyChange({market:exact,series:{...connecting,status:'Disconnected'},live:true,at:at+2}),null);
 const other=restoreMarketDailyState(prior,'CON.F.US.MGC.J27');
 assert.equal(other.sessionQuote,null);assert.equal(other.dailyChangeObservation,null);
 assert.equal(marketDailyChange({market:exact,series:{...reseeded,...other},live:true,at:at+3}),null);
});

const {pagedReplayDailyChange,replayDailyChangeContext,selectReplayDailyChange}=require('./marketDailyChange');
test('paged Virtual reads the exact prior close once and only the latest completed candle, independent of the chart data array',async()=>{
 const calls=[],loader={readBarAtOrBefore:async time=>{calls.push(time);return bars.filter(b=>b.time<=time).at(-1)??null;}};
 const series={loader,baseTimeframe:'1m',candles:[]};
 const args={market:{...market,key:'MGC::'},series,at};
 const first=await pagedReplayDailyChange(args);assert.equal(first.percent,2);assert.deepEqual(calls,[prev,at-60]);
 const next=await pagedReplayDailyChange({...args,at:at+60});assert.equal(next.current,999);
 assert.deepEqual(calls,[prev,at-60,at]);
 const earlier=await pagedReplayDailyChange({...args,at:at-60});assert.equal(earlier.current,101);
 const target=replayDailyChangeContext(args.market,series,at);
 const record={context:target,change:first};
 assert.equal(selectReplayDailyChange(record,replayDailyChangeContext(args.market,series,at+60)),first);
 assert.equal(selectReplayDailyChange(record,replayDailyChangeContext(args.market,series,at-60)),null);
 assert.equal(selectReplayDailyChange(record,replayDailyChangeContext({...args.market,key:'other'},series,at)),null);
 assert.equal(selectReplayDailyChange(record,replayDailyChangeContext(args.market,{...series,loader:{}},at)),null);
 assert.equal(selectReplayDailyChange(record,replayDailyChangeContext(args.market,series,ts('2026-12-09T23:01:00Z'))),null);
});
test('paged Virtual refuses a missing exact closing bar and uses masked prices consistently',async()=>{
 const args={market:{...market,key:'MGC::'},at,series:{baseTimeframe:'1m',loader:{readBarAtOrBefore:async t=>bars.slice(1).filter(b=>b.time<=t).at(-1)??null}}};
 assert.equal(await pagedReplayDailyChange(args),null);
 const shifted=bars.map(b=>({...b,close:b.close+100}));
 const result=await pagedReplayDailyChange({...args,masked:true,series:{...args.series,loader:{readBarAtOrBefore:async t=>shifted.filter(b=>b.time<=t).at(-1)??null}}});
 assert.equal(result.points,2);assert.equal(result.percent,1);assert.match(result.source,/shifted/);
});

test('final completed regular-session candle retains its session reference at the exact closing boundary',async()=>{
 const close=ts('2026-12-09T22:00:00Z'),closingBars=[...bars.slice(0,3),{time:close-60,close:105}];
 const args={market:{...market,key:'MGC::'},at:close,series:{baseTimeframe:'1m',candles:closingBars}};
 assert.equal(marketDailyChange({...args,live:false}).percent,5);
 const loader={readBarAtOrBefore:async t=>closingBars.filter(b=>b.time<=t).at(-1)??null};
 assert.equal((await pagedReplayDailyChange({...args,series:{...args.series,loader}})).percent,5);
});

test('daily percentage remains visibly stale through bounded relay recovery, not terminal failure or rollover',()=>{
 const exact={...market,key:'CON.F.US.MGC.G27'},observation={ms:at*1000,price:103,receivedAt:at*1000};
 const series={market:exact,status:'WebSocket disconnected — history unavailable · retrying in 5s',dailyChangeRecovering:true,dailyChangeObservation:observation,sessionQuote:{ms:(at-3600)*1000,previousClose:100},receivedAt:at*1000};
 assert.deepEqual(marketDailyChange({market:exact,series,live:true,at:at+5}),{current:103,baseline:100,points:3,percent:3,source:'Provider previous close',stale:true});
 assert.equal(marketDailyChange({market:exact,series,live:true,at:at+61}),null);
 assert.equal(marketDailyChange({market:exact,series:{...series,status:'Provider session revoked',dailyChangeRecovering:false},live:true,at:at+5}),null);
 const resumed={...series,status:'Connected',dailyChangeRecovering:false,dailyChangeObservation:{...observation,ms:(at+6)*1000,receivedAt:(at+6)*1000,price:104}};
 assert.equal(marketDailyChange({market:exact,series:resumed,live:true,at:at+6}).percent,4);
 assert.equal(marketDailyChange({market:exact,series:resumed,live:true,at:at+6}).stale,undefined);
});

test('same-session live percentage does not flash unavailable on transient incomplete series, but never refreshes stale age',()=>{
 const {stableLiveDailyDisplay}=require('./marketDailyChange');
 const exact={...market,key:'CON.F.US.MGC.G27'},series={status:'Connected',receivedAt:at*1000,price:103,sessionQuote:{ms:at*1000,previousClose:100}};
 const change=marketDailyChange({market:exact,series,live:true,at});
 const first=stableLiveDailyDisplay(null,{market:exact,series,change,at});assert.equal(first.change.percent,3);
 for(const status of ['Connected','REST candles','Connecting WebSocket market stream','WebSocket · waiting for market data']){
  const next=stableLiveDailyDisplay(first.record,{market:exact,series:{status},change:null,at:at+5});
  assert.equal(next.change.percent,3);assert.equal(next.change.stale,true);assert.equal(next.record,first.record);
 }
 for(const status of ['Provider session revoked','WebSocket disconnected · reconnect manually','Disconnected']){
  assert.equal(stableLiveDailyDisplay(first.record,{market:exact,series:{status},change:null,at:at+5}).change,null);
 }
 assert.equal(stableLiveDailyDisplay(first.record,{market:exact,series:{status:'Connected'},change:null,at:at+61}).change,null);
 assert.equal(stableLiveDailyDisplay(first.record,{market:{...exact,key:'other'},series,change:null,at:at+5}).change,null);
 assert.equal(stableLiveDailyDisplay(first.record,{market:exact,series,change:null,at:ts('2026-12-09T23:01:00Z')}).change,null);
});

test('subsecond live updates do not alternate with unavailable at a rounded clock boundary',()=>{
 const exact={...market,key:'CON.F.US.MGC.G27'};
 let reference=null,observation=null;
 for(const offset of [100,900,1100,1900,2100,2900]){
  const nowMs=at*1000+offset,quote={ms:nowMs+500,price:103+offset/1000,previousClose:100};
  reference=retainSessionQuote(reference,quote,nowMs);
  observation=retainMarketObservation(observation,quote,null,nowMs);
  const series={status:'Connected',sessionQuote:reference,dailyChangeObservation:observation};
  const change=marketDailyChange({market:exact,series,live:true,at:Math.floor(nowMs/1000),nowMs});
  assert.ok(change,'valid session reference at offset '+offset);
  assert.equal(change.current,quote.price);assert.equal(change.baseline,100);
 }
 // Invalid future reference must not overwrite an existing session baseline.
 const nowMs=at*1000+4000;
 assert.equal(retainSessionQuote(reference,{ms:nowMs+5000,price:999,previousClose:800},nowMs),reference);
 const sparse={ms:nowMs,price:105};
 observation=retainMarketObservation(observation,sparse,null,nowMs);
 const series={status:'Connected',sessionQuote:reference,dailyChangeObservation:observation};
 assert.equal(marketDailyChange({market:exact,series,live:true,at:Math.floor(nowMs/1000),nowMs}).percent,5);
 const rollover=ts('2026-12-09T23:01:00Z');
 assert.equal(marketDailyChange({market:exact,series:{...series,dailyChangeObservation:{ms:rollover*1000,receivedAt:rollover*1000,price:105}},live:true,at:rollover}),null);
});

test('the last daily change stays from the close until the next opening, over breaks, weekends and holidays',()=>{
 const exact={...market,key:'CON.F.US.MGC.G27'};
 const day=(close,reopen,extra={})=>{
  const end=ts(close),series={market:exact,status:'Market closed · waiting for scheduled reopening',sessionQuote:{ms:(end-600)*1000,previousClose:100},dailyChangeObservation:{ms:(end-5)*1000,price:103,receivedAt:(end-5)*1000},...extra};
  const read=at=>marketDailyChange({market:exact,series,live:true,at});
  for(const at of [end,end+20,ts(reopen)-1]){const r=read(at);assert.equal(r?.percent,3,close+' at '+at);assert.equal(r.stale,undefined);}
  assert.equal(read(ts(reopen)),null,'a new session waits for its own reference');
 };
 day('2026-12-09T22:00:00Z','2026-12-09T23:00:00Z'); // daily break
 day('2026-12-11T22:00:00Z','2026-12-13T23:00:00Z'); // weekend
 day('2026-12-31T22:00:00Z','2027-01-03T23:00:00Z'); // New Year's Day
});
test('a page opened after the close uses the saved session, and never one from an earlier session',()=>{
 const exact={...market,key:'CON.F.US.MGC.G27'},end=ts('2026-12-31T22:00:00Z'),at=end+7200;
 const saved={contractId:exact.key,previousClose:100,referenceMs:(end-60)*1000,price:102,priceMs:(end-60)*1000};
 const read=series=>marketDailyChange({market:exact,series:{status:'REST candles',receivedAt:at*1000,...series},live:true,at});
 assert.equal(read({savedDayChange:saved}).percent,2);
 // The server stopped listening earlier that day: the last candle is newer.
 assert.equal(read({savedDayChange:{...saved,priceMs:(end-7200)*1000},candles:[{time:end-60,close:104}]}).percent,4);
 // A page that slept since the afternoon does not beat the server's last price.
 assert.equal(read({savedDayChange:saved,dailyChangeObservation:{ms:(end-9000)*1000,price:90},candles:[{time:end-9000,close:90}]}).percent,2);
 assert.equal(read({savedDayChange:{...saved,referenceMs:(end-2*86400)*1000}}),null);
 assert.equal(read({savedDayChange:{...saved,priceMs:(end-2*86400)*1000}}),null);
 // A quote after the close may already carry the next reference.
 assert.equal(read({savedDayChange:saved,sessionQuote:{ms:(end+30)*1000,previousClose:103}}).percent,2);
 const live={status:'Connected',sessionQuote:{ms:at*1000,previousClose:100},dailyChangeObservation:{ms:at*1000,price:105,receivedAt:at*1000}};
 assert.equal(read(live).percent,5,'live prices the calendar did not expect');
 assert.equal(read({candles:[{time:end-60,close:104}]}),null,'candles alone never replace the provider reference');
});
