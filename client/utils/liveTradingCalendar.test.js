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
