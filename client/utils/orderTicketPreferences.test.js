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
