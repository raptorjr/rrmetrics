const {test}=require('node:test');
const assert=require('node:assert/strict');
const {regularSession,allScheduledClosed}=require('./liveTradingCalendar');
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
