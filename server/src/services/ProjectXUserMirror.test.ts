import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectUserMirror,createUserMirrorEvents,normalizeMonitorIds,normalizeStreamOrder,normalizeStreamPosition,normalizeStreamTrade,createUserRelayWake} from './ProjectXUserMirror';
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
 const sample=batch.orderRejectionSamples[0];assert.deepEqual(sample.reasons,['ambiguousEnvelope']);assert.equal(sample.argumentCount,1);assert.equal(sample.arguments[0].kind,'object');assert.equal(sample.nested.data.kind,'object');assert.ok(!JSON.stringify(sample).includes('private'));assert.ok(!JSON.stringify(sample).includes('999'));
 assert.deepEqual(events.drain().orderRejectionSamples,batch.orderRejectionSamples);
 events.event('GatewayUserOrder',[7,{id:1}]);assert.deepEqual(events.drain().orderRejectionSamples.at(-1)?.reasons,['argumentShape']);
});

test('observed data envelope projects stop creation, price modification and terminal cancellation without REST',()=>{
 const events=createUserMirrorEvents([7]),allowed=new Set([7]);
 // Shape reconstructed from the user's sanitized Practice report; values are fixtures.
 const row={id:42,accountId:7,contractId:'CON.F.US.MGC.G27',symbolId:'F.US.MGC',creationTimestamp:'2026-12-09T13:00:00Z',updateTimestamp:'2026-12-09T13:00:00Z',status:1,type:4,side:0,size:1,stopPrice:3800.1,fillVolume:0};
 const wrap=(data:unknown)=>[{data,fixtureMetadata:'not relayed'}];
 assert.deepEqual(normalizeStreamOrder(wrap(row),allowed),normalizeStreamOrder([row],allowed));
 events.event('GatewayUserOrder',wrap(row));
 let batch=events.drain();
 assert.equal(batch.orders.length,1);assert.equal(batch.rejectedOrders,0);assert.equal(batch.orders[0].order?.stopPrice,3800.1);assert.equal(batch.orders[0].order?.limitPrice,null);
 assert.ok(!JSON.stringify(batch).includes('fixtureMetadata'));
 events.event('GatewayUserOrder',wrap({...row,stopPrice:3801.1,updateTimestamp:'2026-12-09T13:00:01Z'}));
 batch=events.drain();assert.equal(batch.orders[0].order?.stopPrice,3801.1);
 events.event('GatewayUserOrder',wrap({...row,status:3,updateTimestamp:'2026-12-09T13:00:02Z'}));
 batch=events.drain();assert.equal(batch.orders[0].order,null);assert.equal(batch.orders[0].status,3);assert.equal(batch.rejectedOrders,0);
});
test('wrapped order still requires exact valid identity, status and prices; ambiguous envelopes fail closed',()=>{
 const allowed=new Set([7]),row={id:42,accountId:7,contractId:'CON.F.US.MGC.G27',updateTimestamp:'2026-12-09T13:00:00Z',status:1,type:4,side:0,size:1,stopPrice:3800.1,fillVolume:0};
 for(const args of [
  [{data:{...row,accountId:8}}],[{data:{...row,id:'42'}}],[{data:{...row,stopPrice:null}}],[{data:{...row,updateTimestamp:'invalid'}}],
  [{data:{...row,fillVolume:2}}],[{data:row,id:42}],[{data:row,accountId:8}],[{data:row,order:row}],
  [{data:{data:row}}],[{data:[row]}],[{data:null}],[{data:row},{}]
 ])assert.equal(normalizeStreamOrder(args,allowed),null);
 const events=createUserMirrorEvents([7]);events.event('GatewayUserOrder',[{data:{...row,accountId:8}}]);
 const batch=events.drain();assert.equal(batch.rejectedOrders,1);assert.deepEqual(batch.orderRejectionSamples[0].reasons,['accountScope']);assert.equal(batch.orderRejectionSamples[0].nested.data.kind,'object');
});

test('position stream accepts full scoped position updates and explicit zero size, rejects malformed and foreign rows',()=>{
 const p={id:23,accountId:7,contractId:'CON.F.US.MGC.G27',creationTimestamp:'2026-12-09T15:00:00Z',type:2,size:2,averagePrice:3816};
 const allowed=new Set([7]),events=createUserMirrorEvents([7]);
 assert.equal(normalizeStreamPosition([p],allowed)?.position?.side,'Short');
 assert.equal(normalizeStreamPosition([{data:p}],allowed)?.position?.size,2);
 assert.equal(normalizeStreamPosition([{...p,size:0}],allowed)?.position,null);
 for(const bad of [{...p,accountId:8},{...p,size:-1},{...p,averagePrice:null},{data:p,id:99}])assert.equal(normalizeStreamPosition([bad],allowed),null);
 events.event('GatewayUserPosition',[{data:p}]);events.event('GatewayUserPosition',[{...p,size:0}]);events.event('GatewayUserPosition',[{}]);
 const batch=events.drain();assert.equal(batch.positions.length,2);assert.equal(batch.rejectedPositions,1);assert.equal(batch.positions[1].position,null);assert.deepEqual(events.drain().positions,[]);
});

test('User relay wakes immediately, coalesces bursts and releases pending wait on abort',async()=>{
 const controller=new AbortController(),wake=createUserRelayWake(controller.signal);
 wake.notify();wake.notify();await wake.wait(60000);
 let settled=false;const pending=wake.wait(60000).then(()=>{settled=true;});
 await Promise.resolve();assert.equal(settled,false);wake.notify();await pending;assert.equal(settled,true);
 const aborted=wake.wait(60000);controller.abort();await aborted;await wake.wait(60000);
});

test('terminal order status preserves optional explicit cancellation facts without requiring them for chart removal',()=>{
 const allowed=new Set([7]),row={id:42,accountId:7,contractId:'CON.F.US.MGC.G27',updateTimestamp:'2026-12-09T13:00:00Z',type:1,side:0,status:3,size:2,limitPrice:3800.1,fillVolume:0,parentOrderId:null,linkedOrderId:null};
 const e=normalizeStreamOrder([row],allowed);
 assert.equal(e?.order,null);assert.deepEqual(e?.terminalDetails,{type:1,side:'Buy',size:2,fillVolume:0,limitPrice:3800.1,stopPrice:null,parentOrderId:null,linkedOrderId:null});
 const incomplete=normalizeStreamOrder([{...row,fillVolume:undefined}],allowed);assert.equal(incomplete?.order,null);assert.equal(incomplete?.terminalDetails,undefined);
});

test('unpriced native suspended children are valid lifecycle facts, not working protection',()=>{
 const allowed=new Set([7]),parent={id:10,accountId:7,contractId:'CON.MGC',updateTimestamp:'2026-12-15T20:00:00Z',side:1,size:1,status:8,parentOrderId:9,fillVolume:0,trailPrice:100};
 const target={...parent,type:1,linkedOrderId:11},stop={...parent,id:11,type:4};
 const events=createUserMirrorEvents([7]);for(const o of [target,stop])events.event('GatewayUserOrder',[o]);
 const batch=events.drain();assert.equal(batch.rejectedOrders,0);assert.equal(batch.orders.length,2);assert.equal(batch.orders[0].status,8);assert.equal(batch.orders[0].order?.limitPrice,null);assert.equal(batch.orders[1].order?.stopPrice,null);
 for(const bad of [{...target,status:1},{...target,parentOrderId:null},{...target,fillVolume:1},{...target,linkedOrderId:10},{...target,type:3}])assert.equal(normalizeStreamOrder([bad],allowed),null);
 events.event('GatewayUserOrder',[{...target,status:1,limitPrice:3740}]);events.event('GatewayUserOrder',[{...stop,status:1,stopPrice:3720}]);const active=events.drain();assert.equal(active.rejectedOrders,0);assert.equal(active.orders[0].order?.limitPrice,3740);assert.equal(active.orders[1].order?.stopPrice,3720);
});

test('wrapped trade facts use the same scoped identity validation as bare trades',()=>{
 const allowed=new Set([7]),trade={id:1,accountId:7,contractId:'CON.MGC',creationTimestamp:'2026-12-15T20:00:00Z',price:3727.2,profitAndLoss:null,fees:1,commissions:0,side:0,size:1,voided:false,orderId:10,fillId:null};
 assert.deepEqual(normalizeStreamTrade([{data:trade}],allowed),normalizeStreamTrade([trade],allowed));
 for(const row of [{data:trade,id:1},{data:{...trade,accountId:8}},{data:trade,payload:{}},{data:{...trade,data:{}}},{data:{...trade,voided:undefined}}])assert.equal(normalizeStreamTrade([row],allowed),null);
 const events=createUserMirrorEvents([7]);events.event('GatewayUserTrade',[{data:trade}]);const batch=events.drain();assert.equal(batch.rejectedTrades,0);assert.equal(batch.trades.length,1);
});


test('terminal fill and trail facts remain explicit, absent fields are not fabricated',()=>{
 const row={id:42,accountId:7,contractId:'CON.MGC',updateTimestamp:'2026-12-17T10:00:00Z',type:2,side:0,size:1,status:2,fillVolume:1,filledPrice:3700,trailPrice:null};
 const e=normalizeStreamOrder([row],new Set([7]));assert.ok(e&&'terminalDetails' in e);assert.equal(e.terminalDetails?.filledPrice,3700);assert.equal(e.terminalDetails?.trailPrice,null);
 const absent=normalizeStreamOrder([{...row,filledPrice:undefined,trailPrice:undefined}],new Set([7]));assert.ok(absent&&'terminalDetails' in absent);assert.equal(Object.hasOwn(absent.terminalDetails??{},'filledPrice'),false);assert.equal(Object.hasOwn(absent.terminalDetails??{},'trailPrice'),false);
});
