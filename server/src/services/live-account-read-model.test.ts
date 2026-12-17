import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LiveAccountReadModel} from './live-account-read-model';
const at=Date.parse('2026-12-15T12:00:00Z'),stamp=new Date(at).toISOString(),contractId='CON.F.US.MGC.G27';
const account={id:7,name:'PRACTICE',balance:10000,canTrade:true,monitored:true,practiceEligible:true};
const history={accountId:7,startAt:at-86400000,endAt:at,receivedAt:at,trades:[],error:null,truncated:false};
const raw=()=>({accounts:[{...account}],snapshots:[{accountId:7,orders:[],positions:[],error:null}],histories:[{...history}],history:{...history},accountReceivedAt:at});
const order={id:42,accountId:7,contractId,updateTimestamp:stamp,status:1,type:1,side:0,size:1,limitPrice:100,fillVolume:0,parentOrderId:null,linkedOrderId:null};
const position={id:12,accountId:7,contractId,creationTimestamp:stamp,type:1,size:1,averagePrice:100};
const trade={id:22,accountId:7,contractId,creationTimestamp:stamp,orderId:42,size:1,price:100,side:0,voided:false,profitAndLoss:null,fees:1,commissions:0};
test('valid detached User Hub updates feed a fresh client without changing raw execution evidence',()=>{
 const baseline=raw(),m=new LiveAccountReadModel(baseline);
 assert.equal(m.event('GatewayUserOrder',[{data:order}]),true);
 assert.equal(m.event('GatewayUserPosition',[position]),true);
 assert.equal(m.event('GatewayUserAccount',[{id:7,name:'PRACTICE',balance:10010,canTrade:true,isVisible:true,simulated:true}]),true);
 assert.equal(m.event('GatewayUserTrade',[trade]),true);
 const view=m.project();
 assert.equal(view.accounts[0].balance,10010);assert.equal(view.snapshots[0].orders[0].id,42);assert.equal(view.snapshots[0].positions[0].id,12);assert.equal(view.histories[0].trades[0].id,22);
 assert.equal(view.accountReceivedAt,at);assert.ok(m.safe());assert.equal(baseline.accounts[0].balance,10000);assert.deepEqual(baseline.snapshots[0].orders,[]);
 assert.equal(m.event('GatewayUserOrder',[{...order,status:3,updateTimestamp:new Date(at+1000).toISOString()}]),true);
 assert.equal(m.event('GatewayUserPosition',[{...position,size:0}]),true);
 assert.deepEqual(m.project().snapshots[0].orders,[]);assert.deepEqual(m.project().snapshots[0].positions,[]);
});
test('events arriving during a provider read survive reconciliation; unknown account cannot be promoted',()=>{
 const baseline=raw(),m=new LiveAccountReadModel(baseline),barrier=m.barrier();
 assert.ok(m.event('GatewayUserOrder',[order]));
 m.publish(raw(),barrier);
 assert.equal(m.project().snapshots[0].orders.length,1);
 assert.equal(m.event('GatewayUserAccount',[{id:99,name:'PRACTICE',balance:10000,canTrade:true,isVisible:true,simulated:true}]),false);
 assert.equal(m.safe(),false);assert.equal(m.project().accounts.length,1);
 const next=m.barrier();m.publish(raw(),next);assert.ok(m.safe());
 assert.equal(m.event('GatewayUserAccount',[{id:7,name:'PRACTICE',balance:10000,canTrade:false,isVisible:true,simulated:true}]),true);
 assert.equal(m.project().accounts[0].practiceEligible,false);
});

test('unpriced suspended fixed OCO children followed by valid activation do not invalidate the managed read model',()=>{
 const baseline=raw(),m=new LiveAccountReadModel(baseline);
 const tp={...order,id:101,side:1,status:8,parentOrderId:100,linkedOrderId:102,limitPrice:undefined,stopPrice:undefined,trailPrice:100};
 const sl={...tp,id:102,type:4,linkedOrderId:undefined};
 assert.ok(m.event('GatewayUserOrder',[tp]));assert.ok(m.event('GatewayUserOrder',[sl]));
 assert.ok(m.safe());assert.deepEqual(m.project().snapshots[0].orders.map((o:any)=>[o.status,o.limitPrice,o.stopPrice]),[[8,null,null],[8,null,null]]);
 assert.ok(m.event('GatewayUserOrder',[{...tp,status:1,limitPrice:110}]));assert.ok(m.event('GatewayUserOrder',[{...sl,status:1,stopPrice:90}]));assert.ok(m.event('GatewayUserPosition',[position]));
 assert.ok(m.safe());assert.equal(m.project().snapshots[0].orders.length,2);assert.deepEqual(m.project().snapshots[0].orders.map((o:any)=>o.status),[1,1]);
 assert.deepEqual(baseline.snapshots[0].orders,[]);
 assert.equal(m.event('GatewayUserOrder',[{...tp,status:1}]),false);assert.equal(m.safe(),false);
});

test('wrapped trade events do not poison managed account readiness; malformed events retain fixed fault categories',()=>{
 const m=new LiveAccountReadModel(raw());assert.ok(m.event('GatewayUserTrade',[{data:trade}]));assert.ok(m.safe());assert.equal(m.fault(),null);
 assert.equal(m.project().histories[0].trades.length,1);
 assert.equal(m.event('GatewayUserTrade',[{data:{...trade,accountId:99}}]),false);assert.equal(m.fault(),'trade-event');assert.equal(m.safe(),false);
 m.publish(raw(),m.barrier());assert.equal(m.fault(),null);assert.ok(m.safe());
});


test('late strictly older native suspension in activation burst does not invalidate managed readiness',()=>{
 const m=new LiveAccountReadModel(raw());const sl={...order,id:102,type:4,side:1,status:8,parentOrderId:100,linkedOrderId:undefined,limitPrice:undefined,stopPrice:undefined,trailPrice:100};
 const active={...sl,status:1,stopPrice:90,updateTimestamp:new Date(at+14).toISOString()};
 assert.ok(m.event('GatewayUserOrder',[active]));const barrier=m.barrier();assert.ok(m.event('GatewayUserOrder',[sl]));assert.ok(m.safe());assert.equal(m.fault(),null);assert.deepEqual(m.barrier(),barrier);assert.equal(m.project().snapshots[0].orders[0].status,1);
 assert.equal(m.event('GatewayUserOrder',[{...sl,parentOrderId:999}]),false);assert.equal(m.safe(),false);assert.equal(m.fault(),'order-event');
});
