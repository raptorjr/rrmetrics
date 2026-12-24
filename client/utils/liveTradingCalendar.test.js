const {test}=require('node:test');
const assert=require('node:assert/strict');
const {regularSession,regularSessionTiming,regularDailySession,allScheduledClosed}=require('./liveTradingCalendar');
const at=s=>Date.parse(s);
test('Chicago weekly schedule distinguishes Topstep cutoff from market close, handles DST and weekend',()=>{
 assert.equal(regularSession('MNQ',at('2026-12-07T21:07:00Z')).label,null);
 assert.equal(regularSession('MNQ',at('2026-12-07T21:08:00Z')).label,'Topstep flattening window');
 assert.equal(regularSession('MNQ',at('2026-12-07T21:10:00Z')).marketOpen,true);
 assert.equal(regularSession('MNQ',at('2026-12-07T21:10:00Z')).tradingOpen,false);
 assert.equal(regularSession('MGC',at('2026-12-07T22:00:00Z')).marketOpen,false);
 assert.equal(regularSession('MGC',at('2026-12-07T23:00:00Z')).marketOpen,true);
 assert.equal(regularSession('MNQ',at('2026-12-04T22:00:00Z')).label,'Weekend closure');
 assert.equal(regularSession('MNQ',at('2026-12-06T22:59:00Z')).marketOpen,false);
 assert.equal(regularSession('MNQ',at('2026-12-06T23:00:00Z')).marketOpen,true);
 assert.equal(regularSession('MNQ',at('2026-07-06T20:10:00Z')).tradingOpen,false);
 assert.equal(regularSession('other',at('2026-12-04T22:00:00Z')),null);
 assert.equal(allScheduledClosed([{instrument:'MNQ'},{instrument:'other'}],at('2026-12-04T22:00:00Z')),false);
});

test('regular countdown targets distinguish exchange close and Topstep cutoff, then reopen together',()=>{
 const early=regularSessionTiming('MNQ',at('2026-12-07T20:00:23Z'));
 assert.equal(early.exchangeNextAt,at('2026-12-07T22:00:00Z'));assert.equal(early.tradingNextAt,at('2026-12-07T21:10:00Z'));
 const cutoff=regularSessionTiming('MNQ',at('2026-12-07T21:10:00Z'));
 assert.equal(cutoff.exchangeNextAt,at('2026-12-07T22:00:00Z'));assert.equal(cutoff.tradingNextAt,at('2026-12-07T23:00:00Z'));
 const closed=regularSessionTiming('MGC',at('2026-12-07T22:00:00Z'));
 assert.equal(closed.exchangeNextAt,at('2026-12-07T23:00:00Z'));assert.equal(closed.tradingNextAt,closed.exchangeNextAt);
 const reopened=regularSessionTiming('MNQ',at('2026-12-07T23:00:00Z'));
 assert.equal(reopened.exchangeNextAt,at('2026-12-08T22:00:00Z'));assert.equal(reopened.tradingNextAt,at('2026-12-08T21:10:00Z'));
 assert.equal(regularSessionTiming('unknown',at('2026-12-07T22:00:00Z')),null);assert.equal(regularSessionTiming('MNQ',NaN),null);
});
test('weekend reopening follows the offset on Sunday, including both Chicago DST changes',()=>{
 const spring=regularSessionTiming('ES',at('2026-03-06T22:00:00Z'));
 assert.equal(spring.exchangeNextAt,at('2026-03-08T22:00:00Z'));
 const autumn=regularSessionTiming('ES',at('2026-10-30T21:00:00Z'));
 assert.equal(autumn.exchangeNextAt,at('2026-11-01T23:00:00Z'));
 const fridayCutoff=regularSessionTiming('ES',at('2026-10-30T20:10:00Z'));
 assert.equal(fridayCutoff.exchangeNextAt,at('2026-10-30T21:00:00Z'));assert.equal(fridayCutoff.tradingNextAt,autumn.exchangeNextAt);
 const sunday=regularSessionTiming('ES',at('2026-11-01T23:00:00Z'));
 assert.equal(sunday.exchangeNextAt,at('2026-11-02T22:00:00Z'));
 const summer=regularSessionTiming('GC',at('2026-07-06T20:10:00Z'));
 assert.equal(summer.exchangeNextAt,at('2026-07-06T21:00:00Z'));assert.equal(summer.tradingNextAt,at('2026-07-06T22:00:00Z'));
});
test('daily session labels resolve Chicago reopen and DST without assigning closed hours to the next candle',()=>{
 const seconds=s=>at(s)/1000;
 assert.deepEqual(regularDailySession('MGC',at('2026-12-08T20:00:00Z')),{label:seconds('2026-12-08T00:00:00Z'),start:seconds('2026-12-07T23:00:00Z'),end:seconds('2026-12-08T22:00:00Z')});
 assert.equal(regularDailySession('MGC',at('2026-12-08T22:00:00Z')),null);
 assert.equal(regularDailySession('MGC',at('2026-12-08T23:01:00Z')).label,seconds('2026-12-09T00:00:00Z'));
 assert.equal(regularDailySession('MGC',at('2026-12-05T12:00:00Z')),null);
 assert.deepEqual(regularDailySession('MNQ',at('2026-03-08T22:30:00Z')),{label:seconds('2026-03-09T00:00:00Z'),start:seconds('2026-03-08T22:00:00Z'),end:seconds('2026-03-09T21:00:00Z')});
 assert.equal(regularDailySession('unknown',at('2026-12-08T20:00:00Z')),null);
});

test('Christmas 2026 closes Topstep trading at 12:00 Chicago and reopens Sunday',()=>{
 const S=(t,root='MGC')=>regularSession(root,at(t)),T=(t,root='MGC')=>regularSessionTiming(root,at(t));
 assert.equal(S('2026-12-24T17:57:00Z').label,null);
 assert.equal(S('2026-12-24T17:58:00Z').label,'Topstep flattening window');
 assert.deepEqual(S('2026-12-24T18:00:00Z'),{marketOpen:true,tradingOpen:false,label:'Topstep trading closed · Christmas'});
 assert.equal(S('2026-12-24T18:15:00Z','MNQ').marketOpen,false);assert.equal(S('2026-12-24T18:15:00Z').marketOpen,true);
 assert.equal(S('2026-12-24T18:45:00Z').label,'Market closed · Christmas');
 for(const t of ['2026-12-24T23:30:00Z','2026-12-25T15:00:00Z','2026-12-26T15:00:00Z','2026-12-27T22:59:00Z'])assert.equal(S(t).tradingOpen,false,t);
 assert.deepEqual(S('2026-12-27T23:00:00Z'),{marketOpen:true,tradingOpen:true,label:null});
 const reopen=at('2026-12-27T23:00:00Z');
 assert.equal(T('2026-12-24T15:00:00Z').tradingNextAt,at('2026-12-24T18:00:00Z'));
 assert.equal(T('2026-12-24T15:00:00Z').exchangeNextAt,at('2026-12-24T18:45:00Z'));
 assert.equal(T('2026-12-24T18:05:00Z').tradingNextAt,reopen);assert.equal(T('2026-12-24T18:05:00Z').exchangeNextAt,at('2026-12-24T18:45:00Z'));
 assert.equal(T('2026-12-25T15:00:00Z').exchangeNextAt,reopen);
 // The evening before keeps its ordinary reopen at 17:00 Chicago.
 assert.equal(T('2026-12-23T22:30:00Z').tradingNextAt,at('2026-12-23T23:00:00Z'));
 assert.equal(T('2026-12-23T23:30:00Z').tradingNextAt,at('2026-12-24T18:00:00Z'));
 assert.equal(allScheduledClosed([{instrument:'MGC'},{instrument:'MNQ'}],at('2026-12-25T15:00:00Z')),true);
});
test("New Year's Day 2027 is closed; New Year's Eve and normal weeks are unchanged",()=>{
 const S=t=>regularSession('MNQ',at(t));
 assert.equal(S('2026-12-31T20:00:00Z').label,null);assert.equal(S('2026-12-31T21:08:00Z').label,'Topstep flattening window');
 assert.equal(S('2026-12-31T21:10:00Z').tradingOpen,false);assert.equal(S('2026-12-31T21:10:00Z').marketOpen,true);
 assert.equal(S('2026-12-31T23:30:00Z').label,"Market closed · New Year's Day");assert.equal(S('2027-01-01T15:00:00Z').marketOpen,false);
 assert.equal(S('2027-01-03T23:00:00Z').tradingOpen,true);
 assert.equal(regularSessionTiming('MNQ',at('2027-01-01T15:00:00Z')).tradingNextAt,at('2027-01-03T23:00:00Z'));
 assert.equal(S('2026-12-29T15:00:00Z').label,null);assert.equal(S('2026-12-29T21:10:00Z').label,'Topstep trading closed · market open');
});
test('holidays never move daily candle boundaries',()=>{
 assert.equal(regularDailySession('MGC',at('2026-12-24T15:00:00Z')).end,at('2026-12-24T22:00:00Z')/1000);
});

test('all products Topstep permits have hours; grains and livestock their own',()=>{
 for(const root of 'ES MES NQ MNQ RTY M2K NKD MBT MET 6A 6B 6C 6E 6J 6S E7 M6E M6A 6M 6N M6B HE LE CL QM MCL NG QG MNG RB HO PL ZC ZW ZS ZM ZL YM MYM ZT ZF ZN TN ZB UB GC SI HG MGC SIL MHG'.split(' '))
  assert.equal(regularSession(root,at('2026-12-08T16:00:00Z'))?.tradingOpen,true,root);
 // Corn, Chicago is UTC-6: pause 07:45-08:30, close 13:20, evening 19:00.
 const open=(root,t)=>regularSession(root,at(t)).tradingOpen;
 for(const [t,want] of [['13:44',true],['13:45',false],['14:29',false],['14:30',true],['19:19',true],['19:20',false],['23:30',false]])assert.equal(open('ZC','2026-12-08T'+t+':00Z'),want,t);
 assert.equal(open('ZC','2026-12-09T01:00:00Z'),true);assert.equal(open('ZC','2026-12-12T01:30:00Z'),false);
 assert.equal(open('ZC','2026-12-13T23:30:00Z'),false);assert.equal(open('ZC','2026-12-14T01:00:00Z'),true);
 for(const [t,want] of [['14:29',false],['14:30',true],['19:04',true],['19:05',false]])assert.equal(open('LE','2026-12-08T'+t+':00Z'),want,t);
 const T=(root,t)=>regularSessionTiming(root,at(t)).tradingNextAt;
 assert.equal(T('ZC','2026-12-08T13:00:00Z'),at('2026-12-08T13:45:00Z'));assert.equal(T('ZC','2026-12-08T14:00:00Z'),at('2026-12-08T14:30:00Z'));
 assert.equal(T('ZC','2026-12-09T02:00:00Z'),at('2026-12-09T13:45:00Z'));
 assert.equal(T('ZC','2026-12-11T20:00:00Z'),at('2026-12-14T01:00:00Z'));assert.equal(T('LE','2026-12-11T20:00:00Z'),at('2026-12-14T14:30:00Z'));
});
test('Christmas applies to grains and livestock inside their own hours',()=>{
 assert.equal(regularSession('ZC',at('2026-12-24T17:00:00Z')).tradingOpen,true);
 assert.equal(regularSession('ZC',at('2026-12-24T18:00:00Z')).tradingOpen,false);
 assert.equal(regularSessionTiming('ZC',at('2026-12-24T18:05:00Z')).tradingNextAt,at('2026-12-28T01:00:00Z'));
 assert.equal(regularSessionTiming('LE',at('2026-12-25T18:05:00Z')).tradingNextAt,at('2026-12-28T14:30:00Z'));
});
