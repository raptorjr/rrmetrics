const {test}=require('node:test');const assert=require('node:assert/strict');const {nativeEntryAction,validNativeEntryPreference}=require('./practiceNormalNativeEntry');
const config={enabled:true,stopTicks:20,targetTicks:40},draft={direction:'long',type:'market',quantity:1};
const base={entryReady:true,nativeEntryConfirmed:true,nativeEntry:config,price:100,maxQuantity:3,position:null,orders:[]};
const position={providerId:7,direction:'long',quantity:1};
const orders=[{providerId:10,parentOrderId:9,providerType:1,providerStatus:1,quantity:1,fillVolume:0,direction:'short',rawPrice:104,linkedOrderId:11},{providerId:11,parentOrderId:9,providerType:4,providerStatus:1,quantity:1,fillVolume:0,direction:'short',rawPrice:98}];
test('normal protected entry and same-side add map one gesture to one exact native command',()=>{
 assert.deepEqual(nativeEntryAction(base,draft),{kind:'nativeUnitEntry',type:'market',quantity:1,side:'buy',brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:20,targetTicks:40},nativeBracketConfirmed:true});
 assert.equal(nativeEntryAction(base,{...draft,direction:'short'}).side,'sell');
 assert.equal(nativeEntryAction({...base,position,orders},draft).positionId,7);
});
test('invalid, opposite, stale, larger or incomplete protected drafts never fall through to ordinary entry',()=>{
 for(const changes of [{entryReady:false},{nativeEntryConfirmed:false},{nativeEntry:{...config,stopTicks:0}},{nativeEntry:{...config,enabled:false}},{position,orders:[]},{position,orders:orders.map(o=>({...o,linkedOrderId:null}))},{position:{...position,quantity:3},orders},{position,orders:orders.map(o=>({...o,fillVolume:1}))}])assert.equal(nativeEntryAction({...base,...changes},draft),null);
 for(const edit of [{quantity:2},{type:'limit'},{direction:'short'}])assert.equal(nativeEntryAction({...base,position,orders},{...draft,...edit}),null);
 assert.equal(validNativeEntryPreference({...config,confirmed:true}),false);
});
