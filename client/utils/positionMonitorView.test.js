const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {watchLabel,toggleAccount}=require('./positionMonitorView');
test('the switch says what the monitor is doing',()=>{
 assert.match(watchLabel({enabled:false},0),/Enable notifications/);assert.equal(watchLabel({enabled:false},1),'Off');
 assert.match(watchLabel({enabled:true,lastSeenAgoMs:null},1),/waiting/);
 assert.equal(watchLabel({enabled:true,watching:1,lastSeenAgoMs:12000},1),'On · 1 account · last checked 12 seconds ago');
 assert.match(watchLabel({enabled:true,watching:2,lastSeenAgoMs:400000},1),/2 accounts · last checked 7 minutes ago · cannot reach/);
});
test('all accounts means also new ones, and the last one stays chosen',()=>{
 const available=[{id:1},{id:2},{id:3}];
 assert.deepEqual(toggleAccount({available,accounts:null},2),[1,3]);assert.equal(toggleAccount({available,accounts:[1,3]},2),null);
 assert.equal(toggleAccount({available,accounts:[1]},1),undefined);assert.deepEqual(toggleAccount({available,accounts:[1,9]},1),[9]);
});
test('the monitor has no way to send an order',()=>{
 for(const f of ['position-monitor.ts','position-monitor-rules.ts','position-monitor-levels.ts'])assert.doesNotMatch(fs.readFileSync(__dirname+'/../../server/src/services/'+f,'utf8'),/Order\/(place|modify|cancel)|closeContract|partialClose|api\.topstepx/);
});
test('a level takes any number, with or without a minus for a loss',()=>{
 const {parseLevel,levelText,addLevel,valueText}=require('./positionMonitorView');
 for(const text of ['-1800','1800','−1800','$1800',' 1800.00 '])assert.deepEqual(parseLevel(7,'day-loss',text),{accountId:7,kind:'day-loss',amount:1800});
 assert.deepEqual(parseLevel(7,'balance-below','-1800'),{accountId:7,kind:'balance-below',amount:-1800});assert.equal(parseLevel(7,'balance-above','48200,5').amount,48200.5);
 for(const [kind,text] of [['day-loss',''],['day-loss','0'],['day-profit','-5'],['day-loss','abc'],['balance-below','1e99']])assert.equal(parseLevel(7,kind,text),null,kind+text);
 const l=parseLevel(7,'day-loss','-1800');assert.equal(levelText(l),"Today's loss reaches $1,800");assert.equal(addLevel([l],{...l}).length,1);assert.equal(addLevel([l],{...l,accountId:8}).length,2);
 assert.equal(valueText({pnl:-120.5,balance:49879.5,reason:null}),'Today -$120.50 · balance $49,879.50');assert.equal(valueText({pnl:null,balance:null,reason:'No recent price for ES.'}),'Today unknown · balance unknown · No recent price for ES.');
});
