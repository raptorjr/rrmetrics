const {test}=require('node:test');
const assert=require('node:assert/strict');
const {dailySessionWindow,compareDailySessions}=require('./liveDailySessionComparison');
const sec=x=>Date.parse(x)/1000,now=()=>Date.parse('2026-12-07T18:00:00Z');
const bar=(time,price,volume=1)=>({time,open:price,high:price+1,low:price-1,close:price+.5,volume});
const run=(date,hourly=[],native=[],chart=[])=>compareDailySessions({date,contractId:'CON.F.US.MGC.G27',symbol:'MGCG7',native,chart,hourly},now());
test('Chicago candidate boundaries use summer and winter offsets, not a fixed UTC hour',()=>{
 for(const [date,start,end] of [['2026-06-15','2026-06-14T22:00:00.000Z','2026-06-15T21:00:00.000Z'],['2026-11-26','2026-11-25T23:00:00.000Z','2026-11-26T22:00:00.000Z']]){
  const c=run(date).days[2].candidates[0];assert.equal(c.startUtc,start);assert.equal(c.endUtcExclusive,end);assert.equal(c.hours,0);assert.equal(c.candle,null);
 }
});
test('window reconstruction uses exact exclusive boundaries and compares nearby native bars',()=>{
 const start=sec('2026-06-14T22:00:00Z'),end=start+23*3600,day=sec('2026-06-15T00:00:00Z');
 const hours=Array.from({length:23},(_,i)=>bar(start+i*3600,100+i));
 const n={time:day,open:100,high:123,low:99,close:122.5,volume:23};
 const r=run('2026-06-15',[bar(end,999),...hours].reverse(),[n],[{...n,time:day*1000}]);
 const c=r.days[2].candidates[0];assert.equal(c.hours,23);assert.deepEqual(c.candle,{open:100,high:123,low:99,close:122.5,volume:23});assert.deepEqual(c.nativeOhlcMatches,['2026-06-15T00:00:00.000Z']);assert.deepEqual(r.nativeDaily,r.chartDaily);
 assert.equal(r.days[2].candidates[1].hours,24);
 assert.throws(()=>run('2026-06-15',[hours[0],hours[0]]));
});
test('invalid, recent and future dates are rejected; no hourly data is represented explicitly',()=>{
 for(const date of ['2026-02-30','2026-12-07','2026-12-08','invalid'])assert.throws(()=>dailySessionWindow(date,now()));
 assert.equal(run('2026-06-15').hourly.length,0);
});
