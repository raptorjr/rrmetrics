const {test}=require('node:test');
const assert=require('node:assert/strict');
const {practiceMarketReadiness}=require('./practiceMarketReadiness');
const now=Date.parse('2026-12-09T16:00:00Z'),id='CON.F.US.MGC.G27';
const observation={contractId:id,price:3800,observedAt:now-500,receivedAt:now-100};
const series={status:'WebSocket · initial volume provisional',market:{instrument:'MGC'},contract:{id},price:3800,livePriceObservation:observation};
const check=(s=series,account=true,at=now)=>practiceMarketReadiness(account,s,'MGC',id,at);
test('Practice permits verified fresh live prices before first candle correction; stale or missing price never permits execution',()=>{
 assert.equal(check().ready,true);
 for(const status of ['WebSocket · first candle partial','WebSocket · initial candle unverified','Connected'])assert.equal(check({...series,status}).ready,true);
 for(const v of [null,{...series,livePriceObservation:null},{...series,contract:{id:'other'}},{...series,price:3801},{...series,livePriceObservation:{...observation,contractId:'other'}},{...series,livePriceObservation:{...observation,observedAt:now-16000}},{...series,livePriceObservation:{...observation,receivedAt:now-16000}},{...series,livePriceObservation:{...observation,observedAt:now+3000}}])assert.equal(check(v).ready,false);
 assert.equal(check(series,false).ready,false);
 assert.equal(check(series,true,now+16000).ready,false);
 assert.equal(check({...series,livePriceObservation:{...observation,observedAt:Date.parse('2026-12-09T21:10:00Z'),receivedAt:Date.parse('2026-12-09T21:10:00Z')}},true,Date.parse('2026-12-09T21:10:00Z')).ready,false);
 assert.match(check({...series,livePriceObservation:null}).reason,/WebSocket/);
});

test('executable quote is same-contract, complete, uncrossed and independently fresh',()=>{
 const {freshExecutableQuote}=require('./practiceMarketReadiness');
 const q={contractId:id,bid:3799.9,ask:3800.1,observedAt:now-500,receivedAt:now-100};
 assert.deepEqual(freshExecutableQuote(q,id,now),{bid:3799.9,ask:3800.1,ageMs:500});
 for(const changes of [{contractId:'other'},{bid:3801},{ask:null},{bid:0},{observedAt:now-2000},{receivedAt:now-2000},{receivedAt:now+1},{observedAt:now+3000}])assert.equal(freshExecutableQuote({...q,...changes},id,now),null);
 assert.equal(freshExecutableQuote(q,id,now+2000),null);
});

test('market readiness explains exact blocking phase using bounded codes without relaxing any gate',()=>{
 assert.equal(check(series,false).code,'market-account');
 assert.equal(check({...series,contract:{id:'other'}}).code,'market-contract');
 assert.equal(check({...series,livePriceObservation:null}).code,'market-no-observation');
 assert.equal(check({...series,price:3801}).code,'market-price-mismatch');
 assert.equal(check({...series,livePriceObservation:{...observation,receivedAt:now+1}}).code,'market-clock');
 assert.equal(check(series,true,now+16000).code,'market-stale');
 assert.equal(check().code,undefined);
});
