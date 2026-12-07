const {test}=require('node:test');
const assert=require('node:assert/strict');
const {THANKSGIVING_2026:s,analyzeHolidaySessions}=require('./liveHolidaySessions');
// Actual user-observed daily OHLC; hourly subdivision and split volume are
// synthetic fixtures, not a claim about actual hourly provider responses.
const native={time:s.nativeTime,open:3619.3,high:3712.6,low:3578.9,close:3681.2,volume:476301};
const th={open:3619.3,high:3634.6,low:3578.9,close:3593.5};
const fr={open:3592.5,high:3712.6,low:3583.9,close:3681.2};
const [a,b]=s.sessions;
const hourly=[{...fr,time:b.start,volume:276301},{...th,time:a.start,volume:200000}];
test('Thanksgiving split matches observed TopstepX OHLC and reconciles combined native candle',()=>{
 const report=analyzeHolidaySessions(s,native,[{...fr,time:b.end,volume:9},...hourly,{...th,time:a.start-3600,volume:10}],123);
 assert.deepEqual(report.sessions.map(x=>x.candle),[{...th,volume:200000},{...fr,volume:276301}]);
 assert.deepEqual(report.combined,{open:native.open,high:native.high,low:native.low,close:native.close,volume:native.volume});
 assert.equal(report.priceMatch,true);assert.equal(report.volumeMatch,true);assert.deepEqual(report.differentFields,[]);
 assert.equal(report.sessions[0].startUtc,'2026-11-25T23:00:00.000Z');
});
test('missing session, changed volume and malformed duplicates cannot certify reconciliation',()=>{
 let report=analyzeHolidaySessions(s,native,[hourly[0]]);
 assert.equal(report.bothPresent,false);assert.equal(report.priceMatch,false);assert.equal(report.sessions[0].candle,null);
 report=analyzeHolidaySessions(s,native,hourly.map(x=>({...x,volume:x.volume+1})));
 assert.equal(report.priceMatch,true);assert.equal(report.volumeMatch,false);assert.deepEqual(report.differentFields,['volume']);
 assert.throws(()=>analyzeHolidaySessions(s,native,[...hourly,hourly[0]]));
 assert.throws(()=>analyzeHolidaySessions(s,native,[{...hourly[0],time:b.start+60}]));
});

const {verifiedHolidayScenario,holidayCandidate,verifiedHolidaySplit}=require('./liveHolidaySessions');
const actual=require('./liveHolidaySessions.fixture');
test('actual 42 provider hours reproduce both TopstepX candles and total native volume',()=>{
 assert.deepEqual(verifiedHolidaySplit(s,actual.native,actual.hourly),actual.split);
 assert.equal(verifiedHolidayScenario('CON.F.US.MGC.Z26'),null);
 assert.equal(holidayCandidate(s,[actual.native]),null);
 assert.equal(holidayCandidate(s,[actual.preceding,...actual.split]),null);
 assert.equal(holidayCandidate(s,[actual.preceding,actual.native]),actual.native);
 assert.equal(verifiedHolidaySplit(s,actual.native,actual.hourly.slice(1)),null);
 assert.equal(verifiedHolidaySplit(s,{...actual.native,volume:476300},actual.hourly),null);
});
