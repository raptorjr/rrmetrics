const {test}=require('node:test');
const assert=require('node:assert/strict');
const {liveChartStatus,liveCandleNotice}=require('./liveChartStatus');
const market={instrument:'MNQ'},now=Date.parse('2026-12-07T16:00:00Z');
test('native status distinguishes live ticks, polling, staleness, and disconnection',()=>{
 const series={receivedAt:now,status:'Connected'};
 assert.equal(liveChartStatus(series,market,now).connection.message,'Live');
 assert.equal(liveChartStatus(series,market,now+16000).connection.message,'Waiting for data');
 assert.equal(liveChartStatus({...series,status:'REST candles'},market,now).connection.message,'Updating');
 assert.equal(liveChartStatus({...series,status:'REST candles'},market,now).connection.delayed,true);
 assert.equal(liveChartStatus({...series,status:'WebSocket disconnected — relay ended'},market,now).connection.state,'error');
 assert.equal(liveChartStatus({...series,status:'Connecting WebSocket market stream'},market,now).connection.state,'connecting');
 assert.equal(liveChartStatus(series,{instrument:'OTHER'},now).market,undefined);
});
test('calendar market state remains separate from data connection and candle integrity',()=>{
 const cutoff=Date.parse('2026-12-07T21:10:00Z'),close=Date.parse('2026-12-07T22:00:00Z');
 const s={status:'WebSocket · initial volume provisional',receivedAt:cutoff};
 assert.equal(liveChartStatus(s,market,cutoff).connection.message,'Live');
 assert.equal(liveChartStatus(s,market,cutoff).market.text,'Topstep trading closed · market open · trading resumes in 1h 50m');
 assert.equal(liveChartStatus({...s,status:'Market closed · waiting for scheduled reopening'},market,close).connection.message,'Paused');
 assert.equal(liveChartStatus(s,market,close).market.state,'closed');
 assert.equal(liveCandleNotice(s.status),'Initial candle volume provisional');
 assert.equal(liveCandleNotice('Connected'),null);
});

test('host countdown only runs on live, supported clock-bound intraday bars',()=>{
 const {liveCountdownTimeframe}=require('./liveChartStatus');
 const live={connection:{message:'Live'},market:{state:'open'}};
 assert.equal(liveCountdownTimeframe(live,'1h'),'1h');
 assert.equal(liveCountdownTimeframe(live,'1d'),null);
 assert.equal(liveCountdownTimeframe({...live,market:{state:'closed'}},'1m'),null);
 assert.equal(liveCountdownTimeframe({...live,connection:{message:'Waiting for data'}},'1m'),null);
 assert.equal(liveCountdownTimeframe({...live,connection:{message:'Updating'}},'5m'),null);
});

test('provider daily snapshot is not labeled as a streaming candle',()=>{
 const daily={status:'Daily candles',receivedAt:now};
 assert.equal(liveChartStatus(daily,market,now+61000).connection.message,'Updating');
 assert.equal(liveChartStatus(daily,market,now+121000).connection.message,'Stale data');
});

test('native market labels count down independently of connection and retain compact status on narrow charts',()=>{
 const open=Date.parse('2026-12-07T20:00:00Z'),cutoff=Date.parse('2026-12-07T21:10:00Z'),close=Date.parse('2026-12-07T22:00:00Z'),reopen=Date.parse('2026-12-07T23:00:00Z');
 const live={status:'Connected',receivedAt:open};
 assert.deepEqual(liveChartStatus(live,market,open).market,{state:'open',text:'Market open · closes in 2h · Topstep cutoff in 1h 10m',short:'Open'});
 const flatten=liveChartStatus(live,market,cutoff-120000);
 assert.equal(flatten.market.short,'Flattening');assert.match(flatten.market.text,/cutoff in 2m/);
 const closed=liveChartStatus({status:'Market closed · waiting for scheduled reopening'},market,close);
 assert.deepEqual(closed.market,{state:'closed',text:'Market closed · scheduled open in 1h',short:'Closed'});
 assert.equal(closed.connection.message,'Paused');
 assert.equal(liveChartStatus({status:'Market closed · waiting for scheduled reopening'},market,reopen).connection.message,'Waiting for data');
 assert.match(liveChartStatus(live,market,reopen-1).market.text,/open in 1m$/);
 const lost=liveChartStatus({status:'WebSocket disconnected — relay ended'},market,close);
 assert.equal(lost.connection.message,'Disconnected');assert.equal(lost.market.state,'closed');
 assert.equal(liveChartStatus({status:'REST candles',receivedAt:close},market,close).connection.message,'Updating');
 assert.equal(liveChartStatus({status:'Connected',receivedAt:close},market,close).connection.message,'Live');
 assert.equal(liveChartStatus({status:'Last known candles · request failed'},market,open).connection.state,'error');
 assert.equal(liveChartStatus({status:'Last known candles'},market,open).connection.message,'Stale data');
});
test('daily native countdown targets Chicago session close, not UTC midnight, and honors current candle evidence',()=>{
 const {liveCountdownTimeframe}=require('./liveChartStatus');
 const seconds=s=>Date.parse(s)/1000;
 const market={instrument:'MGC',contract:{activeContract:true}},live={connection:{state:'connected',message:'Updating'},market:{state:'open'}};
 const at=Date.parse('2026-12-08T20:00Z'),label=seconds('2026-12-08T00:00Z'),start=seconds('2026-12-07T23:00Z');
 const input={market,daily:{receivedAt:at,tailTime:label},lastTime:label,at};
 assert.equal(liveCountdownTimeframe(live,'1d',input),'22h');
 assert.equal(liveCountdownTimeframe(live,'1d',{...input,lastTime:start,daily:{...input.daily,tailTime:start}}),'23h');
 assert.equal(liveCountdownTimeframe(live,'1d',{...input,at:at+120000}),null);
 assert.equal(liveCountdownTimeframe(live,'1d',{...input,daily:{...input.daily,tailUnavailable:true}}),null);
 assert.equal(liveCountdownTimeframe(live,'1d',{...input,lastTime:label-86400}),null);
 assert.equal(liveCountdownTimeframe(live,'1d',{...input,at:Date.parse('2026-12-08T23:01Z')}),null);
 assert.equal(liveCountdownTimeframe(live,'1d',{...input,market:{instrument:'OTHER',contract:{activeContract:true}}}),null);
 assert.equal(liveCountdownTimeframe({...live,market:{state:'closed'}},'1d',input),null);
 const summer=Date.parse('2026-07-06T20:00Z'),summerLabel=seconds('2026-07-06T00:00Z');
 assert.equal(liveCountdownTimeframe(live,'1d',{market,at:summer,lastTime:summerLabel,daily:{receivedAt:summer,tailTime:summerLabel}}),'21h');
});

test('replacement or throttling never presents stale chart data as live',()=>{
 const market={instrument:'MNQ'},s={receivedAt:now,status:'Market data replaced by another API session · retrying in 2s'};
 assert.equal(liveChartStatus(s,market,now).connection.message,'Reconnecting');
 assert.equal(liveCandleNotice(s.status),s.status);
 assert.equal(liveChartStatus({...s,status:'Market data replaced by another API session · reconnect manually'},market,now).connection.message,'Reconnect required');
});
