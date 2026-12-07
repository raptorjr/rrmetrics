import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectUserMirror,createUserMirrorEvents,normalizeMonitorIds,normalizeStreamOrder} from './ProjectXUserMirror';
test('one User hub subscribes to all monitored accounts, with no login or market calls',async()=>{
 const calls:unknown[]=[];let opened=0,closed=false;
 const hub=await connectUserMirror('fixture',[7,8],new AbortController().signal,()=>{},async(token)=>{
  assert.equal(token,'fixture');opened++;
  return {invoke:async(method,args)=>{calls.push([method,args]);},close:()=>{closed=true;},isOpen:()=>!closed};
 });
 assert.equal(opened,1);
 assert.deepEqual(calls,[['SubscribeAccounts',undefined],['SubscribeOrders',[7]],['SubscribePositions',[7]],['SubscribeTrades',[7]],['SubscribeOrders',[8]],['SubscribePositions',[8]],['SubscribeTrades',[8]]]);
 hub.close();assert.ok(closed);
});
test('failed subscription closes hub; stream corrections preserve account/trade identity and voids',async()=>{
 let closed=false;
 await assert.rejects(connectUserMirror('fixture',[7],new AbortController().signal,()=>{},async()=>({invoke:async()=>{throw Error('rejected');},close:()=>{closed=true;},isOpen:()=>true})));
 assert.ok(closed);
 const events=createUserMirrorEvents([7,8]);
 const trade={id:1,accountId:7,contractId:'CON.MNQ',creationTimestamp:'2026-12-04T13:00:00Z',price:20000,profitAndLoss:null,fees:1,commissions:0,side:0,size:1,voided:false,orderId:10,fillId:null};
 events.event('GatewayUserTrade',[trade]);events.event('GatewayUserTrade',[trade]);
 events.event('GatewayUserTrade',[{...trade,price:20001,voided:true}]);
 events.event('GatewayUserTrade',[{...trade,accountId:8}]);
 events.event('GatewayUserTrade',[{...trade,accountId:9}]);
 events.event('GatewayUserOrder',[]);
 let batch=events.drain();assert.equal(batch.count,6);assert.equal(batch.rejectedTrades,1);assert.equal(batch.trades.length,2);
 assert.equal(batch.trades[0].voided,true);assert.equal(batch.trades[0].price,20001);assert.equal(batch.dirty,true);
 batch=events.drain();assert.equal(batch.dirty,false);assert.deepEqual(batch.trades,[]);
 events.event('GatewayLogout',[]);assert.ok(events.revoked());
 assert.equal(normalizeMonitorIds(null),null);assert.deepEqual(normalizeMonitorIds([]),[]);assert.equal(normalizeMonitorIds([7,7]),undefined);
});

test('User hub diagnostic counts are cumulative, typed, and never expose raw unknown names or payloads',()=>{
 const events=createUserMirrorEvents([7,8]);
 const first=events.drain();assert.deepEqual(first.diagnostics,{counts:{account:0,order:0,position:0,trade:0},lastEventKind:null,unrecognizedCount:0,subscribedAccountCount:2});
 events.event('GatewayUserAccount',[{secret:'private'}]);
 events.event('GatewayUserOrder',[{}]);events.event('GatewayUserOrder',[{}]);
 events.event('GatewayUserPosition',[{}]);events.event('GatewayUserTrade',[{}]);
 events.event('unknown-secret-target',[{secret:'private'}]);events.event('__proto__',[]);
 const batch=events.drain();assert.equal(batch.count,5);assert.equal(batch.rejectedTrades,1);assert.ok(batch.lastEventAt);
 assert.deepEqual(batch.diagnostics,{counts:{account:1,order:2,position:1,trade:1},lastEventKind:'trade',unrecognizedCount:2,subscribedAccountCount:2});
 assert.equal(batch.dirty,true);assert.ok(!JSON.stringify(batch).includes('secret'));
 const heartbeat=events.drain();assert.equal(heartbeat.dirty,false);assert.deepEqual(heartbeat.diagnostics,batch.diagnostics);
 assert.equal(heartbeat.lastEventAt,batch.lastEventAt);
 assert.equal(first.diagnostics.counts.order,0);
});

test('validates documented order updates and terminal events, scoped to monitored accounts',()=>{
 const allowed=new Set([7]),o={id:1,accountId:7,contractId:'CON.F.US.MNQ.H27',updateTimestamp:'2026-12-07T20:00:00Z',type:1,side:0,size:1,status:1,limitPrice:20000,stopPrice:null,fillVolume:0};
 const event=normalizeStreamOrder([o],allowed);assert.equal(event?.order?.limitPrice,20000);assert.equal(event?.order?.side,'Buy');
 assert.equal(normalizeStreamOrder([{...o,status:3}],allowed)?.order,null);
 assert.equal(normalizeStreamOrder([{...o,accountId:8}],allowed),null);assert.equal(normalizeStreamOrder([{...o,limitPrice:null}],allowed),null);assert.equal(normalizeStreamOrder([{...o,status:0}],allowed),null);
 const events=createUserMirrorEvents([7]);events.event('GatewayUserOrder',[o]);events.event('GatewayUserOrder',[{...o,status:3}]);events.event('GatewayUserOrder',[{...o,accountId:8}]);
 const batch=events.drain();assert.equal(batch.orders.length,2);assert.equal(batch.rejectedOrders,1);assert.equal(batch.orders[1].order,null);assert.deepEqual(events.drain().orders,[]);
});

test('order rejection evidence records only known field types and bounded samples, never values or arbitrary names',()=>{
 const events=createUserMirrorEvents([7]);
 for(let i=0;i<5;i++)events.event('GatewayUserOrder',[{id:'private-id',accountId:999,contractId:'private-contract',updateTimestamp:null,privateKey:'private-value',data:{id:1,secret:'private-secret'}}]);
 const batch=events.drain();assert.equal(batch.rejectedOrders,5);assert.equal(batch.orderRejectionSamples.length,3);
 const sample=batch.orderRejectionSamples[0];assert.ok(sample.reasons.includes('id'));assert.ok(sample.reasons.includes('accountScope'));assert.ok(sample.reasons.includes('updateTimestamp'));assert.equal(sample.argumentCount,1);assert.equal(sample.arguments[0].kind,'object');assert.equal(sample.nested.data.kind,'object');assert.ok(!JSON.stringify(sample).includes('private'));assert.ok(!JSON.stringify(sample).includes('999'));
 assert.deepEqual(events.drain().orderRejectionSamples,batch.orderRejectionSamples);
 events.event('GatewayUserOrder',[7,{id:1}]);assert.deepEqual(events.drain().orderRejectionSamples.at(-1)?.reasons,['argumentShape']);
});
