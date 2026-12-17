const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createOrderProjection}=require('./liveOrderProjection');
const contractId='CON.F.US.MNQ.H27';
const order=(price=100,updatedAt=1000)=>({id:1,contractId,side:'Buy',size:1,type:1,status:1,limitPrice:price,stopPrice:null,trailPrice:null,filledPrice:null,fillVolume:0,updatedAt});
const event=(price=100,updatedAt=1000,status=1,accountId=7)=>({id:1,contractId,accountId,status,updatedAt,order:status===1?order(price,updatedAt):null});
const snapshot=(orders=[],other=[])=>({accounts:[{id:7},{id:8}],snapshots:[{accountId:7,positions:[],orders},{accountId:8,positions:[],orders:other}],knownMarkets:{}});
test('create modify cancel immediately, account isolated and delayed in-flight REST cannot undo newer events',()=>{
 const p=createOrderProjection(),base=snapshot([],[order(200)]),barrier=p.barrier();
 p.apply(base,[event()]);assert.equal(p.project(base).snapshots[0].orders[0].limitPrice,100);
 p.apply(base,[event(101,2000)]);assert.equal(p.project(base).snapshots[0].orders[0].limitPrice,101);
 p.apply(base,[event(101,3000,3)]);assert.equal(p.project(base).snapshots[0].orders.length,0);
 const old=snapshot([order(100)],[order(200)]);p.reconcile(old,barrier);
 assert.equal(p.project(old).snapshots[0].orders.length,0);assert.equal(p.project(old).snapshots[1].orders[0].limitPrice,200);
 p.apply(old,[event(101,2000)]);assert.equal(p.project(old).snapshots[0].orders.length,0);
 p.reconcile(base,p.barrier());assert.equal(p.stats().pending,0);
});
test('post-event matching REST clears overlay; conflicts require two later polls, reset falls back to canonical snapshot',()=>{
 const p=createOrderProjection(),base=snapshot();p.apply(base,[event()]);
 p.reconcile(base,p.barrier());assert.equal(p.project(base).snapshots[0].orders.length,1);
 p.reconcile(base,p.barrier());assert.equal(p.project(base).snapshots[0].orders.length,0);assert.equal(p.stats().conflicts,1);
 p.apply(base,[event(101,2000)]);const matching=snapshot([order(101,2000)]);p.reconcile(matching,p.barrier());assert.equal(p.stats().pending,0);
 p.apply(matching,[event(102,3000)]);p.reset();assert.equal(p.project(matching),matching);
});
test('malformed or cross-account updates do not create rows; stale REST row is not resurrected by old event',()=>{
 const p=createOrderProjection(),base=snapshot([order(200,3000)]);
 p.apply(base,[event(100,1000),event(100,4000,1,9),{...event(100,4000),order:{}}]);
 assert.equal(p.project(base),base);assert.equal(p.stats().rejected,3);
});

test('suspended child transitions preserve explicit parent linkage when stream omits it',()=>{
 const p=createOrderProjection(),base=snapshot([{...order(),status:8,parentOrderId:9,linkedOrderId:10}]);
 p.apply(base,[{...event(100,2000),status:8,order:{...order(100,2000),status:8}}]);
 assert.equal(p.project(base).snapshots[0].orders[0].parentOrderId,9);
 p.apply(base,[event(100,3000)]);
 assert.equal(p.project(base).snapshots[0].orders[0].status,1);assert.equal(p.project(base).snapshots[0].orders[0].linkedOrderId,10);
});

test('raw order receipt never inherits display fields, survives matching REST and clears on stream reset',()=>{
 const p=createOrderProjection(),base=snapshot([{...order(),parentOrderId:null,linkedOrderId:null}]);
 const before=p.barrier();p.apply(base,[event(101,2000)],2500);
 const observed=p.receipt(7,1);assert.ok(observed.seq>before);assert.equal(observed.receivedAt,2500);
 assert.equal(observed.details.limitPrice,101);assert.equal(Object.hasOwn(observed.details,'linkedOrderId'),false);
 assert.equal(p.project(base).snapshots[0].orders[0].linkedOrderId,null);
 assert.equal(p.receipt(8,1),null);
 observed.details.limitPrice=999;assert.equal(p.receipt(7,1).details.limitPrice,101);
 p.reconcile(snapshot([{...order(101,2000),parentOrderId:null,linkedOrderId:null}]),p.barrier());assert.equal(p.stats().pending,0);assert.ok(p.receipt(7,1));
 p.reset();assert.equal(p.receipt(7,1),null);
});

test('post-watermark receipt enumeration is account scoped, copy only and reset bounded',()=>{
 const p=createOrderProjection(),base=snapshot(),old=p.barrier();
 p.apply(base,[event(100,1000,1,7),event(100,1000,1,8)],1100);
 const barrier=p.barrier();p.apply(base,[event(100,2000,3,7)],2100);
 const rows=p.receiptsAfter(7,barrier);
 assert.equal(rows.length,1);assert.equal(rows[0].status,3);assert.equal(rows[0].receivedAt,2100);
 assert.equal(p.receiptsAfter(8,barrier).length,0);assert.equal(p.receiptsAfter(8,old).length,1);
 rows[0].status=99;assert.equal(p.receipt(7,1).status,3);
 assert.equal(p.receiptsAfter(7,barrier+100),null);p.reset();assert.deepEqual(p.receiptsAfter(7,old),[]);
});


test('late pre-fill suspension after a newer activation does not poison the shared projection or change the receipt',()=>{
 const p=createOrderProjection(),base=snapshot();
 const suspension={...event(100,1000),status:8,order:{...order(100,1000),type:4,side:'Sell',status:8,limitPrice:null,stopPrice:null,parentOrderId:9}};
 const working={...event(100,1014),order:{...order(100,1014),type:4,side:'Sell',limitPrice:null,stopPrice:90,parentOrderId:9}};
 p.apply(base,[working]);const receipt=p.receipt(7,1),barrier=p.barrier();
 p.apply(base,[suspension]);assert.equal(p.stats().rejected,0);assert.equal(p.barrier(),barrier);assert.deepEqual(p.receipt(7,1),receipt);assert.equal(p.project(base).snapshots[0].orders[0].status,1);
 for(const patch of [{parentOrderId:10},{side:'Buy'},{size:2},{linkedOrderId:77},{fillVolume:1},{stopPrice:91}]){const before=p.stats().rejected;p.apply(base,[{...suspension,order:{...suspension.order,...patch}}]);assert.equal(p.stats().rejected,before+1);}
 const before=p.stats().rejected;p.apply(base,[{...suspension,contractId:'OTHER',order:{...suspension.order,contractId:'OTHER'}}]);assert.equal(p.stats().rejected,before+1);
 assert.deepEqual(p.receipt(7,1),receipt);
});
