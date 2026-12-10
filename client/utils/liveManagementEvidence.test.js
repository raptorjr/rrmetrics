const {test}=require('node:test');const assert=require('node:assert/strict');
const {selectManagementAnchor,recordManagementObservation}=require('./liveManagementEvidence');
const now=100000,position={marketKey:'CON.F.US.MGC.Z6',providerId:19,direction:'long',quantity:2,entryPrice:4000};
const anchor={key:'a'.repeat(64),accountId:7,contractId:position.marketKey,providerPositionId:19,quantity:2,averagePrice:4000,historyAt:now-1000};
test('only fresh exact physical account and position snapshot allows observation',()=>{
 assert.equal(selectManagementAnchor([anchor],7,position,now),anchor);
 for(const p of [{...position,providerId:20},{...position,quantity:1},{...position,direction:'short'},{...position,entryPrice:4001},null])assert.equal(selectManagementAnchor([anchor],7,p,now),null);
 assert.equal(selectManagementAnchor([anchor],8,position,now),null);
 assert.equal(selectManagementAnchor([anchor],7,position,now+30001),null);
 assert.equal(selectManagementAnchor([anchor,anchor],7,position,now),null);
});
test('manual management and exit observation sends local metadata only',async()=>{
 const strategy={id:'s',version:1,definition:{conditions:[{id:'m',section:'management'},{id:'e',section:'exit'},{id:'x',section:'entry'}]}};
 const observed={id:'o',observedAt:now,conditionId:'e',answer:'unknown'};
 const request=async(url,options)=>{assert.equal(url,'/api/live/management-observation');assert.deepEqual(JSON.parse(options.body),{connectionId:'c',accountId:7,anchorKey:anchor.key,observation:{strategyId:'s',version:1,conditionId:'e',answer:'unknown'}});return {ok:true,json:async()=>({observation:observed})};};
 assert.equal(await recordManagementObservation(request,'c',7,anchor,strategy,'e','unknown'),observed);
 await assert.rejects(recordManagementObservation(request,'c',7,anchor,strategy,'x','yes'));
 await assert.rejects(recordManagementObservation(async()=>({ok:false,json:async()=>({error:'Stale'})}),'c',7,anchor,strategy,'m','yes'),/Stale/);
});
