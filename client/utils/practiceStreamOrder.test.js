const {test}=require('node:test');
const assert=require('node:assert/strict');
const {streamFinishedOrder}=require('./practiceStreamOrder');
const at=Date.UTC(2026,11,28,13,38);
const view=(receipt,more={})=>({mode:'websocket',userStream:'User WebSocket connected',unsafe:false,getOrderReceipt:(a,o)=>receipt&&a===receipt.accountId&&o===receipt.id?receipt:null,...more});
const filled={accountId:7,id:5,status:2,updatedAt:at,details:{fillVolume:1}};
test('a fill the whole stream reported is returned with its time',()=>{
 assert.deepEqual(streamFinishedOrder(view(filled),7,5),{id:5,status:2,fillVolume:1,updateTimestamp:new Date(at).toISOString()});
 assert.deepEqual(streamFinishedOrder(view({...filled,status:3,details:null}),7,5),{id:5,status:3,fillVolume:0,updateTimestamp:new Date(at).toISOString()});
});
test('anything uncertain sends the engine to TopstepX',()=>{
 for(const v of [null,view(filled,{unsafe:true}),view(filled,{userStream:'disconnected'}),view(filled,{mode:'sse'}),view({...filled,status:1}),view({...filled,details:{}}),view({...filled,details:{fillVolume:0}}),view({...filled,updatedAt:NaN}),view(null)])assert.equal(streamFinishedOrder(v,7,5),null);
 assert.equal(streamFinishedOrder(view(filled),8,5),null,'another account');
 assert.equal(streamFinishedOrder({...view(filled),getOrderReceipt:()=>{throw Error('x');}},7,5),null);
});
