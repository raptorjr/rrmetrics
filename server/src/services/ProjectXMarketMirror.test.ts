import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectMarketMirror,createMarketMirrorEvents} from './ProjectXMarketMirror';
test('one market hub subscribes to exact selected contracts and closes on failure',async()=>{
 const calls:unknown[]=[];let closed=false;
 const hub=await connectMarketMirror('token',['A','B'],new AbortController().signal,()=>{},async()=>({invoke:async(method,args)=>{calls.push([method,args]);},close:()=>{closed=true;},isOpen:()=>!closed}));
 assert.deepEqual(calls,[['SubscribeContractQuotes',['A']],['SubscribeContractTrades',['A']],['SubscribeContractQuotes',['B']],['SubscribeContractTrades',['B']]]);
 hub.close();assert.ok(closed);
});
test('market stream scopes events, separates quote and trade volume, and stops on overflow or logout',()=>{
 const events=createMarketMirrorEvents(['A'],2),timestamp='2026-12-04T20:01:00Z';
 events.event('GatewayTrade',['B',{timestamp,price:100,volume:2}]);
 events.event('GatewayQuote',['A',{timestamp,lastPrice:100,volume:999}]);
 events.event('GatewayTrade',['A',{timestamp,price:101,volume:3}]);
 const batch=events.drain();assert.equal(batch.events.length,1);assert.equal(batch.events[0].trades[0].volume,3);assert.equal(batch.events[0].quote?.price,100);
 events.event('GatewayTrade',['A',Array(3).fill({timestamp,price:100,volume:1})]);assert.ok(events.failed());assert.ok(events.drain().overflow);
 events.event('GatewayLogout',[]);assert.ok(events.revoked());
});

test('replacement drops pending ticks, is terminal for market data but not session revocation',()=>{
 const events=createMarketMirrorEvents(['A']);
 const timestamp='2026-12-04T20:01:00Z';
 events.event('GatewayTrade',['A',{timestamp,price:100,volume:1}]);
 events.event('GatewayMarketDataReplaced',[]);
 events.event('GatewayTrade',['A',{timestamp,price:101,volume:1}]);
 assert.equal(events.failed(),true);assert.equal(events.revoked(),false);assert.equal(events.replaced(),true);
 assert.deepEqual(events.drain(),{events:[],overflow:false,revoked:false,replaced:true});
 events.event('GatewayLogout',[]);assert.equal(events.revoked(),true);
});
