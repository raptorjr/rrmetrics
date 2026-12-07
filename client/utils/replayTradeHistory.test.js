const test=require('node:test');
const assert=require('node:assert/strict');
const {replayHistoryRows,replayFillSide,historyDateMarkers,historyDateLabel}=require('./replayTradeHistory');
test('history is newest first, without mutating trades or their ordered fills',()=>{
  const fills=[{time:4,kind:'entry',direction:'long'},{time:4,kind:'exit',direction:'short'}];
  const trades=[{id:'a',exitTime:4,pnl:25,fills},{id:'b',exitTime:4,pnl:-5},{id:'c',exitTime:8,pnl:0}];
  const rows=replayHistoryRows(trades);
  assert.deepEqual(rows.map(t=>t.id),['c','b','a']);
  assert.deepEqual(trades.map(t=>t.id),['a','b','c']);
  assert.strictEqual(rows[2].fills,fills);
  assert.equal(rows[2].pnl,25);
  assert.deepEqual(replayHistoryRows([]),[]);
});
test('fill direction describes the executed side, not the round-trip side',()=>{
  assert.equal(replayFillSide({direction:'long',kind:'exit'}),'Buy');
  assert.equal(replayFillSide({direction:'short',kind:'exit'}),'Sell');
});
test('multi-market history sorts by completed reveal, not the earlier opening timestamp of a longer bar',()=>{
 const trades=[{id:'first',exitTime:90,revealedAt:100},{id:'second',exitTime:60,revealedAt:120},{id:'third',exitTime:110,revealedAt:120}];
 assert.deepEqual(replayHistoryRows(trades).map(t=>t.id),['third','second','first']);
});

test('history separators use exit trading date, repeat at page starts, and keep UTC date labels stable',()=>{
 const row=iso=>({exitTime:Date.parse(iso)/1000});
 const trades=[row('2026-12-07T23:01:00Z'),row('2026-12-07T23:00:00Z'),row('2026-12-07T22:59:59Z'),row('2026-12-07T13:00:00Z'),row('2026-12-04T15:00:00Z')];
 assert.deepEqual(historyDateMarkers(trades),['2026-12-08',null,'2026-12-07',null,'2026-12-04']);
 assert.deepEqual(historyDateMarkers(trades.slice(1,2)),['2026-12-08']);
 assert.equal(historyDateLabel('2026-12-07'),"Mon 07 Dec '26");
 assert.equal(historyDateLabel('2026-12-04'),"Fri 04 Dec '26");
 assert.equal(historyDateLabel('invalid'),'');
 assert.deepEqual(historyDateMarkers([]),[]);
 const summer=[row('2026-07-06T22:00:00Z'),row('2026-07-06T21:59:59Z')];
 assert.deepEqual(historyDateMarkers(summer),['2026-07-07','2026-07-06']);
});
