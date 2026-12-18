const {test}=require('node:test');const assert=require('node:assert/strict');
const {restoredLiveTicket,choosePresets,validPresets,createOrderTicketPreferencesClient}=require('./orderTicketPreferences');
test('live ticket restores quantity and type by root without price or invalid quantity; shared presets preserve disabled large values',()=>{
 const settings={presets:[1,5,15,100,150],live:{MGC:{quantity:150,orderType:'limit',orderPrice:3800},GC:{quantity:150,orderType:'stop_market'}}};
 assert.deepEqual(restoredLiveTicket(settings,'MGC',150),{quantity:150,orderType:'limit',presets:settings.presets});
 assert.deepEqual(restoredLiveTicket(settings,'GC',15),{quantity:1,orderType:'stop_market',presets:settings.presets});
 assert.equal(restoredLiveTicket(settings,'MNQ',150).quantity,1);
 assert.deepEqual(choosePresets(settings,[1,2,3,4,5]),settings.presets);
 assert.deepEqual(choosePresets({},[1,2,3,4,5]),[1,2,3,4,5]);
 assert.equal(validPresets([1,2,3,4,151]),false);
});
test('preference writes serialize and remount read waits for outstanding writes; failure does not poison queue',async()=>{
 const client=createOrderTicketPreferencesClient();let stored={},release;const gate=new Promise(r=>release=r),calls=[];
 const request=async(url,options)=>{assert.equal(url,'/api/backtesting/order-ticket-preferences');if(options.method==='PUT'){const p=JSON.parse(options.body);calls.push(p);if(p.draft?.quantity===2)await gate;if(p.draft?.quantity===3)return {ok:false};stored={...stored,...p};}else calls.push('get');return {ok:true,json:async()=>({settings:stored})};};
 const first=client.save(request,{instrument:'MGC',draft:{quantity:2}}),second=client.save(request,{instrument:'MGC',draft:{quantity:3}}),third=client.save(request,{instrument:'MGC',draft:{quantity:4}}),loaded=client.load(request);
 const rejected=assert.rejects(second);release();await first;await rejected;await third;assert.equal((await loaded).draft.quantity,4);assert.equal(calls.at(-1),'get');
});

test('suspended preference reads release the ticket and never replay a save',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const client=createOrderTicketPreferencesClient();
 let reads=0;
 const request=async(url,options)=>{
  assert.equal(options.method,undefined);
  return {ok:true,json:()=>++reads===1?new Promise(()=>{}):Promise.resolve({settings:{live:{MGC:{quantity:4,orderType:'limit'}}}})};
 };
 const first=client.load(request);
 await new Promise(resolve=>setImmediate(resolve));
 t.mock.timers.tick(10000);
 await assert.rejects(first,{code:'RR_TIMEOUT'});
 const restored=restoredLiveTicket(await client.load(request),'MGC',10);
 assert.equal(restored.quantity,4);assert.equal(restored.orderType,'limit');assert.equal(reads,2);
});

test('native bracket preference restores only explicit validated distances, never provider attestation',()=>{const {restoredNativeEntry}=require('./orderTicketPreferences');const cfg={enabled:true,stopTicks:20,targetTicks:40};assert.deepEqual(restoredNativeEntry({live:{MGC:{nativeEntry:cfg}}},'MGC'),cfg);assert.equal(restoredNativeEntry({live:{MGC:{nativeEntry:{...cfg,confirmed:true}}}},'MGC'),null);assert.equal(restoredNativeEntry({live:{MGC:{nativeEntry:{...cfg,stopTicks:0}}}},'MGC'),null);});

test('large fixed native distances restore without truncation',()=>{const {restoredNativeEntry}=require('./orderTicketPreferences');const cfg={enabled:true,stopTicks:1835,targetTicks:7340};assert.deepEqual(restoredNativeEntry({live:{MGC:{nativeEntry:cfg}}},'MGC'),cfg);});


test('restored Practice scenario is historical data only and invalid or mismatched saved records are ignored',()=>{
 const {restoredPracticeScenario}=require('./orderTicketPreferences'),{SAMPLE}=require('./practiceAutomatedScenario');
 const record={source:SAMPLE,result:null};assert.deepEqual(restoredPracticeScenario({practiceScenario:record}),record);
 const result={schema:'rr-practice-automated-result-v1',name:'Market entry and close baseline',status:'passed',steps:[]};
 assert.deepEqual(restoredPracticeScenario({practiceScenario:{...record,result}}),{...record,result});
 for(const bad of [undefined,{source:'bad',result:null}])assert.equal(restoredPracticeScenario({practiceScenario:bad}),null);
 // An unusable diagnostic result is dropped on its own; the owner's JSON stays.
 for(const unusable of [undefined,{...result,status:'running'},{...result,name:'different'},{schema:'future'}])assert.deepEqual(restoredPracticeScenario({practiceScenario:{source:SAMPLE,result:unusable}}),record);
 // A suite restores with its own suite result; a single-scenario result does not fit it.
 const {SUITE_SAMPLE}=require('./practiceAutomatedSuite'),suite={source:SUITE_SAMPLE,result:null};
 const suiteResult={schema:'rr-practice-automated-suite-result-v1',name:'Ordinary order lifecycle',status:'stopped',scenarios:[{...result,steps:[]}]};
 assert.deepEqual(restoredPracticeScenario({practiceScenario:{...suite,result:suiteResult}}),{...suite,result:suiteResult});
 for(const unusable of [result,{...suiteResult,name:'x'},{...suiteResult,scenarios:[{}]},{...suiteResult,status:'running'}])assert.deepEqual(restoredPracticeScenario({practiceScenario:{...suite,result:unusable}}),suite);
});
