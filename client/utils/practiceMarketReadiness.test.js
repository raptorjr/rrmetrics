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

test('a slow device clock keeps trading paused with a plain reason until a price arrives in time',()=>{
 // The clock is four seconds behind: each price seems to come from the future.
 const behind={...series,livePriceObservation:{...observation,observedAt:now+4000,receivedAt:now}};
 // Without a new price the clock passes the price time. It must stay paused.
 for(const at of [now,now+1000,now+2500,now+10000]){
  const r=check(behind,true,at);
  assert.deepEqual([r.ready,r.code],[false,'market-clock']);
  assert.match(r.reason,/clock is about 4 seconds behind/);
 }
 // The clock is synced: the next price is accepted at once.
 assert.equal(check({...series,livePriceObservation:{...observation,observedAt:now+4000,receivedAt:now+4100}},true,now+4200).ready,true);
 // Ordinary small differences are still accepted.
 assert.equal(check({...series,livePriceObservation:{...observation,observedAt:now+1900,receivedAt:now}}).ready,true);
 const reason=(observedAt,receivedAt=now)=>check({...series,livePriceObservation:{...observation,observedAt,receivedAt}}).reason;
 assert.match(reason(now+5*60000),/about 5 minutes behind/);
 assert.match(reason(now-20000),/arrive 20 seconds late, or this device's clock is ahead/);
 assert.match(reason(now-500,now+1),/clock was changed/);
 assert.match(reason(NaN),/no valid time/);
 const {freshExecutableQuote}=require('./practiceMarketReadiness');
 assert.equal(freshExecutableQuote({contractId:id,bid:3799.9,ask:3800.1,observedAt:now+4000,receivedAt:now},id,now+2500),null);
});

test('ticket cover text while trading is closed, none while flattening or open',()=>{
 const {closedTicketText}=require('./practiceMarketReadiness');
 const closed=reason=>closedTicketText({ready:false,code:'market-closed',reason});
 assert.equal(closed('Market closed · scheduled break'),'Market closed');
 assert.equal(closed('Topstep trading closed · market open'),'Topstep trading closed');
 assert.equal(closed('Weekend closure'),'Weekend closure');
 assert.equal(closed('Topstep trading closed · Christmas'),'Topstep trading closed · Christmas');
 assert.equal(closed('Topstep flattening window'),null);
 assert.equal(closedTicketText({ready:false,code:'market-price',reason:'No fresh price'}),null);
 assert.equal(closedTicketText({ready:true}),null);
});
