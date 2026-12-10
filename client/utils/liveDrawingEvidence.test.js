const {test}=require('node:test');const assert=require('node:assert/strict');
const {captureLiveEntryDrawings,saveLiveEntryDrawings}=require('./liveDrawingEvidence');
const scope={connectionId:'connection',accountId:7,contractId:'CON.F.US.MGC.Z6',now:()=>1000};
test('capture exact scope before submission and clone without altering order',async()=>{
 const directAction={kind:'place',side:'buy',quantity:2,type:'market'},drawings=[{id:'line',anchors:[]}];
 const observation=captureLiveEntryDrawings({...scope,directAction,capture:key=>{assert.equal(key,scope.contractId);return drawings;}});
 drawings[0].id='changed';assert.equal(observation.drawings[0].id,'line');
 let calls=0;const send=async(url,options)=>{calls++;assert.equal(url,'/api/live/entry-drawing-evidence');assert.deepEqual(JSON.parse(options.body),{...observation,orderId:42});return {ok:true};};
 assert.equal(await saveLiveEntryDrawings(observation,{acknowledged:false,orderId:42},send),false);
 assert.equal(await saveLiveEntryDrawings(observation,{acknowledged:true,orderId:null},send),false);
 assert.equal(await saveLiveEntryDrawings(observation,{acknowledged:true,orderId:42},send),true);assert.equal(calls,1);
 assert.equal(await saveLiveEntryDrawings(observation,{acknowledged:true,orderId:42},async()=>{throw Error('offline');}),false);
 assert.deepEqual(directAction,{kind:'place',side:'buy',quantity:2,type:'market'});
});
test('exclude other routes, cross-account tickets, missing and oversized charts',()=>{
 const capture=()=>[],ticket={route:'Order/place',body:{accountId:7,contractId:scope.contractId,side:1,size:3}};
 assert.deepEqual(captureLiveEntryDrawings({...scope,ticket,capture}).drawings,[]);
 for(const options of [{ticket:{...ticket,body:{...ticket.body,accountId:8}}},{directAction:{kind:'close'}},{ticket,capture:()=>null},{ticket,capture:()=>[{text:'x'.repeat(33000)}]}]){
  assert.equal(captureLiveEntryDrawings({...scope,capture,...options}),null);
 }
});

test('optional original indicator settings are captured without mutating the active chart',()=>{
 const setup={indicators:[{id:'ema',instanceId:'i',params:{period:21}}],timeframe:'5m'};
 const observation=captureLiveEntryDrawings({...scope,directAction:{kind:'place',side:'buy',quantity:1},capture:()=>({drawings:[],chartSetup:setup})});
 setup.indicators[0].params.period=10;assert.equal(observation.chartSetup.indicators[0].params.period,21);
});
