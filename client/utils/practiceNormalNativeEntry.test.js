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

test('explicit close-one selects farthest linked stop, retains bounded price and rejects incomplete pairs',()=>{
 const {nativeCloseUnitAction}=require('./practiceNormalNativeEntry'),state={position,orders,price:100,spec:{tickSize:.25}};
 const action=nativeCloseUnitAction(state);assert.equal(action.orderId,10);assert.equal(action.price,98.25);assert.equal(action.expectedPrice,104);
 const farther=[{...orders[0],providerId:20,parentOrderId:19,linkedOrderId:21,rawPrice:105},{...orders[1],providerId:21,parentOrderId:19,rawPrice:95}];
 assert.equal(nativeCloseUnitAction({...state,position:{...position,quantity:2},orders:[...orders,...farther]}).orderId,20);
 for(const patch of [{orders:orders.slice(1)},{orders:orders.map(o=>({...o,providerStatus:8}))},{orders:orders.map(o=>({...o,linkedOrderId:null}))},{price:98}])assert.equal(nativeCloseUnitAction({...state,...patch}),null);
 const short=nativeCloseUnitAction({...state,position:{...position,direction:'short'},orders:orders.map(o=>({...o,direction:'long',rawPrice:o.providerType===1?96:102}))});assert.equal(short.price,101.75);
});

test('normal Practice native entry preserves large explicit fixed bracket distances',()=>{
 const nativeEntry={enabled:true,stopTicks:1835,targetTicks:7340};
 assert.equal(validNativeEntryPreference(nativeEntry),true);
 for(const direction of ['long','short']){
  const action=nativeEntryAction({...base,nativeEntry},{...draft,direction});
  assert.equal(action.brackets.stopTicks,1835);assert.equal(action.brackets.targetTicks,7340);
 }
});


test('ordinary coordinated MGC exit selects the accepted exact pair without quote-derived repricing or a mode switch',()=>{
 const {coordinatedNativeRequest,coordinatedNativeDraft}=require('./practiceNormalNativeEntry');
 const p={...position,entryPrice:100},state={contractId:'CON.F.US.MGC.G27',entryReady:true,position:p,orders,spec:{tickSize:.25},price:NaN};
 const close=coordinatedNativeRequest(state,1);assert.equal(close.positionId,7);assert.equal(Object.hasOwn(close,'retireTargetId'),false);assert.equal(typeof close.bookKey,'string');
 const farther=[{...orders[0],providerId:20,parentOrderId:19,linkedOrderId:21,rawPrice:105},{...orders[1],providerId:21,parentOrderId:19,rawPrice:95}];
 const two={...state,position:{...p,quantity:2},orders:[...orders,...farther]},draft={direction:'short',type:'market',quantity:1};
 const reduction=coordinatedNativeDraft(two,draft);assert.equal(reduction.retireTargetId,20);assert.notEqual(reduction.bookKey,close.bookKey);
 assert.deepEqual(coordinatedNativeDraft({...two,nativeEntry:{enabled:false}},draft),reduction);
 for(const changes of [{entryReady:false},{contractId:'CON.F.US.MNQ.G27'},{orders:two.orders.slice(1)},{orders:two.orders.map(o=>({...o,linkedOrderId:null}))},{orders:two.orders.map(o=>({...o,fillVolume:1}))},{position:{...p,quantity:3}}])assert.equal(coordinatedNativeDraft({...two,...changes},draft),null);
 for(const edit of [{direction:'long'},{type:'limit'},{quantity:3},{quantity:0}])assert.equal(coordinatedNativeDraft(two,{...draft,...edit}),null);
 assert.equal(coordinatedNativeRequest({...two,orders:two.orders.map(o=>({...o,parentOrderId:10}))},1),null);
});


test('normal full two-contract exit and opposite two-unit Market use the same exact reviewed full-close request',()=>{
 const {coordinatedNativeRequest,coordinatedNativeDraft}=require('./practiceNormalNativeEntry');
 for(const side of ['long','short']){
  const p={...position,direction:side,quantity:2,entryPrice:100},other=side==='long'?'short':'long';
  const first=orders.map(o=>({...o,direction:other,rawPrice:o.providerType===1?(side==='long'?104:96):(side==='long'?98:102)}));
  const second=first.map(o=>({...o,providerId:o.providerId+10,parentOrderId:o.parentOrderId+10,linkedOrderId:o.linkedOrderId==null?undefined:o.linkedOrderId+10,rawPrice:o.rawPrice+(o.providerType===1?1:-1)*(side==='long'?1:-1)}));
  const state={contractId:'CON.F.US.MGC.G27',entryReady:true,position:p,orders:[...first,...second],spec:{tickSize:.25},price:NaN};
  const close=coordinatedNativeRequest(state,2);assert.equal(close.quantity,2);assert.equal(close.positionId,7);assert.equal(Object.hasOwn(close,'retireTargetId'),false);
  assert.deepEqual(coordinatedNativeDraft(state,{direction:other,type:'market',quantity:2}),close);
  assert.ok(coordinatedNativeRequest(state,1).retireTargetId);
  for(const changes of [{contractId:'CON.F.US.MNQ.G27'},{orders:state.orders.slice(1)},{position:{...p,quantity:3}},{orders:state.orders.map(o=>({...o,fillVolume:1}))}])assert.equal(coordinatedNativeRequest({...state,...changes},2),null);
 }
});

test('normal ticket allows opposite two-unit Market close without permitting two-unit entry or reversal',()=>{
 const {nativeTicketDraftError}=require('./practiceNormalNativeEntry');
 const {practiceChartDraftAllowed}=require('./practiceChartMenu');
 for(const direction of ['long','short']){
  const other=direction==='long'?'short':'long',sign=direction==='long'?1:-1;
  const pair=orders.map(o=>({...o,direction:other,rawPrice:o.providerType===1?100+4*sign:100-2*sign}));
  const second=pair.map(o=>({...o,providerId:o.providerId+10,parentOrderId:o.parentOrderId+10,linkedOrderId:o.linkedOrderId==null?undefined:o.linkedOrderId+10}));
  const state={...base,contractId:'CON.F.US.MGC.G27',position:{...position,direction,quantity:2,entryPrice:100},orders:[...pair,...second],spec:{tickSize:.25},maxQuantity:3};
  const exit={direction:other,type:'market',quantity:2};
  assert.equal(nativeTicketDraftError(state,exit),'');assert.equal(practiceChartDraftAllowed(state,exit),true);
  for(const invalid of [{...exit,direction},{...exit,quantity:3},{...exit,type:'limit',price:101}]){assert.notEqual(nativeTicketDraftError(state,invalid),'');assert.equal(practiceChartDraftAllowed(state,invalid),false);}
  assert.notEqual(nativeTicketDraftError({...state,orders:state.orders.slice(1)},exit),'');
  assert.notEqual(nativeTicketDraftError({...state,contractId:'CON.F.US.MNQ.G27'},exit),'');
 }
});
