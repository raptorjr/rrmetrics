const {test}=require('node:test');
const assert=require('node:assert/strict');
const rules=require('./propCombineRules');
const {createMergedReplayCursor}=require('./mergedReplayCursor');
const {createMultiMarketReplay,marketBook}=require('./multiMarketReplay');
const {createMarketExecutionCheckpoint,validateMarketExecution}=require('./multiMarketCheckpoint');
const {advanceLifecycleFrame,submitLifecycleOrder,resizeLifecycleOrder,capitalFailed}=require('./multiMarketLifecycle');

const RULES={format:1,firm:'Test',product:'Combine',mllType:'trailing_eod',consistencyPercent:55,minTradingDays:2,microsPerMini:10,
 timeZone:'America/Chicago',lastEntryTime:'15:08',closeTime:'15:10',priceModel:'monthly',resetsAllowed:true};
const SIZE={key:'50k',label:'50K',startingBalance:50000,profitTarget:3000,maxLossLimit:2000,maxMinis:5,dailyLossLimit:1000,fees:{price:49,reset:49,activation:149}};
const prop=(over={})=>({rules:{...RULES,...over.rules},size:{...SIZE,...over.size},options:{dailyLossLimit:false,...over.options}});
const at=iso=>Date.parse(iso)/1000;
// A trade revealed at 14:00 Central on the given January date.
const trade=(day,pnl)=>({pnl,exitTime:at('2026-01-'+day+'T19:59:00Z'),revealedAt:at('2026-01-'+day+'T20:00:00Z')});
const evening=day=>at('2026-01-'+day+'T23:30:00Z'); // 17:30 Central: next trading day

test('entry and close windows follow Central time, including daylight saving time',()=>{
 const r=RULES;
 assert.equal(rules.entriesAllowed(r,at('2026-01-05T21:07:59Z')),true);
 assert.equal(rules.entriesAllowed(r,at('2026-01-05T21:08:00Z')),false);
 assert.equal(rules.mustFlatten(r,at('2026-01-05T21:09:59Z')),false);
 assert.equal(rules.mustFlatten(r,at('2026-01-05T21:10:00Z')),true);
 assert.equal(rules.entriesAllowed(r,at('2026-01-05T22:59:59Z')),false);
 assert.equal(rules.entriesAllowed(r,at('2026-01-05T23:00:00Z')),true,'reopens at 17:00 Central');
 assert.equal(rules.entriesAllowed(r,at('2026-07-06T20:08:00Z')),false,'15:08 CDT');
 assert.equal(rules.entriesAllowed(r,at('2026-07-06T22:00:00Z')),true,'17:00 CDT reopens');
});

test('micros count against the mini limit at the rule set ratio',()=>{
 const p=prop();
 assert.equal(rules.contractUnits(p.rules,'MNQ',3),3);assert.equal(rules.contractUnits(p.rules,'NQ',2),20);
 const books=[{instrument:'NQ',position:{direction:'long',quantity:4},pendingOrders:[]},{instrument:'MNQ',position:null,pendingOrders:[{direction:'long',quantity:10,intent:'entry'}]}];
 assert.equal(rules.contractUse(p.rules,books),50);
 const status={passed:false,dailyLossReached:false,entriesAllowed:true};
 assert.equal(rules.entryBlock(p,status,books,'MGC',0),null);
 assert.match(rules.entryBlock(p,status,books,'MGC',1),/Max 5 contracts \(50 micros\)/);
 assert.match(rules.entryBlock(p,{...status,entriesAllowed:false},[],'MNQ',1),/15:08 Central/);
 assert.match(rules.entryBlock(p,{...status,dailyLossReached:true},[],'MNQ',1),/Daily Loss Limit/);
 assert.match(rules.entryBlock(p,{...status,passed:true},[],'MNQ',1),/passed/);
});

test('the MLL trails finished days, never falls and locks at the starting balance; a static MLL never moves',()=>{
 const p=prop();
 const s1=rules.combineStatus(p,[],[trade('05',1500)],[],at('2026-01-05T20:30:00Z'));
 assert.equal(s1.mllLevel,48000,'the current day has not ended');
 assert.equal(rules.combineStatus(p,[],[trade('05',1500)],[],at('2026-01-05T21:10:30Z')).mllLevel,49500,'ended at the daily close');
 const s2=rules.combineStatus(p,[trade('05',1500)],[trade('06',1000)],[],evening('06'));
 assert.equal(s2.mllLevel,50000);assert.equal(s2.balance,52500);
 const s3=rules.combineStatus(p,[trade('05',1500),trade('06',1000)],[trade('07',-2000)],[],evening('07'));
 assert.equal(s3.mllLevel,50000);assert.equal(s3.mllDistance,500);
 assert.equal(rules.combineStatus(prop({rules:{mllType:'static'}}),[trade('05',1500),trade('06',1000)],[],[],evening('06')).mllLevel,48000);
});

test('consistency raises the target; passing needs the target at a day end and the minimum days',()=>{
 const p=prop();
 const one=rules.combineStatus(p,[],[trade('05',3500)],[],evening('05'));
 assert.equal(one.effectiveTarget,6363.64);assert.equal(one.passed,false);
 const big=rules.combineStatus(p,[trade('05',1500)],[trade('06',2200)],[],evening('06'));
 assert.equal(big.bestDay,2200);assert.equal(big.effectiveTarget,4000,"Topstep's example: best day / 0.55");assert.equal(big.passed,false);
 const done=rules.combineStatus(p,[trade('05',1500),trade('06',2200)],[trade('07',400)],[],evening('07'));
 assert.equal(done.passed,true);assert.equal(done.passedDay,'2026-01-07');
 assert.equal(rules.combineStatus(p,[trade('05',1500),trade('06',2200)],[trade('07',400)],[],at('2026-01-07T20:30:00Z')).passed,false,'not before the day ends');
 const noConsistency=prop({rules:{consistencyPercent:null,minTradingDays:1}});
 assert.equal(rules.combineStatus(noConsistency,[],[trade('05',3000)],[],evening('05')).passed,true);
});

test('equity at the worst price of the candle decides an MLL touch; the Daily Loss Limit uses the same mark',()=>{
 const book={instrument:'MNQ',lastBar:{time:0,low:19000,high:20010,close:19500},position:{direction:'long',entryPrice:20000,quantity:1,realizedPnl:0},pendingOrders:[]};
 const s=rules.combineStatus(prop(),[],[],[book],at('2026-01-05T20:30:00Z'));
 assert.equal(s.equity,49000);assert.equal(s.worstEquity,48000);assert.equal(s.breached,true);
 const safe={...book,lastBar:{...book.lastBar,low:19001}};
 assert.equal(rules.combineStatus(prop(),[],[],[safe],at('2026-01-05T20:30:00Z')).breached,false);
 const dll=prop({options:{dailyLossLimit:true}});
 const small={...book,lastBar:{time:0,low:19800,high:20000,close:19900}};
 assert.equal(rules.combineStatus(dll,[],[trade('05',-600)],[small],at('2026-01-05T20:30:00Z')).dailyLossReached,true);
 assert.equal(rules.combineStatus(prop(),[],[trade('05',-600)],[small],at('2026-01-05T20:30:00Z')).dailyLossReached,false,'only when chosen');
 assert.equal(rules.combineStatus(dll,[],[trade('05',-600)],[small],evening('05')).dailyLossReached,false,'resets the next trading day');
});

test('the server finds a realized breach against the MLL in force at the time',()=>{
 const p=prop();
 assert.equal(rules.firstRealizedBreach(p,[trade('05',1500),trade('06',-2100)]),1);
 assert.equal(rules.firstRealizedBreach(p,[trade('05',1500),trade('05',-1900)]),-1,'same day: the level has not moved');
 assert.equal(rules.firstRealizedBreach(p,[trade('05',-2000)]),0);
});

// Engine: one-minute MNQ candles from 15:05 Central (21:05 UTC) on 2026-01-05.
function mnq(prices,lows=prices){
 const start=at('2026-01-05T21:05:00Z');
 const bars=prices.map((p,i)=>({time:start+60*i,open:p,high:p,low:lows[i],close:p}));
 return {key:'MNQ::',instrument:'MNQ',intervalSeconds:60,loader:{fingerprint:'a'.repeat(64),totalBars:bars.length,firstTime:bars[0].time,lastTime:bars.at(-1).time,readPageAt:async i=>({firstIndex:i,bars:[bars[i]]})}};
}
async function run(sources,p){
 const merged=createMergedReplayCursor(sources),context={profile:null,events:[],session:{startingBalance:p.size.startingBalance,prop:{...p,history:[]}}};
 let r=await advanceLifecycleFrame(merged,createMultiMarketReplay(sources,{multipleOrders:true}),merged.initial(),context);
 return {merged,context,r};
}

test('engine: no entries from 15:08, waiting entries are cancelled, and positions close at 15:10 Central',async()=>{
 const {merged,context,r:first}=await run([mnq([20000,20001,20002,20003,20004,20005,20006,20007])],prop());
 let r=first;
 assert.equal(r.state.clock,at('2026-01-05T21:06:00Z'));
 let state=(await submitLifecycleOrder(merged,r.state,r.cursor,'MNQ::',{type:'market',direction:'long',quantity:2},context)).state;
 const limit=await submitLifecycleOrder(merged,state,r.cursor,'MNQ::',{type:'limit',direction:'long',quantity:1,price:19000},context);
 assert.equal(limit.error,undefined);state=limit.state;
 assert.match((await submitLifecycleOrder(merged,state,r.cursor,'MNQ::',{type:'market',direction:'long',quantity:48},context)).error,/Max 5 contracts/);
 r={...r,state};
 const clocks=[];
 while(r.state.clock<at('2026-01-05T21:09:00Z')){r=await advanceLifecycleFrame(merged,r.state,r.cursor,context);assert.equal(r.error,undefined);clocks.push(r.state.clock);}
 assert.equal(marketBook(r.state,'MNQ::').pendingOrders.length,0,'the waiting entry is cancelled from 15:08');
 assert.ok(marketBook(r.state,'MNQ::').position,'an open position may stay until 15:10');
 assert.match((await submitLifecycleOrder(merged,r.state,r.cursor,'MNQ::',{type:'market',direction:'long',quantity:1},context)).error,/15:08 Central/);
 while(marketBook(r.state,'MNQ::').position){r=await advanceLifecycleFrame(merged,r.state,r.cursor,context);assert.equal(r.error,undefined);}
 assert.equal(r.state.clock,at('2026-01-05T21:11:00Z'),'the candle that ends after 15:10 closes it');
 assert.equal(r.state.trades[0].reason,rules.CLOSE_EXIT);assert.equal(r.state.trades[0].quantity,2);
 assert.ok(validateMarketExecution(createMarketExecutionCheckpoint(r.state,r.cursor),r.state.trades));
});

test('engine: a waiting order cannot grow past the max contracts, and an order against the position goes at the daily close',async()=>{
 const {merged,context,r:first}=await run([mnq([20000,20001,20002,20003,20004,20005,20006,20007])],prop());
 let r=first;
 assert.equal(r.state.clock,at('2026-01-05T21:06:00Z'));
 const add=async(s,draft)=>(await submitLifecycleOrder(merged,s,r.cursor,'MNQ::',draft,context)).state;
 const flat=await add(r.state,{type:'limit',direction:'long',quantity:5,price:19000}),id=marketBook(flat,'MNQ::').pendingOrders[0].id;
 assert.match(resizeLifecycleOrder(flat,'MNQ::',id,51,context).error,/Max 5 contracts/);
 assert.equal(marketBook(resizeLifecycleOrder(flat,'MNQ::',id,50,context).state,'MNQ::').pendingOrders[0].quantity,50);
 let state=await add(r.state,{type:'limit',direction:'short',quantity:2,price:30000});
 state=await add(state,{type:'market',direction:'long',quantity:1});
 assert.deepEqual([marketBook(state,'MNQ::').position.quantity,marketBook(state,'MNQ::').pendingOrders.length],[1,1]);
 r={...r,state};
 for(let i=0;i<10&&!r.finished&&(marketBook(r.state,'MNQ::').position||marketBook(r.state,'MNQ::').pendingOrders.length);i++)r=await advanceLifecycleFrame(merged,r.state,r.cursor,context);
 assert.equal(marketBook(r.state,'MNQ::').position,null);assert.deepEqual(marketBook(r.state,'MNQ::').pendingOrders,[]);
 assert.equal(r.state.trades.at(-1).reason,rules.CLOSE_EXIT);
});

test('engine: a wick through the MLL fails the Combine and liquidates with the MLL reason',async()=>{
 const p=prop({size:{maxLossLimit:100,startingBalance:50000}});
 // Long 1 MNQ at 20000: a low of 19950 loses $100 at the worst price, the close only $20.
 const {merged,context,r:first}=await run([mnq([20000,20000,19990,19990],[20000,20000,19950,19990])],p);
 let state=(await submitLifecycleOrder(merged,first.state,first.cursor,'MNQ::',{type:'market',direction:'long',quantity:1},context)).state;
 let r=await advanceLifecycleFrame(merged,state,first.cursor,context);
 assert.equal(capitalFailed(r.state,context.session),false);
 r=await advanceLifecycleFrame(merged,r.state,r.cursor,context);
 assert.equal(capitalFailed(r.state,context.session),true);assert.ok(r.state.capitalFailureClock);
 assert.equal(r.state.trades.at(-1).reason,rules.MLL_EXIT);assert.equal(r.state.trades.at(-1).pnl,-20,'liquidated at the candle close');
 assert.ok(validateMarketExecution(createMarketExecutionCheckpoint(r.state,r.cursor),r.state.trades));
 assert.match((await submitLifecycleOrder(merged,r.state,r.cursor,'MNQ::',{type:'market',direction:'long',quantity:1},context)).error,/Maximum Loss Limit/);
});

const XFA_RULES={payoutMinimum:125,profitSplit:90,payoutPercent:50,standard:{winningDays:5,minDayProfit:150},consistency:{tradingDays:3,bestDayPercent:40}};
const XFA_SIZE={scaling:[{from:0,minis:2},{from:1500,minis:3},{from:2000,minis:5}],payoutCaps:{standard:2000,standardWithDll:4000,consistency:3000,consistencyWithDll:6000}};
const xfa=(over={})=>({...prop(over),stage:'xfa',rules:{...RULES,xfa:XFA_RULES},size:{...SIZE,xfa:XFA_SIZE},payoutPath:'standard',payouts:[],...over.xfa});

test('XFA: balance starts at $0, the MLL trails to $0 and the Scaling Plan follows the last finished day',()=>{
 const p=xfa();
 const start=rules.propRulesStatus(p,[],[],[],at('2026-01-05T20:00:00Z'));
 assert.equal(start.stage,'xfa');assert.equal(start.balance,0);assert.equal(start.mllLevel,-2000);assert.equal(start.maxContracts,2);assert.equal(start.passed,false);
 const s1=rules.propRulesStatus(p,[],[trade('05',1600)],[],at('2026-01-05T20:30:00Z'));
 assert.equal(s1.balance,1600);assert.equal(s1.maxContracts,2,'more contracts only from the next session');
 const s2=rules.propRulesStatus(p,[trade('05',1600)],[],[],evening('05'));
 assert.equal(s2.maxContracts,3);assert.equal(s2.mllLevel,-400);
 const s3=rules.propRulesStatus(p,[trade('05',1600),trade('06',900)],[],[],evening('06'));
 assert.equal(s3.maxContracts,5);assert.equal(s3.mllLevel,0,'locks at $0');
 assert.match(rules.entryBlock(p,s1,[],'MNQ',21),/Max 2 contracts \(20 micros\) for this account today/);
});

test('XFA Standard payouts: five winning days of $150, half the balance up to the cap, then the MLL moves to $0',()=>{
 const days=['05','06','07','08','09'].map(d=>trade(d,d==='07'?100:800));
 const four=rules.propRulesStatus(xfa(),days,[],[],evening('09'));
 assert.equal(four.payout.progress.winningDays,4,'a $100 day is not a winning day');assert.equal(four.payout.eligible,false);
 const five=rules.propRulesStatus(xfa(),[...days,trade('12',800)],[],[],evening('12'));
 assert.equal(five.payout.eligible,true);assert.equal(five.balance,4100);assert.equal(five.payout.max,2000,'capped');
 assert.equal(rules.propRulesStatus(xfa({options:{dailyLossLimit:true}}),[...days,trade('12',800)],[],[],evening('12')).payout.max,2050,'with the Daily Loss Limit the cap doubles, so half the balance applies');
 const paid=xfa({xfa:{payouts:[{clock:evening('12'),amount:2000}]}});
 const after=rules.propRulesStatus(paid,[...days,trade('12',800)],[],[],evening('12')+60);
 assert.equal(after.balance,2100);assert.equal(after.mllLevel,0);assert.equal(after.payout.progress.winningDays,0,'the count restarts');assert.equal(after.payout.count,1);
 // The MLL at $0 after a payout: a realized loss to $0 is a breach the server catches.
 assert.equal(rules.firstRealizedBreach(paid,[...days,trade('12',800),trade('13',-2100)]),6);
 assert.equal(rules.firstRealizedBreach(xfa(),[...days,trade('12',800),trade('13',-2100)]),-1,'without the payout the balance stays above the MLL');
});

test('XFA Consistency payouts: three trading days and a best day at most 40% of the net profit',()=>{
 const p=xfa({xfa:{payoutPath:'consistency'}});
 const lopsided=rules.propRulesStatus(p,[trade('05',1000),trade('06',300),trade('07',300)],[],[],evening('07'));
 assert.equal(lopsided.payout.progress.tradingDays,3);assert.equal(lopsided.payout.progress.bestDayPercent,62.5);assert.equal(lopsided.payout.eligible,false);
 const even=rules.propRulesStatus(p,[trade('05',500),trade('06',400),trade('07',400)],[],[],evening('07'));
 assert.equal(even.payout.eligible,true);assert.equal(even.payout.max,650);
 const open={instrument:'MNQ',lastBar:{time:0,low:20000,high:20000,close:20000},position:{direction:'long',entryPrice:20000,quantity:1,realizedPnl:0},pendingOrders:[]};
 assert.match(rules.propRulesStatus(p,[trade('05',500),trade('06',400),trade('07',400)],[],[open],evening('07')).payout.reason,/Close open positions/);
});

test('XFA inactivity: replay days since the last trade, across the months played; closed only when flat',()=>{
 const p=over=>xfa({xfa:{rules:{...RULES,xfa:{...XFA_RULES,inactivityDays:30}},...over}});
 // Current month only: last trade on Jan 2, replay at the Jan 20 evening (trading day Jan 21).
 const early=rules.propRulesStatus(p({currentStart:'2026-01-01T23:00:00Z'}),[],[trade('02',100)],[],evening('20'));
 assert.equal(early.inactiveDays,19);assert.equal(early.closed,false);assert.equal(early.inactivityLimit,30);
 // An earlier month played before this one: days after its last trade count too, then this month's days.
 const periods=[{startTime:'2025-06-01T22:00:00Z',endTime:'2025-06-30T21:00:00Z'}];
 const june=[{pnl:50,exitTime:Date.parse('2025-06-10T19:59:00Z')/1000,revealedAt:Date.parse('2025-06-10T20:00:00Z')/1000}];
 const later=rules.propRulesStatus(p({periods,currentStart:'2026-01-01T23:00:00Z'}),june,[],[],evening('12'));
 assert.equal(later.inactiveDays,20+12,'Jun 11-30, then Jan 2-13');
 assert.equal(later.closed,true);assert.equal(later.closedForInactivity,true);
 assert.match(rules.entryBlock(p({periods,currentStart:'2026-01-01T23:00:00Z'}),later,[],'MNQ',1),/inactivity/);
 const holding=rules.propRulesStatus(p({periods,currentStart:'2026-01-01T23:00:00Z'}),june,[],[{instrument:'MNQ',lastBar:{time:0,low:20000,high:20000,close:20000},position:{direction:'long',entryPrice:20000,quantity:1,realizedPnl:0},pendingOrders:[]}],evening('12'));
 assert.equal(holding.closed,false,'an open position keeps the XFA active');
 // No limit in the rules: never closes. A manually closed XFA is closed.
 assert.equal(rules.propRulesStatus(xfa(),june,[],[],evening('12')).closed,false);
 assert.equal(rules.propRulesStatus(xfa({xfa:{status:'closed'}}),[],[],[],evening('12')).closed,true);
});
