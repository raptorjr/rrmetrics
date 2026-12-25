const {test}=require('node:test');
const assert=require('node:assert/strict');
const {alertWarnings,levelName,shortDate}=require('./alertView');
const source={id:'one',enabled:true,monitoringEnabled:true,monitorState:'listening'},armed=[{status:'armed',source_id:'one'}],ok={liveEnabled:true,schedulerStarted:true,devices:1,sources:[source],alerts:armed};
const keys=(data,account)=>alertWarnings(data,account).map(w=>w.key+(w.action?'>'+w.action:''));
test('a warning appears only when an alert the user counts on cannot reach them',()=>{
 assert.deepEqual(keys(null,null),[]);assert.deepEqual(keys(ok),[]);
 for(const monitorState of ['connecting','idle'])assert.deepEqual(keys({...ok,sources:[{...source,monitorState}]}),[]);
 assert.deepEqual(keys({...ok,sources:[{...source,monitoringEnabled:false}]}),['start:one>start']);
 assert.deepEqual(keys({...ok,sources:[{...source,monitoringEnabled:false}],alerts:[{status:'paused',source_id:'one'}]}),[]);
 for(const monitorState of ['retry','unavailable'])assert.deepEqual(keys({...ok,sources:[{...source,monitorState}]}),['feed:one']);
 assert.deepEqual(keys({...ok,liveEnabled:false}),['live']);assert.deepEqual(keys({...ok,sources:[{...source,enabled:false}]}),['source:one']);
 assert.deepEqual(keys({...ok,devices:0}),['devices>settings']);assert.deepEqual(keys({...ok,devices:0,alerts:[]}),[]);
 assert.deepEqual(keys({...ok,devices:0,alerts:[]},{sources:[{id:'one',enabled:true,lastSeenAgoMs:null}]}),['devices>settings']);
 assert.deepEqual(keys(ok,{sources:[{id:'one',enabled:true,lastSeenAgoMs:201000}]}),['account:one']);assert.deepEqual(keys(ok,{sources:[{id:'one',enabled:false,lastSeenAgoMs:201000}]}),[]);
});
test('account alerts read as one line',()=>{
 assert.equal(levelName('Practice',{kind:'day-loss',amount:1800}),'Practice day at -$1,800');assert.equal(levelName('Practice',{kind:'day-profit',amount:500}),'Practice day at $500');
 assert.equal(levelName('50K',{kind:'balance-below',amount:48000}),'50K balance down to $48,000');assert.equal(shortDate(5,()=>'24 Dec'),'Last 24 Dec');assert.equal(shortDate(null,()=>'x'),'');
});
