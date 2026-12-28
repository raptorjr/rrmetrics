const {test}=require('node:test');const assert=require('node:assert/strict');const {liveHistoryWarnings}=require('./liveHistoryWarnings');
const pane=(index,history)=>({index,symbol:index?'MNQ':'MGC',timeframe:index?'5m':'1m',history});
test('normal representative history and unrequested older minute history are silent',()=>{
 assert.deepEqual(liveHistoryWarnings([pane(0,{}),pane(1,{representativeStatus:'representative'})]).issues,[]);
});
test('all affected panes are included, failures take priority over loading',()=>{
 const result=liveHistoryWarnings([pane(0,{initialPending:true}),pane(1,{error:'raw upstream secret',missingDays:1,representativeStatus:'exact-only',tailUnavailable:true})]);
 assert.equal(result.label,'History unavailable');assert.equal(result.issues.length,2);
 assert.deepEqual(result.issues[0],{pane:1,symbol:'MGC',timeframe:'1m',details:['History loading']});
 assert.ok(result.issues[1].details.includes('Exact delivery only — no valid rollover evidence'));
 assert.ok(result.issues[1].details.includes('1 missing weekday labels (not exchange holidays)'));
 assert.ok(!JSON.stringify(result).includes('raw upstream secret'));
});
test('connection recovery is not mistaken for an archive failure',()=>{
 assert.equal(liveHistoryWarnings([{...pane(0,{}),candleNotice:'Market data replaced · retrying in 2s'}]).issues.length,0);
 assert.equal(liveHistoryWarnings([{...pane(0,{}),candleNotice:'Initial candle not verified'}]).issues.length,1);
});

test('reaching the start of the stored history is not a notice',()=>{
 assert.deepEqual(liveHistoryWarnings([{index:0,symbol:'MGCG7',timeframe:'1d',history:{exhausted:true,missingDays:0}}]).issues,[]);
});
