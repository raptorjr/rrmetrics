const {test}=require('node:test');
const assert=require('node:assert/strict');
const {comparePracticeStream}=require('./practiceStreamComparison');
const now=100000,accountId=7,contractId='CON.F.US.MNQ.H27';
const raw={id:91,accountId,contractId,side:0,type:1,status:1,size:2,limitPrice:99,stopPrice:null,trailPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null};
const context={accountId,contractId,orders:[raw],positions:[]};
const row={accountId,receivedAt:now-2000,orderCoverage:'complete',orders:[{...raw,side:'Buy'}],positions:[]};
const view={mode:'websocket',userStream:'User WebSocket connected',stale:false,snapshot:{snapshots:[row]},diagnostics:{lastRelayAt:now-100,rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0},orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0};
test('shadow report matches the entire normalized account book, without reporting any trading data',()=>{
 assert.deepEqual(comparePracticeStream(view,context,now),{status:'matched',ageMs:2000,relayAgeMs:100});
 for(const change of [{size:3},{limitPrice:98},{linkedOrderId:80},{status:8},{contractId:'CON.F.US.MGC.H27'}])assert.equal(comparePracticeStream(view,{...context,orders:[{...raw,...change}]},now).status,'different');
 assert.equal(comparePracticeStream(view,{...context,positions:[{id:8,contractId,type:1,size:1,averagePrice:100}]},now).status,'different');
});
test('unavailable, incomplete and stale stream state is never counted as matching',()=>{
 assert.equal(comparePracticeStream({...view,mode:'rest'},context,now).status,'stream unavailable');
 assert.equal(comparePracticeStream({...view,stale:true},context,now).status,'stream unavailable');
 assert.equal(comparePracticeStream(view,context,now+31000).status,'stream stale');
 for(const change of [{orderCoverage:'open-only'},{orders:[{...row.orders[0],linkedOrderId:undefined,fillVolume:null}]},{error:'Unavailable'}])assert.equal(comparePracticeStream({...view,snapshot:{snapshots:[{...row,...change}]}},context,now).status,'stream incomplete');
 assert.equal(comparePracticeStream({...view,orderConflicts:1},context,now).status,'stream incomplete');
 assert.equal(comparePracticeStream({...view,diagnostics:{...view.diagnostics,rejectedPositions:1}},context,now).status,'stream incomplete');
 assert.equal(comparePracticeStream(view,{...context,accountId:8},now).status,'stream stale');
});

test('incomplete stream reports specific reasons without making any unsafe book eligible',()=>{
 const missing={...view,diagnostics:{...view.diagnostics,rejectedPositions:undefined},orderRejected:2};
 assert.deepEqual(comparePracticeStream(missing,context,now).reasons,['provider-position-rejections-unknown','projection-order-rejections']);
 const changed={...row,orders:[{...row.orders[0],fillVolume:null}]};delete changed.orders[0].linkedOrderId;
 assert.deepEqual(comparePracticeStream({...view,snapshot:{snapshots:[changed]}},context,now).reasons,['order-link-fields','missing-linked-field','order-fill-volume']);
});
