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
 assert.equal(liveChartStatus(s,market,cutoff).market.text,'Topstep trading closed · market open');
 assert.equal(liveChartStatus(s,market,close).connection.message,'Market closed');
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
