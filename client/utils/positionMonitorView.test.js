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
 for(const f of ['position-monitor.ts','position-monitor-rules.ts'])assert.doesNotMatch(fs.readFileSync(__dirname+'/../../server/src/services/'+f,'utf8'),/Order\/(place|modify|cancel)|closeContract|partialClose|api\.topstepx/);
});
