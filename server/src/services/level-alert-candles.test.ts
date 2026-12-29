import {test} from 'node:test';
import assert from 'node:assert/strict';
import {breakCandles,candleWindow,closeDueCandle,closeFrame,closedAcross,emptyCandles,observeCandleTrade,seedCandles,type CandleState,type CloseFrame} from './level-alert-candles';
const M=60000,H=3600000;
const five=closeFrame('5m')!,daily=closeFrame('1d')!;
const at=(iso:string)=>Date.parse(iso);
const base=at('2026-12-28T15:00:00Z');
const trade=(sequence:number,ms:number,price:number,epoch='e1')=>({epoch,sequence,ms,price});
function run(frame:CloseFrame,trades:ReturnType<typeof trade>[],state:CandleState=emptyCandles()){
 const closed=[];
 for(const t of trades){const r=observeCandleTrade(frame,state,t);state=r.state;if(r.closed)closed.push(r.closed);}
 return {state,closed};
}
test('only fixed-boundary timeframes are offered for close alerts',()=>{
 for(const tf of ['1m','2m','3m','5m','10m','15m','30m','1h','2h','4h','6h','12h','1d'])assert.ok(closeFrame(tf),tf);
 for(const tf of ['30s','7m','45m','90m','5h','1w','1M','2d','', 5,null])assert.equal(closeFrame(tf),null,String(tf));
 assert.deepEqual(closeFrame('4h'),{kind:'intraday',step:4*H});
});
test('intraday candles are UTC aligned like the TopstepX charts',()=>{
 assert.deepEqual(candleWindow(five,base+7*M+12000),{start:base+5*M,end:base+10*M});
 assert.deepEqual(candleWindow(closeFrame('4h')!,at('2026-12-28T15:30:00Z')),{start:at('2026-12-28T12:00:00Z'),end:at('2026-12-28T16:00:00Z')});
});
test('daily candles run from the 17:00 Chicago open to the 16:00 close, in winter and summer',()=>{
 // Winter (CST, UTC-6): opens 23:00 UTC, closes 22:00 UTC.
 assert.deepEqual(candleWindow(daily,at('2026-12-28T15:00:00Z')),{start:at('2026-12-27T23:00:00Z'),end:at('2026-12-28T22:00:00Z')});
 assert.deepEqual(candleWindow(daily,at('2026-12-28T23:30:00Z')),{start:at('2026-12-28T23:00:00Z'),end:at('2026-12-29T22:00:00Z')});
 // Summer (CDT, UTC-5): opens 22:00 UTC, closes 21:00 UTC.
 assert.deepEqual(candleWindow(daily,at('2026-07-14T03:00:00Z')),{start:at('2026-07-13T22:00:00Z'),end:at('2026-07-14T21:00:00Z')});
 // The maintenance hour belongs to no candle.
 assert.equal(candleWindow(daily,at('2026-12-28T22:30:00Z')),null);
});
test('open at or below and close above is a close above; a gap across the level is not',()=>{
 assert.ok(closedAcross('above',100,99,101));
 assert.ok(closedAcross('above',100,100,100.25),'opening exactly on the level counts as below');
 assert.ok(!closedAcross('above',100,99,100),'closing exactly on the level is not above');
 assert.ok(!closedAcross('above',100,100.5,101),'a candle that gaps open above does not count');
 assert.ok(closedAcross('below',100,101,99));
 assert.ok(closedAcross('below',100,100,99.75));
 assert.ok(!closedAcross('below',100,101,100));
 assert.ok(!closedAcross('below',100,99.5,99));
});
test('a candle is complete only when its first trade follows the previous trade directly',()=>{
 // The first candle seen is never complete: its earlier trades were not observed.
 const r=run(five,[trade(1,base+M,99),trade(2,base+4*M,101),trade(3,base+5*M,101.5),trade(4,base+9*M,99),trade(5,base+10*M,98)]);
 assert.equal(r.closed.length,2);
 assert.deepEqual(r.closed[0],{start:base,end:base+5*M,open:99,close:101,complete:false});
 assert.deepEqual(r.closed[1],{start:base+5*M,end:base+10*M,open:101.5,close:99,complete:true});
 assert.equal(r.state.candle?.open,98);
});
test('a gap, a new epoch or a skipped sequence makes the forming candle incomplete',()=>{
 const start=run(five,[trade(1,base+4*M,99),trade(2,base+5*M,99.5)]).state;
 assert.equal(start.candle?.complete,true);
 assert.equal(breakCandles(start).candle?.complete,false);
 assert.equal(run(five,[trade(1,base+6*M,101,'e2')],start).state.candle?.complete,false);
 assert.equal(run(five,[trade(4,base+6*M,101)],start).state.candle?.complete,false);
 // A missed trade at the end of the candle also leaves its close uncertain.
 const ended=run(five,[trade(5,base+10*M,101)],start);
 assert.equal(ended.closed[0].complete,false);
});
test('duplicates and late trades for a closed candle never change it',()=>{
 let s=run(five,[trade(1,base+4*M,99),trade(2,base+5*M,99.5),trade(3,base+6*M,101)]).state;
 const same=observeCandleTrade(five,s,trade(2,base+5*M,200));
 assert.equal(same.state,s);
 const due=closeDueCandle(s,base+10*M+3000);
 assert.equal(due.closed?.close,101);
 s=due.state;
 const late=observeCandleTrade(five,s,trade(4,base+9*M+59000,120));
 assert.equal(late.closed,null);
 assert.equal(late.state.candle,null);
 // The next candle still opens complete, since the stream stayed continuous.
 const next=observeCandleTrade(five,late.state,trade(5,base+10*M+10000,102));
 assert.deepEqual(next.state.candle,{start:base+10*M,end:base+15*M,open:102,close:102,complete:true});
});
test('a quiet market closes the candle after a short grace period',()=>{
 const s=run(five,[trade(1,base+4*M,99),trade(2,base+5*M,99.5)]).state;
 assert.equal(closeDueCandle(s,base+10*M+2999).closed,null);
 assert.equal(closeDueCandle(s,base+10*M+3000).closed?.complete,true);
});
test('the candle forming when watching starts is checked with the provider',()=>{
 const seeded=seedCandles(five,base+2*M);
 assert.deepEqual(seeded.candle,{start:base,end:base+5*M,open:null,close:null,complete:false});
 const r=run(five,[trade(1,base+3*M,101)],seeded);
 assert.deepEqual(r.state.candle,{start:base,end:base+5*M,open:101,close:101,complete:false});
 assert.equal(seedCandles(daily,at('2026-12-28T22:30:00Z')).candle,null);
});
test('daily candle closes at the 16:00 Chicago close, not at the next open',()=>{
 const s=run(daily,[trade(1,at('2026-12-27T23:00:05Z'),99),trade(2,at('2026-12-28T21:59:50Z'),101)]).state;
 assert.equal(closeDueCandle(s,at('2026-12-28T22:00:03Z')).closed?.close,101);
 // A trade in the maintenance hour closes it too and opens nothing.
 const r=observeCandleTrade(daily,s,trade(3,at('2026-12-28T22:10:00Z'),102));
 assert.equal(r.closed?.close,101);
 assert.equal(r.state.candle,null);
});
