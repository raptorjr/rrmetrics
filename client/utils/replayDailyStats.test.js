const {test}=require('node:test');
const assert=require('node:assert/strict');
const {replayTradingDay,realizedByDay,buildReplayStatistics}=require('./replayDailyStats');
const {applyReplayFill,INSTRUMENT_SPECS}=require('./backtestingReplay');
const time=s=>Date.parse(s)/1000;
const before=time('2026-11-02T22:59:00Z'),after=time('2026-11-02T23:00:00Z');
test('historical trading day follows New York 18:00 through DST and calendar boundaries',()=>{
 assert.equal(replayTradingDay(before),'2026-11-02');
 assert.equal(replayTradingDay(after),'2026-11-03');
 assert.equal(replayTradingDay(time('2026-07-06T21:59:59Z')),'2026-07-06');
 assert.equal(replayTradingDay(time('2026-07-06T22:00:00Z')),'2026-07-07');
 assert.equal(replayTradingDay(time('2026-12-31T23:00:00Z')),'2027-01-01');
 assert.equal(replayTradingDay(time('2026-11-03T05:00:00Z')),'2026-11-03');
 assert.equal(replayTradingDay(undefined),null);
});
test('daily cash follows actual reductions, completed metrics follow final exit, and closure does not count a partial twice',()=>{
 const spec=INSTRUMENT_SPECS.NQ;
 const start=applyReplayFill(null,{id:'replay-1',direction:'long',quantity:2},100,before-120,spec).position;
 const partial=applyReplayFill(start,{direction:'short',quantity:1},105,before,spec).position;
 const scaled=applyReplayFill(partial,{direction:'long',quantity:1},110,after,spec).position;
 const closed=applyReplayFill(scaled,{direction:'short',quantity:2},103,after+60,spec).trade;
 assert.equal(partial.realizedPnl,100);assert.equal(closed.pnl,20);
 let stats=buildReplayStatistics([],[],partial,'NQ');
 assert.equal(stats.day('2026-11-02').realizedPnl,100);assert.equal(stats.day('2026-11-02').total,0);
 assert.equal(stats.account.realizedPnl,100);
 stats=buildReplayStatistics([],[closed],null,'NQ');
 assert.equal(stats.day('2026-11-02').realizedPnl,100);assert.equal(stats.day('2026-11-02').total,0);
 assert.equal(stats.day('2026-11-03').realizedPnl,-80);assert.equal(stats.day('2026-11-03').netPnl,20);
 assert.equal(stats.day('2026-11-03').wins,1);assert.equal(stats.account.realizedPnl,20);
 assert.equal(stats.session.realizedPnl,20);
});
test('prior sessions contribute to account and same-day statistics regardless of repeated trade IDs',()=>{
 const close=(instrument,direction,entry,exit,t)=>{
  const spec=INSTRUMENT_SPECS[instrument];
  const p=applyReplayFill(null,{id:'replay-1',direction,quantity:1},entry,t-60,spec).position;
  return applyReplayFill(p,{direction:direction==='long'?'short':'long',quantity:1},exit,t,spec).trade;
 };
 const prior={id:'one',instrument:'GC',trades:[close('GC','short',100,99,before),close('GC','long',100,102,after+60)]};
 const current=[close('NQ','long',100,95,after+120)];
 const stats=buildReplayStatistics([prior],current,null,'NQ');
 assert.equal(stats.day('2026-11-02').realizedPnl,100);
 assert.equal(stats.day('2026-11-03').realizedPnl,100);
 assert.equal(stats.day('2026-11-03').total,2);
 assert.equal(stats.day('2026-11-03').profitFactor,2);
 assert.equal(stats.session.total,1);assert.equal(stats.session.realizedPnl,-100);
 assert.equal(stats.account.total,3);assert.equal(stats.account.realizedPnl,200);
 assert.equal(stats.day('2026-11-04').realizedPnl,0);
});
test('unreconciled multi-day allocation remains unavailable without changing stored totals',()=>{
 const trade={direction:'long',pnl:999,exitTime:after,fills:[
  {kind:'entry',direction:'long',quantity:2,price:100,time:before-60},
  {kind:'exit',direction:'short',quantity:1,price:105,time:before},
  {kind:'exit',direction:'short',quantity:1,price:105,time:after}
 ]};
 assert.deepEqual(realizedByDay(trade,'NQ').unknown,['2026-11-02','2026-11-03']);
 const stats=buildReplayStatistics([],[trade],null,'NQ');
 assert.equal(stats.day('2026-11-02').realizedPnl,null);
 assert.equal(stats.day('2026-11-03').realizedPnl,null);
 assert.equal(stats.day('2026-11-04').realizedPnl,0);
 assert.equal(stats.account.realizedPnl,999);
 assert.equal(stats.day('2026-11-03').netPnl,999);
});

test('Today combines all execution books, excludes prior practice months and rolls at the historical day boundary',()=>{
 const {buildMarketReplayStatistics,replayStatisticsDayLabel}=require('./replayDailyStats');
 const closed=(instrument,exit,t)=>{
  const spec=INSTRUMENT_SPECS[instrument];
  const p=applyReplayFill(null,{id:'replay-1',direction:'long',quantity:1},100,t-60,spec).position;
  return {...applyReplayFill(p,{direction:'short',quantity:1},exit,t,spec).trade,instrument};
 };
 const mnq=closed('MNQ',110,after+60),mgc=closed('MGC',99,after+120),previous=closed('MGC',110,after);
 const position=applyReplayFill(null,{id:'replay-3',direction:'long',quantity:2},100,after,INSTRUMENT_SPECS.MGC).position;
 const partial=applyReplayFill(position,{direction:'short',quantity:1},102,after+60,INSTRUMENT_SPECS.MGC).position;
 const stats=buildMarketReplayStatistics([{instrument:'MGC',trades:[previous]}],[mnq,mgc],[{instrument:'MGC',position:partial}],false);
 const today=stats.day(replayTradingDay(after+121));
 assert.equal(today.total,2);assert.equal(today.winRate,50);assert.equal(today.profitFactor,2);assert.equal(today.realizedPnl,30);
 assert.equal(stats.day(replayTradingDay(before)).total,0);
 assert.equal(stats.account.total,3);assert.equal(stats.account.realizedPnl,130);
 const mask={mask:{hideDates:true},startTime:'2026-11-01T00:00:00Z'};
 assert.match(replayStatisticsDayLabel('2026-11-03',mask),/^Day /);
 assert.doesNotMatch(replayStatisticsDayLabel('2026-11-03',mask),/2026|Nov/);
 assert.equal(replayStatisticsDayLabel(null,mask),'Waiting for replay');
});

test('historical Month isolates the current trading month while Account retains earlier months and all partial cash',()=>{
 const {buildMarketReplayStatistics}=require('./replayDailyStats');
 const boundary=time('2026-10-31T22:00:00Z');
 assert.equal(replayTradingDay(boundary-1),'2026-10-31');
 assert.equal(replayTradingDay(boundary),'2026-11-01');
 const spec=INSTRUMENT_SPECS.MGC;
 const initial=applyReplayFill(null,{id:'replay-1',direction:'long',quantity:2},100,boundary-120,spec).position;
 const reduced=applyReplayFill(initial,{direction:'short',quantity:1},102,boundary-60,spec).position;
 const closed={...applyReplayFill(reduced,{direction:'short',quantity:1},103,boundary+60,spec).trade,instrument:'MGC'};
 const mnq=applyReplayFill(null,{id:'replay-2',direction:'long',quantity:2},100,boundary+120,INSTRUMENT_SPECS.MNQ).position;
 const open=applyReplayFill(mnq,{direction:'short',quantity:1},105,boundary+180,INSTRUMENT_SPECS.MNQ).position;
 const stats=buildMarketReplayStatistics([],[closed],[{instrument:'MNQ',position:open}],false);
 assert.equal(stats.month('2026-10-31').total,0);
 assert.equal(stats.month('2026-10-31').realizedPnl,20);
 assert.equal(stats.month('2026-11-01').total,1);
 assert.equal(stats.month('2026-11-01').netPnl,50);
 assert.equal(stats.month('2026-11-01').realizedPnl,40);
 assert.equal(stats.account.realizedPnl,60);
 assert.equal(stats.month('2026-12-01').total,0);
 assert.equal(stats.month(null).realizedPnl,0);
 const unknown=buildMarketReplayStatistics([],[{...closed,pnl:999}],[],false);
 assert.equal(unknown.month('2026-10-31').realizedPnl,null);
 assert.equal(unknown.month('2026-11-01').realizedPnl,null);
 assert.equal(unknown.account.realizedPnl,999);
});


test('completed-source day allocation handles straddling partial exits without changing legacy attribution',()=>{
 const {executionTradingDay,buildMarketReplayStatistics}=require('./replayDailyStats');
 const boundary=after,interval=120,key='MGC::',spec=INSTRUMENT_SPECS.MGC;
 assert.equal(executionTradingDay(boundary-interval,interval),'2026-11-02');
 assert.equal(executionTradingDay(boundary-60,interval),'2026-11-03');
 assert.equal(executionTradingDay(boundary-60),'2026-11-02');
 const pos=applyReplayFill(null,{id:'replay-1',direction:'long',quantity:3},100,boundary-360,spec).position;
 const old=applyReplayFill(pos,{direction:'short',quantity:1},102,boundary-240,spec).position;
 const partial=applyReplayFill(old,{direction:'short',quantity:1},99,boundary-60,spec).position;
 const open={...partial,marketKey:key,instrument:'MGC'};
 const books=[{key,instrument:'MGC',intervalSeconds:interval,position:open}];
 const stats=buildMarketReplayStatistics([],[],books,false);
 assert.equal(stats.day('2026-11-02').realizedPnl,20);assert.equal(stats.day('2026-11-03').realizedPnl,-10);
 assert.equal(stats.account.realizedPnl,10);
 const trade={...applyReplayFill(open,{direction:'short',quantity:1},103,boundary+60,spec).trade,marketKey:key,instrument:'MGC'};
 const closed=buildMarketReplayStatistics([],[trade],[{...books[0],position:null}],false);
 assert.equal(closed.day('2026-11-02').realizedPnl,20);assert.equal(closed.day('2026-11-03').realizedPnl,20);
 assert.equal(closed.day('2026-11-03').total,1);assert.equal(closed.account.realizedPnl,40);
 assert.deepEqual(realizedByDay(trade,'MGC').amounts,{'2026-11-02':1000,'2026-11-03':3000});
});
