const {test}=require('node:test');
const assert=require('node:assert/strict');
const {preparePracticePeriod,practicePeriodsForAccount,filterPracticePeriods,summarizePracticePeriods,periodLabel}=require('./virtualAnalytics');
const ts=s=>Date.parse(s)/1000;
const trade=(id,start,end,pnl,quantity=1)=>({id,direction:'long',quantity,entryTime:ts(start),exitTime:ts(end),entryPrice:100,exitPrice:100+pnl/(20*quantity),pnl,fills:[{kind:'entry',direction:'long',time:ts(start),quantity,price:100},{kind:'exit',direction:'short',time:ts(end),quantity,price:100+pnl/(20*quantity)}]});
const period=(sequence,source,startingBalance,trades=[],extra={})=>({id:'s'+sequence,accountId:'a',sequence,instrument:'NQ',startTime:source+'-01T00:00:00Z',endTime:source+'-28T23:59:00Z',lastReplayTime:source+'-10T20:00:00Z',startingBalance,balance:startingBalance+trades.reduce((n,t)=>n+t.pnl,0),realizedPnl:trades.reduce((n,t)=>n+t.pnl,0),status:'in_progress',progress:30,trades,position:null,...extra});
test('random historical months are ordered by virtual sequence, not source date; account selection and year rollover are stable',()=>{
 const first=period(1,'2026-11',1000,[trade('replay-1','2026-11-02T15:00:00Z','2026-11-02T15:05:00Z',-100)]);
 const second=period(2,'2026-09',900,[trade('replay-1','2026-09-02T15:00:00Z','2026-09-02T15:05:00Z',200),trade('replay-2','2026-09-02T16:00:00Z','2026-09-02T16:05:00Z',-150)]);
 const nextYear=period(13,'2026-11',950,[],{lastReplayTime:null,progress:0});
 const periods=practicePeriodsForAccount([second,{...first,id:'other',accountId:'b'},nextYear,first],'a');
 assert.deepEqual(periods.map(p=>p.sequence),[1,2,13]);
 assert.equal(periodLabel(13),'Year 2 · January');
 const selected=filterPracticePeriods(periods,'year:1'),summary=summarizePracticePeriods(selected);
 assert.deepEqual(summary.curve,[0,-100,100,-50]);assert.equal(summary.maxDrawdown,150);
 assert.equal(summary.stats.totalPL,-50);assert.equal(summary.realizedPnl,-50);assert.equal(summary.stats.totalTrades,3);
 assert.equal(summary.stats.avgDuration,300000);assert.equal(summary.stats.avgTradesPerDay,1.5);
 assert.equal(summary.balance,950);assert.equal(summary.startingBalance,1000);
 assert.equal(new Set(summary.trades.map(t=>t._id)).size,3);
 assert.deepEqual(summary.trades.map(t=>t.virtualSequence),[1,2,2]);
 assert.equal(summary.trades[0].enterTime,'2026-11-02T15:00:00.000Z');
 assert.deepEqual(filterPracticePeriods(periods,'month:2').map(p=>p.sequence),[2]);
 assert.deepEqual(filterPracticePeriods(periods,'year:2').map(p=>p.sequence),[13]);
 assert.ok(periods[2].days.every(d=>!d.elapsed));
});
test('relative trading days allocate actual exit fills and retain authoritative balances including open partials',()=>{
 const t={id:'replay-1',direction:'long',quantity:2,entryPrice:100,exitPrice:101.5,entryTime:ts('2026-09-01T15:00:00Z'),exitTime:ts('2026-09-02T15:00:00Z'),pnl:60,fills:[
  {kind:'entry',direction:'long',quantity:2,time:ts('2026-09-01T15:00:00Z'),price:100},
  {kind:'exit',direction:'short',quantity:1,time:ts('2026-09-01T16:00:00Z'),price:101},
  {kind:'exit',direction:'short',quantity:1,time:ts('2026-09-02T15:00:00Z'),price:102}]};
 const open={id:'replay-2',direction:'long',quantity:1,entryPrice:100,entryTime:ts('2026-09-02T16:00:00Z'),realizedPnl:20,fills:[
  {kind:'entry',direction:'long',quantity:2,time:ts('2026-09-02T16:00:00Z'),price:100},
  {kind:'exit',direction:'short',quantity:1,time:ts('2026-09-02T17:00:00Z'),price:101}]};
 const p=preparePracticePeriod(period(1,'2026-09',1000,[t],{position:open,realizedPnl:80,balance:1080,lastReplayTime:'2026-09-02T18:00:00Z'}));
 assert.equal(p.days[0].realizedPnl,20);assert.equal(p.days[0].closedTrades,0);
 assert.equal(p.days[1].realizedPnl,60);assert.equal(p.days[1].closedTrades,1);assert.equal(p.days[1].closedPnl,60);
 assert.equal(p.days[2].elapsed,false);
 const summary=summarizePracticePeriods([p]);assert.equal(summary.stats.totalPL,60);assert.equal(summary.realizedPnl,80);assert.equal(summary.balance,1080);
 const unknown=preparePracticePeriod(period(1,'2026-09',1000,[{...t,pnl:61}]));
 assert.equal(unknown.days[0].realizedPnl,null);assert.equal(unknown.days[1].realizedPnl,null);
 assert.equal(summarizePracticePeriods([unknown]).realizedPnl,61);
});
test('day boundaries follow New York futures trading day and repeated historical dates stay separate',()=>{
 const evening=trade('replay-1','2026-09-01T22:00:00Z','2026-09-01T22:05:00Z',20);
 const a=period(1,'2026-09',1000,[evening]),b=period(4,'2026-09',1020,[evening]);
 const periods=practicePeriodsForAccount([b,a],'a');
 assert.equal(periods[0].days[0].closedTrades,0);
 assert.equal(periods[0].days[1].closedTrades,1);
 assert.equal(summarizePracticePeriods(periods).stats.avgTradesPerDay,1);
 assert.equal(summarizePracticePeriods([]).balance,null);
});

test('shared calendar and analytics keep repeated historical days isolated and preserve original durations',()=>{
 const {calendarMonthDays,monthWeeks,tradeDayKey,compareTradeExits,formatVirtualKey}=require('./tradeChronology');
 const {groupTradesByDate,calculateAnalytics,calculateMaxDrawdown}=require('./analytics');
 const {filterVirtualTrades,previousVirtualTrades}=require('./virtualAnalytics');
 const t=trade('replay-1','2026-09-02T15:00:00Z','2026-09-02T15:05:00Z',-100);
 const t2=trade('replay-1','2026-08-03T15:00:00Z','2026-08-03T15:05:00Z',200);
 const periods=practicePeriodsForAccount([
  period(13,'2026-09',1100,[t]),period(2,'2026-08',900,[t2]),period(1,'2026-09',1000,[t])
 ],'a');
 const trades=summarizePracticePeriods(periods).trades;
 const sorted=[...trades].reverse().sort(compareTradeExits);
 assert.deepEqual(sorted.map(t=>t.virtualSequence),[1,2,13]);
 assert.equal(sorted[0].enterTime,'2026-09-02T15:00:00.000Z');
 assert.equal(tradeDayKey(sorted[0]),'0001-01-02');
 assert.equal(tradeDayKey(sorted[2]),'0002-01-02');
 assert.equal(formatVirtualKey(tradeDayKey(sorted[2]),true),'Y2 Jan 2');
 const grouped=groupTradesByDate(trades);
 assert.deepEqual(Object.keys(grouped),['0001-01-02','0001-02-03','0002-01-02']);
 assert.equal(grouped['0001-01-02'].totalPL,-100);
 assert.equal(grouped['0002-01-02'].totalPL,-100);
 assert.equal(calculateAnalytics(trades).avgDuration,300000);
 assert.equal(calculateAnalytics(trades).avgTradesPerDay,1);
 assert.equal(calculateMaxDrawdown([...trades].reverse()),100);
 assert.equal(filterVirtualTrades(trades,periods,'month:2')[0].manualPL,200);
 assert.equal(previousVirtualTrades(trades,periods,'month:2')[0].manualPL,-100);
 assert.equal(previousVirtualTrades(trades,periods,'year:2').length,2);
 assert.equal(previousVirtualTrades(trades,periods,'month:1'),null);
 const january=calendarMonthDays(1,0,periods),february=calendarMonthDays(1,1,periods);
 assert.equal(january[0].weekday,2); // 18:00 New York futures day at the source start
 assert.equal(january[1].weekday,3);
 assert.equal(february[0].weekday,6); // source start is Saturday, not a fictional February weekday
 assert.equal(monthWeeks(january)[0][3].dateKey,'0001-01-02');
 assert.equal(calendarMonthDays(1,2,periods).length,0);
 assert.equal(calendarMonthDays(2026,1).length,28);
 assert.equal(calendarMonthDays(2024,1).length,29);
 assert.equal(calendarMonthDays(2024,1)[28].dateKey,'2024-02-29');
 assert.equal(calendarMonthDays(1,0,periods)[10].elapsed,false);
});
test('multi-market practice daily realization uses each contract multiplier and all open books',()=>{
 const day='2026-09-01T15:00:00Z',next='2026-09-02T15:00:00Z';
 const make=(instrument,id,multiplier)=>({instrument,id,direction:'long',quantity:1,entryTime:ts(day),entryPrice:100,realizedPnl:multiplier*3,fills:[
  {kind:'entry',direction:'long',quantity:3,price:100,time:ts(day)},
  {kind:'exit',direction:'short',quantity:1,price:101,time:ts(day)},
  {kind:'exit',direction:'short',quantity:1,price:102,time:ts(next)}]});
 const positions=[make('MNQ','a',2),make('MGC','b',10)];
 const p=preparePracticePeriod(period(1,'2026-09',1000,[],{instrument:null,positions,realizedPnl:36,balance:1036}));
 assert.equal(p.days[0].realizedPnl,12);assert.equal(p.days[1].realizedPnl,24);
 assert.equal(summarizePracticePeriods([p]).realizedPnl,36);
 const closed={...positions[0],quantity:3,exitTime:ts(next),exitPrice:102,realizedPnl:undefined,pnl:12,fills:[...positions[0].fills,{kind:'exit',direction:'short',quantity:1,price:103,time:ts(next)}]};
 const q=preparePracticePeriod(period(1,'2026-09',1000,[closed],{instrument:null}));
 assert.equal(q.trades[0].ticker,'MNQ');assert.equal(q.days[0].realizedPnl,2);assert.equal(q.days[1].realizedPnl,10);
});
test('practice drawdown uses completed reveal order across different execution intervals without changing fill timestamps',()=>{
 const a={...trade('fast','2026-09-01T15:00:00Z','2026-09-01T15:02:50Z',100),revealedAt:ts('2026-09-01T15:03:00Z'),instrument:'MNQ'};
 const b={...trade('slow','2026-09-01T15:00:00Z','2026-09-01T15:02:00Z',-50),revealedAt:ts('2026-09-01T15:04:00Z'),instrument:'MGC'};
 const p=preparePracticePeriod(period(1,'2026-09',1000,[a,b],{executionVersion:2}));
 const summary=summarizePracticePeriods([p]);
 assert.deepEqual(summary.trades.map(t=>t.replayTradeId),['fast','slow']);
 assert.deepEqual(summary.curve,[0,100,50]);assert.equal(summary.trades[1].exitTime,'2026-09-01T15:02:00.000Z');
});


test('Practice Calendar uses source completion day for straddling executions while preserving raw fill instants',()=>{
 const start='2026-09-01T20:00:00Z',end='2026-09-01T21:59:00Z';
 const t={...trade('cross',start,end,20),marketKey:'NQ::',instrument:'NQ',revealedAt:ts(end)+120};
 const p=preparePracticePeriod(period(1,'2026-09',1000,[t],{executionVersion:3,executionIntervals:{'NQ::':120},lastReplayTime:'2026-09-01T22:01:00Z'}));
 assert.equal(p.trades[0].exitTime,'2026-09-01T21:59:00.000Z');
 assert.equal(p.trades[0].exitDay,'2026-09-02');
 assert.equal(p.days[0].realizedPnl,0);assert.equal(p.days[1].realizedPnl,20);
 assert.equal(p.days[0].closedTrades,0);assert.equal(p.days[1].closedTrades,1);
 assert.equal(p.days[1].elapsed,true);
 const legacy=preparePracticePeriod(period(1,'2026-09',1000,[t]));
 assert.equal(legacy.days[0].closedTrades,1);assert.equal(legacy.days[0].realizedPnl,20);
});
