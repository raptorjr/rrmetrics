const {test}=require('node:test');
const assert=require('node:assert/strict');
const {captureOrderWatermark,observeOrderReceipt}=require('./practiceStreamReceipt');
const now=100000,generation={},accountId=7,contractId='CON.F.US.MNQ.H27',id=91;
const prior={id,accountId,contractId,type:1,side:0,status:1,size:2,limitPrice:99,fillVolume:0,parentOrderId:null,linkedOrderId:null};
const context={accountId,contractId,orders:[prior],positions:[]};
const ack={acknowledged:true,orderId:id,sentAt:now,context,command:{route:'Order/modify',body:{accountId,orderId:id,limitPrice:98}}};
const receipt={id,accountId,contractId,status:1,seq:11,updatedAt:now,receivedAt:now+200,details:{...prior,side:'Buy',limitPrice:98}};
const v={mode:'websocket',userStream:'User WebSocket connected',stale:false,baselineReady:true,unsafe:false,generation,orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0,diagnostics:{rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0,lastRelayAt:now},orderBarrier:10};
const watermark=captureOrderWatermark(v,ack),live={...v,orderBarrier:11,getOrderReceipt:()=>receipt};
test('only actual post-send matching order receipt with complete fields counts',()=>{
 assert.deepEqual(observeOrderReceipt(live,watermark,ack,now+250),{status:'matched',receiptMs:200});
 for(const change of [{seq:10},{receivedAt:now-1},{id:92},{contractId:'wrong'},{status:2},{details:{...receipt.details,fillVolume:1}},{details:{...receipt.details,size:3}},{details:{...receipt.details,linkedOrderId:1}},{details:{...receipt.details,limitPrice:97}}]){
  assert.notEqual(observeOrderReceipt({...live,getOrderReceipt:()=>({...receipt,...change})},watermark,ack,now+250).status,'matched');
 }
 const missing={...receipt.details};delete missing.linkedOrderId;
 assert.equal(observeOrderReceipt({...live,getOrderReceipt:()=>({...receipt,details:missing})},watermark,ack,now+250).status,'incomplete event fields');
 assert.equal(observeOrderReceipt({...live,generation:{}},watermark,ack,now+250).status,'stream changed or stale');
 assert.equal(observeOrderReceipt({...live,orderRejected:1},watermark,ack,now+250).status,'stream changed or stale');
 assert.equal(observeOrderReceipt({...live,getOrderReceipt:()=>null},watermark,ack,now+250).status,'awaiting post-send event');
 assert.equal(observeOrderReceipt(live,watermark,{...ack,acknowledged:false},now+250).status,'unavailable');
});
test('pending placement and terminal cancellation require exact separate receipts, not absence',()=>{
 const placed={...ack,context:{...context,orders:[]},command:{route:'Order/place',body:{accountId,contractId,type:1,side:0,size:2,limitPrice:98}}};
 assert.equal(observeOrderReceipt(live,watermark,placed,now+250).status,'matched');
 const cancelled={...ack,command:{route:'Order/cancel',body:{accountId,orderId:id}}};
 const terminal={...receipt,status:3,details:{...receipt.details,limitPrice:99}};
 assert.equal(observeOrderReceipt({...live,getOrderReceipt:()=>terminal},watermark,cancelled,now+250).status,'matched');
 assert.equal(observeOrderReceipt({...live,getOrderReceipt:()=>({...terminal,details:null})},watermark,cancelled,now+250).status,'incomplete event fields');
});

test('native target does not report an unavailable ordinary receipt as evidence of a missing event',()=>{
 const target={...ack,command:{...ack.command,nativeTargetExit:true,protectedClose:true}};
 assert.deepEqual(observeOrderReceipt(live,null,target,now+250),{status:'native target receipt not evaluated'});
 assert.deepEqual(observeOrderReceipt(live,watermark,target,now+250),{status:'native target receipt not evaluated'});
});
